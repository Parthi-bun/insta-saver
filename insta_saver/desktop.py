"""Everything that differs between Windows, macOS and Linux: icons, starting at login, folders."""
from __future__ import annotations

import json
import os
import plistlib
import shlex
import shutil
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path
from typing import Dict, List, Optional

from . import config

NAME = "Insta Saver"
LABEL = "io.github.parthi-bun.insta-saver"
URL = f"http://localhost:{config.PORT}"
MAC, WINDOWS = sys.platform == "darwin", sys.platform == "win32"


def command(action: str) -> List[str]:
    """Runs this app with the same library and port, without a console window on Windows."""
    python = Path(sys.executable)
    if WINDOWS and python.with_name("pythonw.exe").is_file():
        python = python.with_name("pythonw.exe")
    return [str(python), "-m", "insta_saver", action,
            "--library", str(config.LIBRARY_DIR), "--port", str(config.PORT)]


# ---------- running ----------

def is_running() -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{config.PORT}/api/status", timeout=3) as r:
            return json.load(r).get("app") == "insta-saver"
    except (OSError, ValueError, AttributeError):
        return False


def _wait(running: bool, seconds: float) -> bool:
    deadline = time.time() + seconds
    while time.time() < deadline:
        if is_running() == running:
            return True
        time.sleep(0.25)
    return False


def start() -> bool:
    """Start the app in the background unless it's already running."""
    if is_running():
        return True
    if MAC and _plist().is_file():
        # launchd refuses to load the service for a moment after stopping it, so try a few times.
        for _ in range(10):
            _run("launchctl", "bootstrap", _domain(), str(_plist()))
            if _run("launchctl", "kickstart", f"{_domain()}/{LABEL}"):
                break
            time.sleep(0.5)
    else:
        detached = {"creationflags": subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP} \
            if WINDOWS else {"start_new_session": True}
        subprocess.Popen(command("serve"), cwd=Path.home(), stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **detached)
    return _wait(True, 45)


def stop() -> bool:
    if MAC:
        _run("launchctl", "bootout", f"{_domain()}/{LABEL}")
    if is_running():
        try:
            urllib.request.urlopen(urllib.request.Request(
                f"http://127.0.0.1:{config.PORT}/api/quit", data=b"", method="POST"), timeout=5).close()
        except OSError:
            pass
    return _wait(False, 15)


def open_app() -> bool:
    if not start():
        return False
    if not os.environ.get("INSTA_SAVER_NO_BROWSER"):
        webbrowser.open(URL)
    return True


def reveal(path: Path) -> None:
    """Show a file in Finder, File Explorer or the Linux file manager."""
    if MAC:
        subprocess.Popen(["open", "-R", str(path)])
    elif WINDOWS:
        subprocess.Popen(f'explorer /select,"{path}"')
    else:
        subprocess.Popen(["xdg-open", str(path if path.is_dir() else path.parent)])


# ---------- install ----------

def install() -> bool:
    config.ensure_dirs()
    stop()
    config.remember()
    (_install_mac if MAC else _install_windows if WINDOWS else _install_linux)()
    return start()


def uninstall() -> None:
    """Removes the app, its icons and the login item. Your library folder stays."""
    stop()
    for path in _shortcuts():
        if path.is_dir() and not path.is_symlink():
            shutil.rmtree(path, ignore_errors=True)
        else:
            path.unlink(missing_ok=True)
    config.SETTINGS_FILE.unlink(missing_ok=True)
    if not (config.APP_HOME / "bin").is_dir():
        return  # running from a source checkout, nothing else to remove
    if WINDOWS:  # a running program can't delete itself there, so leave that to a helper
        subprocess.Popen(f'cmd /c ping -n 4 127.0.0.1 >nul & rmdir /s /q "{config.APP_HOME}"', cwd=Path.home(),
                         creationflags=subprocess.CREATE_NO_WINDOW)
    else:
        shutil.rmtree(config.APP_HOME, ignore_errors=True)


def _shortcuts() -> List[Path]:
    if MAC:
        icon = Path.home() / "Desktop" / NAME
        ours = [icon] if icon.is_symlink() and os.readlink(icon) == str(_mac_app()) else []
        return [_plist(), *ours, *([_mac_app()] if _is_ours(_mac_app()) else [])]
    if WINDOWS:
        return [folder / f"{NAME}.lnk" for folder in _windows_folders().values()]
    return [folder / "insta-saver.desktop" for folder in _linux_folders()]


def _run(*args: str) -> bool:
    return subprocess.run(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0


# macOS: a login service, a small app for Spotlight, and an icon for it on the Desktop.

def _domain() -> str:
    return f"gui/{os.getuid()}"


def _plist() -> Path:
    return Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"


def _mac_app() -> Path:
    return Path.home() / "Applications" / f"{NAME}.app"


def _is_ours(app: Path) -> bool:
    try:
        info = plistlib.loads((app / "Contents" / "Info.plist").read_bytes())
    except (OSError, ValueError):
        return False
    return info.get("CFBundleIdentifier") == f"{LABEL}.launcher"


def _install_mac() -> None:
    _plist().parent.mkdir(parents=True, exist_ok=True)
    _plist().write_bytes(plistlib.dumps({
        "Label": LABEL, "ProgramArguments": command("serve"), "WorkingDirectory": str(Path.home()),
        "RunAtLoad": True, "KeepAlive": True, "ThrottleInterval": 30, "ProcessType": "Background"}))

    app, icon = _mac_app(), Path.home() / "Desktop" / NAME
    if app.exists() and not _is_ours(app):
        print(f"  Left {app} alone: a different app already has that name. Open {URL} instead.")
        return
    shutil.rmtree(app, ignore_errors=True)
    (app / "Contents" / "MacOS").mkdir(parents=True)
    (app / "Contents" / "Resources").mkdir()
    shutil.copy(config.STATIC_DIR / "icon.icns", app / "Contents" / "Resources" / "AppIcon.icns")
    (app / "Contents" / "Info.plist").write_bytes(plistlib.dumps({
        "CFBundleName": NAME, "CFBundleIdentifier": f"{LABEL}.launcher", "CFBundleExecutable": "open",
        "CFBundleIconFile": "AppIcon", "CFBundlePackageType": "APPL", "CFBundleVersion": "1",
        "CFBundleShortVersionString": "1.0", "LSUIElement": True,
        "LSArchitecturePriority": ["arm64", "x86_64"]}))
    launcher = app / "Contents" / "MacOS" / "open"
    launcher.write_text("#!/bin/sh\nexec " + shlex.join(command("open")) + "\n", encoding="utf-8")
    launcher.chmod(0o755)
    _run("codesign", "--force", "--sign", "-", str(app))
    if icon.is_symlink() or not icon.exists():  # never replace a real file
        icon.parent.mkdir(exist_ok=True)
        icon.unlink(missing_ok=True)
        icon.symlink_to(app)


# Windows: shortcuts on the Desktop, in the Start menu and in the Startup folder.

def _windows_folders() -> Dict[str, Path]:
    script = "'Desktop','Programs','Startup' | ForEach-Object { $_ + '=' + [Environment]::GetFolderPath($_) }"
    found = (line.strip().partition("=") for line in _powershell(script).splitlines())
    return {name: Path(path) for name, _, path in found if path}


def _powershell(script: str) -> str:
    prefix = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ErrorActionPreference = 'Stop'; "
    return subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", prefix + script],
                          check=True, capture_output=True, encoding="utf-8",
                          creationflags=subprocess.CREATE_NO_WINDOW).stdout


def _install_windows() -> None:
    def quote(text: str) -> str:
        return "'" + str(text).replace("'", "''") + "'"
    script = "$shell = New-Object -ComObject WScript.Shell\n"
    for name, folder in _windows_folders().items():
        program, *args = command("serve" if name == "Startup" else "open")
        script += (f"$s = $shell.CreateShortcut({quote(folder / (NAME + '.lnk'))}); "
                   f"$s.TargetPath = {quote(program)}; $s.Arguments = {quote(subprocess.list2cmdline(args))}; "
                   f"$s.WorkingDirectory = {quote(Path.home())}; "
                   f"$s.IconLocation = {quote(config.STATIC_DIR / 'icon.ico')}; $s.Save()\n")
    _powershell(script)


# Linux: standard .desktop files in the app menu, the login items and the Desktop.

def _linux_folders() -> List[Path]:
    data = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share")
    settings = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    folders = [data / "applications", settings / "autostart"]
    desktop = _linux_desktop()
    return folders + ([desktop] if desktop else [])


def _linux_desktop() -> Optional[Path]:
    path = Path.home() / "Desktop"
    if shutil.which("xdg-user-dir"):
        found = subprocess.run(["xdg-user-dir", "DESKTOP"], capture_output=True, text=True).stdout.strip()
        path = Path(found) if found else path
    return path if path.is_dir() and path != Path.home() else None


def _install_linux() -> None:
    def quote(arg: str) -> str:  # the quoting rules of the desktop entry format
        for char in '\\"`$':
            arg = arg.replace(char, "\\" + char)
        return '"' + arg.replace("\\", "\\\\").replace("%", "%%") + '"'
    for folder in _linux_folders():
        autostart = folder.name == "autostart"
        line = " ".join(quote(a) for a in command("serve" if autostart else "open"))
        folder.mkdir(parents=True, exist_ok=True)
        entry = folder / "insta-saver.desktop"
        entry.write_text("[Desktop Entry]\nType=Application\n"
                         f"Name={NAME}\nComment=Your saved Instagram posts, kept on this computer\n"
                         f"Exec={line}\nIcon={config.STATIC_DIR / 'icon.png'}\n"
                         "Terminal=false\nCategories=Network;\n", encoding="utf-8")
        entry.chmod(0o755)
        if not autostart and shutil.which("gio"):  # GNOME asks before opening it otherwise
            _run("gio", "set", str(entry), "metadata::trusted", "true")
