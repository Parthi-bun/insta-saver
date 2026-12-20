import http.server
import os
import threading

import pytest

from insta_saver import auth, config, db, login
from insta_saver.server import create_app
from insta_saver.sync import Syncer


@pytest.fixture
def library(tmp_path, monkeypatch):
    media = tmp_path / "media"
    for name, path in {"LIBRARY_DIR": tmp_path, "MEDIA_DIR": media, "ITEMS_DIR": media / "items",
                       "AVATARS_DIR": media / "avatars", "DB_PATH": tmp_path / "library.db",
                       "SESSION_FILE": tmp_path / "session.json", "LOG_DIR": tmp_path / "logs",
                       "LOGIN_PROFILE": tmp_path / "login-window", "DOWNLOAD_DELAY": (0, 0)}.items():
        monkeypatch.setattr(config, name, path)
    monkeypatch.setattr(db, "_local", threading.local())
    config.ensure_dirs()
    yield tmp_path
    db.conn().close()


class FakeInstagram:
    def download(self, url, dest, chunk=0):
        dest.write_bytes(b"data from " + url.encode())


REEL = {"pk": "42", "code": "ABC", "media_type": 2, "product_type": "clips", "taken_at": 1,
        "user": {"username": "someone", "full_name": "Some One", "profile_pic_url": "avatar"},
        "caption": {"text": "café ☕"}, "video_versions": [{"url": "video", "width": 9, "height": 16}],
        "image_versions2": {"candidates": [{"url": "poster", "width": 9, "height": 16}]}}


def test_save_serve_and_delete(library):
    syncer = Syncer(enabled=False)
    assert syncer._save(FakeInstagram(), REEL, 1000, True)
    client = create_app(syncer).test_client()
    item = client.get("/api/items").get_json()["items"][0]
    assert item["caption"] == "café ☕"
    assert item["media"][0]["url"] == "/media/items/ABC/0.mp4"  # forward slashes on every system
    with client.get(item["media"][0]["url"]) as response:
        assert response.data == b"data from video"
    assert client.post("/api/items/42/delete", json={"unsave": True}).status_code == 502  # not logged in
    assert (config.ITEMS_DIR / "ABC").exists()
    assert client.post("/api/items/42/delete", json={"unsave": False}).get_json()["ok"]
    assert not (config.ITEMS_DIR / "ABC").exists()
    assert db.is_deleted("42")


def test_only_this_computer_can_use_it(library):
    client = create_app(Syncer(enabled=False)).test_client()
    assert client.get("/api/status").get_json()["app"] == "insta-saver"
    assert client.get("/api/status", headers={"Host": "evil.example"}).status_code == 403
    for path in ("/api/quit", "/api/login", "/api/sync"):
        assert client.post(path, headers={"Origin": "https://evil.example"}).status_code == 403


def test_session_is_private(library):
    with pytest.raises(auth.NoSessionError):
        auth.load_session()
    auth.save_pasted_session("123%3Asecret", "Browser/1")
    session = auth.load_session()
    assert session["cookies"] == {"sessionid": "123%3Asecret", "ds_user_id": "123"}
    if os.name == "posix":
        assert config.SESSION_FILE.stat().st_mode & 0o077 == 0
    auth.log_out()
    with pytest.raises(auth.NoSessionError):
        auth.load_session()


class LoginPage(http.server.BaseHTTPRequestHandler):
    """Stands in for Instagram: the second page it sends you to sets the session cookies."""

    def do_GET(self):
        self.send_response(200)
        if self.path == "/in":
            for cookie in ("sessionid=abc", "ds_user_id=7", "csrftoken=t"):
                self.send_header("Set-Cookie", cookie + "; HttpOnly; Path=/")
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(b"<script>setTimeout(() => { if (location.pathname === '/') location = '/in' }, 1500)</script>")

    def log_message(self, *args):
        pass


@pytest.mark.skipif(not login.find_browser(), reason="needs a Chrome-family browser")
def test_login_window(library):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), LoginPage)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        session = login.capture_session(f"http://127.0.0.1:{server.server_port}/", "127.0.0.1", 60,
                                        ["--headless=new", *(["--no-sandbox"] if os.environ.get("CI") else [])])
    finally:
        server.shutdown()
    assert session["cookies"] == {"sessionid": "abc", "ds_user_id": "7", "csrftoken": "t"}
    assert "Mozilla" in session["user_agent"]
    assert not config.LOGIN_PROFILE.exists()  # the temporary profile is gone
