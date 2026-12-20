"""The login window: opens Instagram's own login page in a separate, temporary browser window.

You type your password into instagram.com, not into this app. Once you're in, the app asks that
window (over a connection only this computer can reach) for its instagram.com cookies, closes it
and deletes its temporary profile. Your normal browser and its cookies are never touched.
"""
from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import websocket

from . import auth, config

log = logging.getLogger(__name__)

LOGIN_URL = "https://www.instagram.com/accounts/login/"
COOKIE_DOMAIN = "instagram.com"
TIMEOUT = 15 * 60  # seconds to finish logging in


class LoginError(Exception):
    pass


def find_browser() -> Optional[str]:
    """Path of an installed Chrome-family browser (Windows always comes with Edge)."""
    candidates: List[Path] = []
    if sys.platform == "darwin":
        for root in (Path("/Applications"), Path.home() / "Applications"):
            for app in ("Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium", "Vivaldi"):
                candidates.append(root / f"{app}.app" / "Contents" / "MacOS" / app)
    elif sys.platform == "win32":
        roots = [os.environ.get(v) for v in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA")]
        for tail in (r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe",
                     r"BraveSoftware\Brave-Browser\Application\brave.exe",
                     r"Vivaldi\Application\vivaldi.exe", r"Chromium\Application\chrome.exe"):
            candidates += [Path(root) / tail for root in roots if root]
    else:
        for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser",
                     "microsoft-edge", "microsoft-edge-stable", "brave-browser", "brave", "vivaldi"):
            found = shutil.which(name)
            if found:
                return found
    return next((str(p) for p in candidates if p.is_file()), None)


def _remove_profile() -> None:
    # The browser can hold files open for a moment after it closes, mostly on Windows.
    for _ in range(40):
        shutil.rmtree(config.LOGIN_PROFILE, ignore_errors=True)
        if not config.LOGIN_PROFILE.exists():
            return
        time.sleep(0.25)
    log.warning("could not fully delete %s", config.LOGIN_PROFILE)


def _connect(proc: subprocess.Popen, deadline: float) -> websocket.WebSocket:
    port_file = config.LOGIN_PROFILE / "DevToolsActivePort"
    while time.time() < deadline:
        try:
            port, path = port_file.read_text(encoding="utf-8").split()[:2]
            return websocket.create_connection(f"ws://127.0.0.1:{port}{path}", timeout=10,
                                               suppress_origin=True)
        except (OSError, ValueError, websocket.WebSocketException):
            if proc.poll() not in (None, 0):
                raise LoginError("The login window couldn't open.")
            time.sleep(0.2)
    raise LoginError("The login window didn't open in time.")


def capture_session(url: str = LOGIN_URL, domain: str = COOKIE_DOMAIN, timeout: float = TIMEOUT,
                    extra_args: Optional[List[str]] = None) -> Dict[str, Any]:
    """Open the window, wait for the login, and return {"cookies", "user_agent"}."""
    browser = find_browser()
    if not browser:
        raise LoginError("Install Google Chrome (or Edge, Brave or Chromium) to log in, then try again.")
    config.ensure_dirs()
    _remove_profile()
    proc = subprocess.Popen(
        [browser, f"--user-data-dir={config.LOGIN_PROFILE}", "--remote-debugging-port=0",
         "--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-extensions",
         "--window-size=520,820", *(extra_args or []), url],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    ws = None
    try:
        ws = _connect(proc, time.time() + 45)
        ids = iter(range(1, 1 << 30))

        def call(method: str) -> Dict[str, Any]:
            n = next(ids)
            ws.send(json.dumps({"id": n, "method": method}))
            while True:
                reply = json.loads(ws.recv())
                if reply.get("id") == n:
                    return reply.get("result") or {}

        user_agent = call("Browser.getVersion").get("userAgent")
        deadline = time.time() + timeout
        while time.time() < deadline:
            cookies = {c["name"]: c["value"] for c in call("Storage.getCookies").get("cookies", [])
                       if c["domain"].lstrip(".") == domain or c["domain"].endswith("." + domain)}
            if cookies.get("sessionid") and cookies.get("ds_user_id"):
                return {"cookies": cookies, "user_agent": user_agent}
            pages = [t for t in call("Target.getTargets").get("targetInfos", []) if t["type"] == "page"]
            if not pages:  # on a Mac the browser keeps running after its window is closed
                raise LoginError("The login window was closed before you finished logging in.")
            time.sleep(1)
        raise LoginError("The login window timed out. Try again when you're ready.")
    except (OSError, ValueError, websocket.WebSocketException) as e:
        log.info("login window connection ended: %s", type(e).__name__)
        raise LoginError("The login window was closed before you finished logging in.") from e
    finally:
        if ws is not None:
            try:
                ws.send(json.dumps({"id": 0, "method": "Browser.close"}))
                ws.close()
            except Exception:
                pass
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.terminate()
        _remove_profile()


class LoginFlow:
    """Runs one login at a time in the background and remembers how it's going, for the UI."""

    def __init__(self, on_success: Callable[[], None]):
        self._on_success = on_success
        self._lock = threading.Lock()
        self._state = {"state": "idle", "message": ""}

    def status(self) -> Dict[str, str]:
        return dict(self._state)

    def start(self) -> None:
        with self._lock:
            if self._state["state"] == "waiting":
                return
            self._state = {"state": "waiting", "message": "Finish logging in in the window that just opened."}
        threading.Thread(target=self._run, name="login", daemon=True).start()

    def _run(self) -> None:
        try:
            session = capture_session()
            auth.save_session(session["cookies"], session["user_agent"])
        except LoginError as e:
            self._state = {"state": "failed", "message": str(e)}
            return
        except Exception:
            log.exception("login failed")
            self._state = {"state": "failed", "message": "Something went wrong while logging in. Please try again."}
            return
        self._state = {"state": "done", "message": ""}
        self._on_success()
