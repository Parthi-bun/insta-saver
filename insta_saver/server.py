"""Local web server: the UI, a small JSON API, and the downloaded media (with Range support)."""
from __future__ import annotations

import logging
import mimetypes
import os
import shutil
import threading
import time
from pathlib import Path
from urllib.parse import urlparse

from flask import Flask, abort, jsonify, request, send_from_directory

from . import auth, config, db, desktop
from .instagram import InstagramClient, InstagramError
from .login import LoginFlow
from .sync import Syncer

log = logging.getLogger(__name__)

ALLOWED_HOSTS = {"127.0.0.1", "localhost"}

# Windows takes these from the registry, where other programs sometimes leave wrong values.
for _type, _ext in (("text/javascript", ".js"), ("text/css", ".css"), ("image/svg+xml", ".svg"),
                    ("video/mp4", ".mp4"), ("image/jpeg", ".jpg"), ("image/png", ".png")):
    mimetypes.add_type(_type, _ext)


def create_app(syncer: Syncer) -> Flask:
    app = Flask(__name__, static_folder=str(config.STATIC_DIR), static_url_path="/static")
    login = LoginFlow(on_success=syncer.trigger)

    @app.before_request
    def local_only():
        # Blocks DNS-rebinding and cross-site requests from other web pages.
        host = (request.host or "").rsplit(":", 1)[0].strip("[]")
        if host not in ALLOWED_HOSTS:
            abort(403)
        if request.method == "POST":
            origin = request.headers.get("Origin")
            if origin and urlparse(origin).hostname not in ALLOWED_HOSTS:
                abort(403)

    @app.get("/")
    def index():
        resp = send_from_directory(config.STATIC_DIR, "index.html")
        resp.headers["Cache-Control"] = "no-cache"
        return resp

    @app.get("/media/<path:path>")
    def media(path: str):
        resp = send_from_directory(config.MEDIA_DIR, path, conditional=True, max_age=31536000)
        return resp

    @app.get("/api/items")
    def items():
        try:
            offset = max(0, int(request.args.get("offset", 0)))
            limit = min(100, max(1, int(request.args.get("limit", 24))))
        except ValueError:
            abort(400)
        return jsonify(db.list_items(offset, limit, request.args.get("q", ""),
                                     request.args.get("kind", "all")))

    @app.get("/api/status")
    def status():
        return jsonify(app="insta-saver", login=login.status(), **syncer.status())

    @app.post("/api/login")
    def start_login():
        login.start()
        return jsonify(ok=True)

    @app.post("/api/quit")
    def quit_app():
        threading.Timer(0.3, os._exit, args=(0,)).start()
        return jsonify(ok=True)

    @app.post("/api/sync")
    def sync_now():
        syncer.trigger()
        return jsonify(ok=True)

    @app.post("/api/settings")
    def settings():
        body = request.get_json(silent=True)
        seconds = body.get("sync_interval") if isinstance(body, dict) else None
        low, high = config.INTERVAL_OPTIONS[0], config.INTERVAL_OPTIONS[-1]
        if type(seconds) is not int or not low <= seconds <= high:
            return jsonify(ok=False, message="Choose something between 30 minutes and 30 days."), 400
        syncer.set_interval(seconds)
        s = syncer.status()
        return jsonify(ok=True, sync_interval=s["sync_interval"], next_sync_at=s["next_sync_at"])

    @app.post("/api/reveal/<item_id>")
    def reveal(item_id: str):
        row = db.get_item(item_id)
        if row is None:
            abort(404)
        target = config.ITEMS_DIR / (row["code"] or row["id"])
        files = sorted(target.glob("0.*")) if target.is_dir() else []
        path = files[0] if files else target
        if path.exists():
            desktop.reveal(path)
            return jsonify(ok=True)
        return jsonify(ok=False), 404

    @app.post("/api/items/<item_id>/delete")
    def delete_item(item_id: str):
        row = db.get_item(item_id)
        if row is None:
            return jsonify(ok=False, error="not_found", message="This save was already deleted."), 404
        unsave = bool((request.get_json(silent=True) or {}).get("unsave"))

        unsaved = False
        if unsave:
            try:
                session = auth.load_session()
                InstagramClient(session["cookies"], session.get("user_agent")).unsave(item_id)
                unsaved = True
            except (auth.NoSessionError, InstagramError) as e:
                log.warning("unsave failed for %s: %s", item_id, e)
                return jsonify(ok=False, error="unsave_failed",
                               message=f"Couldn't unsave on Instagram: {e}"), 502

        _remove_files(row)
        # Only remember it if it's still saved on Instagram, so a later re-save downloads it again.
        db.delete_item(item_id, row["code"], remember=not unsaved)
        log.info("deleted %s (%s), unsaved on Instagram: %s", item_id, row["code"], unsaved)
        return jsonify(ok=True, unsaved=unsaved,
                       message="Deleted and unsaved on Instagram." if unsaved else "Deleted.")

    @app.post("/api/session")
    def set_session():
        sessionid = ((request.get_json(silent=True) or {}).get("sessionid") or "").strip()
        if len(sessionid) < 20:
            return jsonify(ok=False, message="That doesn't look like a session ID.")
        auth.save_pasted_session(sessionid, request.headers.get("User-Agent"))
        syncer.trigger()
        return jsonify(ok=True, message="Saved. Syncing now…")

    return app


def _remove_files(row) -> None:
    """Delete an item's media folder, refusing anything outside the library's items folder."""
    folder = (config.ITEMS_DIR / (row["code"] or row["id"])).resolve()
    if folder.parent != config.ITEMS_DIR.resolve():
        raise ValueError(f"refusing to delete {folder}")
    shutil.rmtree(folder, ignore_errors=True)
    if folder.exists():  # Windows keeps a file locked while the browser is still playing it
        threading.Thread(target=_keep_removing, args=(folder,), daemon=True).start()


def _keep_removing(folder: Path) -> None:
    for _ in range(60):
        time.sleep(1)
        shutil.rmtree(folder, ignore_errors=True)
        if not folder.exists():
            return
    log.warning("could not delete %s", folder)
