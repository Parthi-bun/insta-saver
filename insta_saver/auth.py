"""Stores the Instagram session you get by logging in through the app's own login window."""
from __future__ import annotations

import json
import os
from typing import Any, Dict, Optional

from . import config


class NoSessionError(Exception):
    pass


def save_session(cookies: Dict[str, str], user_agent: Optional[str] = None) -> None:
    config.ensure_dirs()
    tmp = config.SESSION_FILE.with_suffix(".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)  # readable only by you
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump({"cookies": cookies, "user_agent": user_agent}, f)
    os.replace(tmp, config.SESSION_FILE)


def save_pasted_session(sessionid: str, user_agent: Optional[str] = None) -> None:
    sessionid = sessionid.strip()
    cookies = {"sessionid": sessionid}
    # ds_user_id is the numeric prefix of the session id ("12345%3A...")
    prefix = sessionid.replace("%3A", ":").split(":", 1)[0]
    if prefix.isdigit():
        cookies["ds_user_id"] = prefix
    save_session(cookies, user_agent)


def load_session() -> Dict[str, Any]:
    """Return {"cookies", "user_agent"} or raise NoSessionError."""
    try:
        data = json.loads(config.SESSION_FILE.read_text(encoding="utf-8"))
        if data["cookies"]["sessionid"]:
            return data
    except (OSError, ValueError, KeyError, TypeError):
        pass
    raise NoSessionError("Log in to Instagram to start saving.")


def log_out() -> None:
    config.SESSION_FILE.unlink(missing_ok=True)
