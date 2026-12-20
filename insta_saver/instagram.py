"""Minimal client for the endpoints instagram.com's own web app uses to show your Saved tab.

These endpoints are undocumented and can change; everything defensive here is on purpose.
"""
from __future__ import annotations

import json
import logging
import re
from typing import Any, Dict, List, Optional

import requests

log = logging.getLogger(__name__)

WEB_APP_ID = "936619743392459"  # public app id instagram.com's JS sends on every API call
# Normally replaced by the user agent of the browser you logged in with.
DEFAULT_USER_AGENT = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
SAVED_PATH = "/api/v1/feed/saved/posts/"
# instagram.com serves its web app shell (HTML) for some /api/v1 paths unless the request looks
# exactly like its own fetch() calls; i.instagram.com is the API host and only ever returns JSON.
API_HOSTS = ["https://www.instagram.com", "https://i.instagram.com"]
HOME_URL = "https://www.instagram.com/"
GRAPHQL_URL = "https://www.instagram.com/api/graphql"
# What instagram.com's bookmark button sends. The id names a query stored on Instagram's side and
# changes when they revise it: search the site's scripts for UNSAVE_MUTATION +
# "_instagramRelayOperation" to find the current one.
UNSAVE_MUTATION = "PolarisAPIUnsavePostMutation"
UNSAVE_DOC_ID = "27203919972607144"


class InstagramError(Exception):
    pass


class LoginRequired(InstagramError):
    pass


class RateLimited(InstagramError):
    pass


class Checkpoint(InstagramError):
    """Instagram wants the user to confirm something in the app/browser."""


class SavedPage:
    def __init__(self, medias: List[Dict[str, Any]], more_available: bool, next_max_id: Optional[str]):
        self.medias = medias
        self.more_available = more_available
        self.next_max_id = next_max_id


class InstagramClient:
    def __init__(self, cookies: Dict[str, str], user_agent: Optional[str] = None):
        self.s = requests.Session()
        for k, v in cookies.items():
            self.s.cookies.set(k, v, domain=".instagram.com")
        self.s.headers.update({
            "User-Agent": user_agent or DEFAULT_USER_AGENT,
            "Accept": "*/*",
            "Accept-Language": "en-US,en;q=0.9",
            "X-IG-App-ID": WEB_APP_ID,
            "X-Requested-With": "XMLHttpRequest",
            "X-CSRFToken": cookies.get("csrftoken", ""),
            "X-IG-WWW-Claim": "0",
            "X-ASBD-ID": "129477",
            "Referer": "https://www.instagram.com/",
            "Origin": "https://www.instagram.com",
            "Sec-Fetch-Dest": "empty",
            "Sec-Fetch-Mode": "cors",
            "Sec-Fetch-Site": "same-origin",
        })
        self._host = 0  # index into API_HOSTS; sticks to whichever host answered with JSON

    def _get_api(self, path: str, params: Dict[str, Any]) -> requests.Response:
        """GET an API path, moving to the next host if one answers with an HTML page."""
        r = None
        for i in range(self._host, len(API_HOSTS)):
            host = API_HOSTS[i]
            site = "same-origin" if "www." in host else "same-site"
            try:
                r = self.s.get(host + path, params=params, timeout=30, allow_redirects=False,
                               headers={"Sec-Fetch-Site": site})
            except requests.RequestException as e:
                raise InstagramError(f"Network error talking to Instagram: {e}") from e
            if "text/html" not in (r.headers.get("content-type") or ""):
                if i != self._host:
                    log.info("using API host %s", host)
                self._host = i
                return r
            log.info("%s answered %s with an HTML page; trying next host", host, path)
        assert r is not None
        return r

    def saved_page(self, max_id: Optional[str] = None) -> SavedPage:
        params = {"max_id": max_id} if max_id else {}
        r = self._get_api(SAVED_PATH, params)
        data = _json_or_none(r)
        message = (data or {}).get("message", "") if isinstance(data, dict) else ""

        if r.status_code == 429 or "wait a few minutes" in message.lower():
            raise RateLimited("Instagram asked us to slow down. Will retry later.")
        if r.status_code in (301, 302) or "login_required" in message or r.status_code == 401:
            raise LoginRequired("Your Instagram login has expired. Log in again.")
        if "checkpoint" in message or "challenge" in message:
            raise Checkpoint("Instagram wants you to confirm it's you. Open Instagram, complete the "
                             "prompt, then sync again.")
        if r.status_code == 403:
            raise LoginRequired("Instagram refused the request. Log in again.")
        if r.status_code != 200 or not isinstance(data, dict):
            text = r.text
            log.warning("unexpected saved-feed response: HTTP %s, type=%s, len=%s, url=%s, "
                        "markers=%s, start=%r",
                        r.status_code, r.headers.get("content-type"), len(r.content), r.url,
                        {m: (m in text) for m in ("loginForm", "LoginAndSignupPage", '"viewerId":null',
                                                  "checkpoint", "challenge", "not-logged-in")},
                        _redact(text[:300]))
            raise InstagramError(f"Unexpected response from Instagram (HTTP {r.status_code}).")

        medias = []
        for entry in data.get("items") or []:
            media = entry.get("media") if isinstance(entry, dict) and "media" in entry else entry
            if isinstance(media, dict) and media.get("pk"):
                medias.append(media)
        return SavedPage(medias, bool(data.get("more_available")), data.get("next_max_id"))

    def _page_tokens(self) -> Dict[str, str]:
        """Read the per-login security tokens instagram.com puts in its pages for its own requests."""
        try:
            r = self.s.get(HOME_URL, timeout=30, allow_redirects=False, headers={
                "Accept": "text/html,application/xhtml+xml", "Sec-Fetch-Dest": "document",
                "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Site": "none", "Origin": None, "Referer": None,
                "X-Requested-With": None, "X-IG-App-ID": None, "X-CSRFToken": None,
                "X-IG-WWW-Claim": None, "X-ASBD-ID": None})
        except requests.RequestException as e:
            raise InstagramError(f"network error: {e}") from e
        if r.status_code == 429:
            raise RateLimited("Instagram asked us to slow down. Try again later.")
        if "/challenge" in (r.headers.get("location") or ""):
            raise Checkpoint("Instagram wants you to confirm it's you. Open Instagram and complete the prompt.")

        def find(pattern: str) -> str:
            m = re.search(pattern, r.text)
            return m.group(1) if m else ""
        tokens = {
            "fb_dtsg": find(r'"DTSGInit(?:ial)?Data",\[\],\{"token":"([^"]+)"'),
            "lsd": find(r'"LSD",\[\],\{"token":"([^"]+)"'),
            "actor": find(r'"NON_FACEBOOK_USER_ID":"(\d+)"'),
        }
        if r.status_code in (301, 302) or tokens["actor"] == "0":
            raise LoginRequired("your Instagram login has expired. Log in again.")
        missing = [k for k, v in tokens.items() if not v]
        if missing:
            log.warning("instagram.com page had no %s (HTTP %s, %s bytes)", missing, r.status_code, len(r.content))
            raise InstagramError("Instagram's page has changed, so the app couldn't send the request.")
        return tokens

    def unsave(self, media_id: str) -> None:
        """Remove a post from your Instagram Saved. Raises InstagramError if it didn't work."""
        if not str(media_id).isdigit():
            raise InstagramError("Invalid post id")
        t = self._page_tokens()
        csrf = next((c.value for c in self.s.cookies if c.name == "csrftoken"), "") or ""
        try:
            r = self.s.post(GRAPHQL_URL, timeout=30, allow_redirects=False, headers={
                "X-FB-Friendly-Name": UNSAVE_MUTATION, "X-FB-LSD": t["lsd"], "X-CSRFToken": csrf,
            }, data={
                "av": t["actor"], "__user": "0", "__a": "1", "fb_dtsg": t["fb_dtsg"], "lsd": t["lsd"],
                "jazoest": "2" + str(sum(map(ord, t["fb_dtsg"]))),
                "fb_api_caller_class": "RelayModern", "fb_api_req_friendly_name": UNSAVE_MUTATION,
                "variables": json.dumps({"input": {
                    "media_id": str(media_id), "actor_id": t["actor"], "client_mutation_id": "1"}}),
                "server_timestamps": "true", "doc_id": UNSAVE_DOC_ID,
            })
        except requests.RequestException as e:
            raise InstagramError(f"network error: {e}") from e

        text = r.text
        if text.startswith("for (;;);"):
            text = text[len("for (;;);"):]
        try:
            data = json.loads(text)
        except ValueError:
            data = None
        data = data if isinstance(data, dict) else {}
        result = (data.get("data") or {}).get("xig_media_unsave")
        errors = data.get("errors") or []
        if r.status_code == 200 and result is not None and not errors:
            log.info("unsaved %s on Instagram", media_id)
            return

        message = "; ".join(str(e.get("message")) for e in errors if isinstance(e, dict)) or str(
            data.get("errorSummary") or data.get("message") or "")
        log.warning("unsave %s failed: HTTP %s, type=%s, start=%r", media_id, r.status_code,
                    r.headers.get("content-type"), _redact(text[:400]))
        low = message.lower()
        if r.status_code == 429 or "wait a few minutes" in low or "rate limit" in low:
            raise RateLimited("Instagram asked us to slow down. Try again later.")
        if "checkpoint" in low or "challenge" in low:
            raise Checkpoint("Instagram wants you to confirm it's you. Open Instagram and complete the prompt.")
        if r.status_code in (301, 302, 401) or "login_required" in low or "logged out" in low:
            raise LoginRequired("your Instagram login has expired. Log in again.")
        raise InstagramError(f"Instagram didn't accept the request (HTTP {r.status_code}"
                             f"{': ' + message if message else ''}).")

    def download(self, url: str, dest, chunk: int = 1 << 16) -> None:
        """Stream a CDN file to dest atomically (via a .part file)."""
        tmp = dest.with_name(dest.name + ".part")
        with self.s.get(url, stream=True, timeout=60, headers={"Referer": "https://www.instagram.com/"}) as r:
            if r.status_code != 200:
                raise InstagramError(f"Download failed (HTTP {r.status_code})")
            with open(tmp, "wb") as f:
                for block in r.iter_content(chunk):
                    f.write(block)
        if tmp.stat().st_size == 0:
            tmp.unlink()
            raise InstagramError("Downloaded an empty file")
        tmp.replace(dest)


def _redact(text: str) -> str:
    return re.sub(r'("?(?:sessionid|csrf_?token|ds_user_id|fb_dtsg|lsd)"?\s*[:=]\s*"?)[^",;&\s]+', r"\1<redacted>",
                  text, flags=re.I)


def _json_or_none(r: requests.Response) -> Optional[Any]:
    try:
        return r.json()
    except ValueError:
        return None


# ---------- parsing ----------

def _best(candidates: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    candidates = [c for c in candidates or [] if c.get("url")]
    if not candidates:
        return None
    return max(candidates, key=lambda c: (c.get("width") or 0) * (c.get("height") or 0))


def _parse_one(m: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    image = _best((m.get("image_versions2") or {}).get("candidates") or [])
    if m.get("media_type") == 2 or m.get("video_versions"):
        video = _best(m.get("video_versions") or [])
        if not video:
            return None
        return {"type": "video", "src": video["url"], "poster_src": image["url"] if image else None,
                "width": video.get("width") or m.get("original_width"),
                "height": video.get("height") or m.get("original_height")}
    if image:
        return {"type": "image", "src": image["url"], "poster_src": None,
                "width": image.get("width") or m.get("original_width"),
                "height": image.get("height") or m.get("original_height")}
    return None


def parse_media(m: Dict[str, Any]) -> Dict[str, Any]:
    """Turn an Instagram media object into our item dict (with remote URLs still in it)."""
    media_type = m.get("media_type")
    product = m.get("product_type") or ""
    if media_type == 8:
        kind = "carousel"
        parts = [p for p in (_parse_one(c) for c in m.get("carousel_media") or []) if p]
    else:
        kind = "reel" if product == "clips" else ("video" if media_type == 2 else "photo")
        one = _parse_one(m)
        parts = [one] if one else []

    user = m.get("user") or m.get("owner") or {}
    caption = m.get("caption") or {}
    code = m.get("code") or ""
    path = "reel" if kind == "reel" else "p"
    return {
        "id": str(m["pk"]),
        "code": code,
        "kind": kind,
        "username": user.get("username") or "",
        "full_name": user.get("full_name") or "",
        "avatar_src": user.get("profile_pic_url"),
        "caption": (caption.get("text") if isinstance(caption, dict) else "") or "",
        "taken_at": m.get("taken_at"),
        "permalink": f"https://www.instagram.com/{path}/{code}/",
        "parts": parts,
    }
