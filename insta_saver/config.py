"""Paths and settings."""
from __future__ import annotations

import json
import os
from pathlib import Path

STATIC_DIR = Path(__file__).resolve().parent / "static"

# The installed app, and the library folder and port chosen when installing it.
APP_HOME = Path(os.environ.get("INSTA_SAVER_APP") or Path.home() / ".insta-saver")
SETTINGS_FILE = APP_HOME / "settings.json"


def _installed() -> dict:
    try:
        return dict(json.loads(SETTINGS_FILE.read_text(encoding="utf-8")))
    except (OSError, ValueError, TypeError):
        return {}


# Where your saves live. Set INSTA_SAVER_HOME when installing to use another folder.
LIBRARY_DIR = Path(os.environ.get("INSTA_SAVER_HOME") or _installed().get("library")
                   or Path.home() / "InstaSaverLibrary").expanduser().resolve()
MEDIA_DIR = LIBRARY_DIR / "media"          # served at /media/
ITEMS_DIR = MEDIA_DIR / "items"            # media/items/<shortcode>/<n>.mp4|jpg
AVATARS_DIR = MEDIA_DIR / "avatars"        # media/avatars/<username>.jpg
DB_PATH = LIBRARY_DIR / "library.db"
SESSION_FILE = LIBRARY_DIR / "session.json"   # your Instagram session; never leaves this computer
LOGIN_PROFILE = LIBRARY_DIR / "login-window"  # temporary browser profile, deleted after each login
LOG_DIR = LIBRARY_DIR / "logs"

HOST = "127.0.0.1"  # only reachable from this computer
PORT = int(os.environ.get("INSTA_SAVER_PORT") or _installed().get("port") or 8777)

# How often to check Instagram for new saves (seconds), until the slider in the app is moved.
# Scheduled by wall-clock time and remembered on disk, so sleep and restarts don't shift it.
SYNC_INTERVAL = 3 * 24 * 60 * 60
# The slider's stops: 30 min, 1/3/6/12 hours, 1/2/3/5 days, 1/2 weeks, 30 days.
INTERVAL_OPTIONS = [1800, 3600, 10800, 21600, 43200, 86400, 172800, 259200, 432000,
                    604800, 1209600, 2592000]
# Checks land up to this far either side of the interval (never more than a sixth of it).
MAX_JITTER = 60 * 60
# Until the first full download of your Saved posts is finished, keep going at this pace.
BACKFILL_INTERVAL = 30 * 60
# After a failure (logged out, network down...), try again sooner than the full interval.
ERROR_RETRY = 6 * 60 * 60
# After Instagram says "slow down", wait this long.
RATE_LIMIT_BACKOFF = 2 * 60 * 60
# Pause between Instagram API page requests (seconds, random in range).
PAGE_DELAY = (4.0, 9.0)
# Pause between media downloads from the CDN.
DOWNLOAD_DELAY = (0.4, 1.2)
# Safety cap on API pages per sync run (~12-20 items per page).
MAX_PAGES_PER_RUN = 40


def remember() -> None:
    """Keep the library folder and port for later updates and commands."""
    APP_HOME.mkdir(parents=True, exist_ok=True)
    SETTINGS_FILE.write_text(json.dumps({"library": str(LIBRARY_DIR), "port": PORT}), encoding="utf-8")


def ensure_dirs() -> None:
    for d in (LIBRARY_DIR, MEDIA_DIR, ITEMS_DIR, AVATARS_DIR, LOG_DIR):
        d.mkdir(parents=True, exist_ok=True)
