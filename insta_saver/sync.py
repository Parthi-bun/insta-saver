"""Background sync: checks your Saved feed on a timer and downloads anything new."""
from __future__ import annotations

import logging
import random
import threading
import time
from pathlib import Path
from typing import Any, Dict, Optional

from . import auth, config, db
from .instagram import (Checkpoint, InstagramClient, InstagramError, LoginRequired,
                        RateLimited, parse_media)

log = logging.getLogger(__name__)

# How a run ended, which decides how long to wait before the next one.
OK, BACKFILL, RETRY, BACKOFF = "ok", "backfill", "retry", "backoff"


class Syncer:
    def __init__(self, enabled: bool = True):
        self.enabled = enabled
        self._wake = threading.Event()      # the loop should look at the schedule again
        self._run_now = threading.Event()   # "Sync now" was pressed
        self._sched_lock = threading.Lock()  # guards _interval, _running and the saved due time
        self._running = False
        self._interval = _int(db.get_state("sync_interval")) or config.SYNC_INTERVAL
        self._run_lock = threading.Lock()
        self._lock = threading.Lock()
        self._status: Dict[str, Any] = {
            "state": "idle",
            "message": "",
            "last_sync_at": _int(db.get_state("last_sync_at")),
            "next_sync_at": None,
            "new_last_sync": _int(db.get_state("new_last_sync")) or 0,
            "progress": "",
        }
        self._status["next_sync_at"] = _int(db.get_state("next_due_at"))
        last_state = db.get_state("last_state")
        if last_state in ("needs_login", "error", "rate_limited"):
            self._status["state"] = last_state
            self._status["message"] = db.get_state("last_message") or ""

    # ----- status -----

    def status(self) -> Dict[str, Any]:
        with self._lock:
            s = dict(self._status)
        s["total"] = db.count()
        s["library_path"] = str(config.LIBRARY_DIR)
        s["sync_interval"] = self._interval
        s["interval_options"] = config.INTERVAL_OPTIONS
        return s

    def _set(self, **kw: Any) -> None:
        with self._lock:
            self._status.update(kw)

    def _finish(self, state: str, message: str = "") -> None:
        self._set(state=state, message=message, progress="")
        db.set_state("last_state", state)
        db.set_state("last_message", message)

    # ----- scheduling -----

    def start(self) -> None:
        if not self.enabled:
            return
        threading.Thread(target=self._loop, name="sync-loop", daemon=True).start()

    def trigger(self) -> None:
        self._run_now.set()
        self._wake.set()

    def set_interval(self, seconds: int) -> None:
        """Change how often to check, and move the next check to match."""
        with self._sched_lock:
            self._interval = seconds
            db.set_state("sync_interval", str(seconds))
            if not self._running:  # a run in progress schedules with the new interval when it ends
                self._reschedule()
        self._wake.set()

    def _reschedule(self) -> None:
        """Recompute the due time from the last run. Call with _sched_lock held."""
        base = _int(db.get_state("last_run_at")) or _int(db.get_state("last_sync_at"))
        if base is None:
            return  # nothing has run yet: the first sync is due immediately anyway
        outcome = db.get_state("last_outcome")
        if outcome is None:  # library from before outcomes were recorded
            state = db.get_state("last_state")
            outcome = (BACKOFF if state == "rate_limited" else
                       RETRY if state in ("needs_login", "error") else
                       OK if db.get_state("backfill_complete") == "1" else BACKFILL)
        due = int(base + self._delay(outcome))
        db.set_state("next_due_at", str(due))
        self._set(next_sync_at=due)

    def _delay(self, outcome: str) -> float:
        if outcome == BACKOFF:
            return config.RATE_LIMIT_BACKOFF  # Instagram's request, whatever the slider says
        if outcome == BACKFILL:
            return config.BACKFILL_INTERVAL
        if outcome == RETRY:
            return min(config.ERROR_RETRY, self._interval)
        jitter = min(config.MAX_JITTER, self._interval // 6)
        return self._interval + random.uniform(-jitter, jitter)

    def _loop(self) -> None:
        time.sleep(3)
        while True:
            self._wake.clear()
            with self._sched_lock:
                due = _int(db.get_state("next_due_at")) or 0
                self._running = self._run_now.is_set() or time.time() >= due
                self._run_now.clear()
            if self._running:
                outcome = self.run_once()
                with self._sched_lock:
                    self._running = False
                    db.set_state("last_run_at", str(int(time.time())))
                    db.set_state("last_outcome", outcome)
                    self._reschedule()
                    due = _int(db.get_state("next_due_at")) or 0
            # Re-check the wall clock every 10 minutes: a plain long sleep wouldn't count
            # time the computer spends asleep.
            self._wake.wait(min(600, max(1, due - time.time())))

    # ----- one sync run -----

    def run_once(self) -> str:
        """Returns how the run ended (OK, BACKFILL, RETRY or BACKOFF)."""
        if not self._run_lock.acquire(blocking=False):
            return RETRY
        try:
            return self._run()
        finally:
            self._run_lock.release()

    def _run(self) -> str:
        self._set(state="syncing", message="", progress="Checking Instagram…", next_sync_at=None)
        try:
            session = auth.load_session()
        except auth.NoSessionError as e:
            self._finish("needs_login", str(e))
            return RETRY

        client = InstagramClient(session["cookies"], session.get("user_agent"))
        new_count = 0
        try:
            new_count = self._walk(client)
        except RateLimited as e:
            self._finish("rate_limited", str(e))
            return BACKOFF
        except (LoginRequired, Checkpoint) as e:
            self._finish("needs_login", str(e))
            return RETRY
        except InstagramError as e:
            log.exception("sync failed")
            self._finish("error", str(e))
            return RETRY
        except Exception as e:  # never let the loop die
            log.exception("unexpected sync failure")
            self._finish("error", f"Unexpected error: {e}")
            return RETRY

        now = int(time.time())
        db.set_state("last_sync_at", str(now))
        db.set_state("new_last_sync", str(new_count))
        self._set(last_sync_at=now, new_last_sync=new_count)
        self._finish("idle")
        # First full download not finished yet: keep going soon.
        return OK if db.get_state("backfill_complete") == "1" else BACKFILL

    def _walk(self, client: InstagramClient) -> int:
        backfill_done = db.get_state("backfill_complete") == "1"
        max_id: Optional[str] = None
        prev_key: Optional[int] = None
        new_count = 0
        pages = 0
        while True:
            page = client.saved_page(max_id)
            pages += 1
            page_new = 0
            for raw in page.medias:
                item_id = str(raw.get("pk"))
                if db.is_deleted(item_id):
                    continue  # you deleted it here but it's still saved on Instagram
                existing = db.get_item(item_id)
                if existing is not None:
                    prev_key = existing["sort_key"]
                    if existing["status"] == "ok":
                        continue
                    key = existing["sort_key"]  # retry a failed download with fresh URLs
                else:
                    now_ms = int(time.time() * 1000)
                    key = now_ms if prev_key is None else min(prev_key - 1, now_ms)
                prev_key = key
                if self._save(client, raw, key, existing is None):
                    new_count += 1
                    page_new += 1
                    self._set(progress=f"Downloaded {new_count} new save{'s' if new_count != 1 else ''}")
            if not page.more_available or not page.next_max_id:
                db.set_state("backfill_complete", "1")
                break
            if backfill_done and page_new == 0:
                break  # caught up with what we already have
            if pages >= config.MAX_PAGES_PER_RUN:
                break  # rest of the backfill continues next run
            max_id = page.next_max_id
            time.sleep(random.uniform(*config.PAGE_DELAY))
        return new_count

    def _save(self, client: InstagramClient, raw: Dict[str, Any], sort_key: int, is_new: bool) -> bool:
        try:
            item = parse_media(raw)
        except Exception as e:
            log.warning("could not parse media %s: %s", raw.get("pk"), e)
            return False
        folder_name = item["code"] or item["id"]
        folder = config.ITEMS_DIR / folder_name
        folder.mkdir(parents=True, exist_ok=True)

        record: Dict[str, Any] = {
            "id": item["id"], "code": item["code"], "kind": item["kind"],
            "username": item["username"], "full_name": item["full_name"],
            "caption": item["caption"], "taken_at": item["taken_at"],
            "permalink": item["permalink"], "sort_key": sort_key,
            "added_at": int(time.time()), "status": "pending", "media": [],
        }
        try:
            if not item["parts"]:
                raise InstagramError("No downloadable media in this post")
            media = []
            for i, part in enumerate(item["parts"]):
                ext = "mp4" if part["type"] == "video" else "jpg"
                entry = {"type": part["type"], "width": part["width"], "height": part["height"],
                         "file": _rel(folder / f"{i}.{ext}"), "poster": None}
                self._fetch(client, part["src"], folder / f"{i}.{ext}")
                if part["type"] == "video" and part["poster_src"]:
                    try:
                        self._fetch(client, part["poster_src"], folder / f"{i}.jpg")
                        entry["poster"] = _rel(folder / f"{i}.jpg")
                    except InstagramError:
                        pass
                media.append(entry)
            record["media"] = media
            record["avatar"] = self._avatar(client, item)
            record["status"] = "ok"
            record["error"] = None
        except Exception as e:
            log.warning("download failed for %s: %s", item["code"], e)
            record["status"] = "failed"
            record["error"] = str(e)
        db.upsert_item(record)  # sort_key/added_at are never overwritten on conflict
        return record["status"] == "ok"

    def _fetch(self, client: InstagramClient, url: str, dest: Path) -> None:
        if dest.exists() and dest.stat().st_size > 0:
            return
        client.download(url, dest)
        time.sleep(random.uniform(*config.DOWNLOAD_DELAY))

    def _avatar(self, client: InstagramClient, item: Dict[str, Any]) -> Optional[str]:
        if not item["username"] or not item["avatar_src"]:
            return None
        dest = config.AVATARS_DIR / f"{item['username']}.jpg"
        try:
            self._fetch(client, item["avatar_src"], dest)
            return _rel(dest)
        except Exception:
            return None


def _rel(p: Path) -> str:
    return p.relative_to(config.MEDIA_DIR).as_posix()  # forward slashes on Windows too


def _int(v: Optional[str]) -> Optional[int]:
    try:
        return int(v) if v is not None else None
    except ValueError:
        return None
