"""SQLite index of everything downloaded."""
from __future__ import annotations

import json
import sqlite3
import threading
from typing import Any, Dict, List, Optional

from . import config

_local = threading.local()

SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
    id          TEXT PRIMARY KEY,      -- Instagram media pk
    code        TEXT NOT NULL,         -- shortcode used in URLs
    kind        TEXT NOT NULL,         -- reel | video | photo | carousel
    username    TEXT NOT NULL DEFAULT '',
    full_name   TEXT NOT NULL DEFAULT '',
    avatar      TEXT,                  -- path relative to MEDIA_DIR
    caption     TEXT NOT NULL DEFAULT '',
    taken_at    INTEGER,
    sort_key    INTEGER NOT NULL,      -- newest saved = largest (ms)
    permalink   TEXT NOT NULL,
    media       TEXT NOT NULL DEFAULT '[]',  -- JSON list
    status      TEXT NOT NULL DEFAULT 'pending',  -- pending | ok | failed
    error       TEXT,
    added_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS items_sort ON items(sort_key DESC);
-- Posts deleted here but still saved on Instagram: sync skips them so they don't come back.
CREATE TABLE IF NOT EXISTS deleted (
    id         TEXT PRIMARY KEY,
    code       TEXT,
    deleted_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS state (
    key   TEXT PRIMARY KEY,
    value TEXT
);
"""


def conn() -> sqlite3.Connection:
    c = getattr(_local, "conn", None)
    if c is None:
        config.ensure_dirs()
        c = sqlite3.connect(str(config.DB_PATH), timeout=30)
        c.row_factory = sqlite3.Row
        c.execute("PRAGMA journal_mode=WAL")
        c.executescript(SCHEMA)
        _local.conn = c
    return c


def get_state(key: str, default: Optional[str] = None) -> Optional[str]:
    row = conn().execute("SELECT value FROM state WHERE key=?", (key,)).fetchone()
    return row["value"] if row else default


def set_state(key: str, value: Optional[str]) -> None:
    c = conn()
    c.execute("INSERT INTO state(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
              (key, value))
    c.commit()


def get_item(item_id: str) -> Optional[sqlite3.Row]:
    return conn().execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()


def upsert_item(item: Dict[str, Any]) -> None:
    c = conn()
    cols = list(item.keys())
    values = [json.dumps(v) if k == "media" else v for k, v in item.items()]
    updates = ", ".join(f"{k}=excluded.{k}" for k in cols if k not in ("id", "sort_key", "added_at"))
    c.execute(
        f"INSERT INTO items({', '.join(cols)}) VALUES({', '.join('?' * len(cols))}) "
        f"ON CONFLICT(id) DO UPDATE SET {updates}",
        values,
    )
    c.commit()


def is_deleted(item_id: str) -> bool:
    return conn().execute("SELECT 1 FROM deleted WHERE id=?", (item_id,)).fetchone() is not None


def delete_item(item_id: str, code: str, remember: bool) -> None:
    """Remove from the library. remember=True keeps future syncs from downloading it again."""
    import time
    c = conn()
    c.execute("DELETE FROM items WHERE id=?", (item_id,))
    if remember:
        c.execute("INSERT OR REPLACE INTO deleted(id, code, deleted_at) VALUES(?, ?, ?)",
                  (item_id, code, int(time.time())))
    else:
        c.execute("DELETE FROM deleted WHERE id=?", (item_id,))
    c.commit()


def count() -> int:
    return conn().execute("SELECT COUNT(*) FROM items WHERE status='ok'").fetchone()[0]


KIND_FILTERS = {
    "reels": ("reel", "video"),
    "photos": ("photo", "carousel"),
}


def list_items(offset: int = 0, limit: int = 24, q: str = "", kind: str = "all") -> Dict[str, Any]:
    where = ["status='ok'"]
    args: List[Any] = []
    if kind in KIND_FILTERS:
        kinds = KIND_FILTERS[kind]
        where.append(f"kind IN ({', '.join('?' * len(kinds))})")
        args.extend(kinds)
    q = q.strip()
    if q:
        like = f"%{q.lstrip('@#')}%"
        where.append("(caption LIKE ? OR username LIKE ? OR full_name LIKE ?)")
        args.extend([like, like, like])
    clause = " AND ".join(where)
    c = conn()
    total = c.execute(f"SELECT COUNT(*) FROM items WHERE {clause}", args).fetchone()[0]
    rows = c.execute(
        f"SELECT * FROM items WHERE {clause} ORDER BY sort_key DESC LIMIT ? OFFSET ?",
        args + [limit, offset],
    ).fetchall()
    return {"items": [to_api(r) for r in rows], "total": total, "has_more": offset + len(rows) < total}


def _media_url(rel: Optional[str]) -> Optional[str]:
    return f"/media/{rel}" if rel else None


def to_api(row: sqlite3.Row) -> Dict[str, Any]:
    media = []
    for m in json.loads(row["media"] or "[]"):
        media.append({
            "type": m["type"],
            "url": _media_url(m.get("file")),
            "poster_url": _media_url(m.get("poster")),
            "width": m.get("width"),
            "height": m.get("height"),
        })
    return {
        "id": row["id"],
        "code": row["code"],
        "kind": row["kind"],
        "username": row["username"],
        "full_name": row["full_name"],
        "avatar_url": _media_url(row["avatar"]),
        "caption": row["caption"],
        "taken_at": row["taken_at"],
        "saved_at": row["sort_key"] // 1000,
        "permalink": row["permalink"],
        "media": media,
    }
