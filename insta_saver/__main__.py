"""Command line. The installer and the desktop icon use these for you."""
from __future__ import annotations

import argparse
import logging
import os
import sys
from logging.handlers import RotatingFileHandler


def _setup_logging() -> None:
    from . import config
    config.ensure_dirs()
    handlers = [RotatingFileHandler(config.LOG_DIR / "insta-saver.log", maxBytes=2_000_000,
                                    backupCount=3, encoding="utf-8")]
    if sys.stderr:  # there is no console when started from an icon on Windows
        handlers.append(logging.StreamHandler())
    logging.basicConfig(level=logging.INFO, handlers=handlers,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("werkzeug").setLevel(logging.WARNING)


def _serve() -> int:
    from . import config, desktop
    if desktop.is_running():
        print(f"Insta Saver is already running at {desktop.URL}")
        return 0
    if sys.stdout is None:
        sys.stdout = sys.stderr = open(os.devnull, "w", encoding="utf-8")
    _setup_logging()
    from .server import create_app
    from .sync import Syncer
    syncer = Syncer()
    app = create_app(syncer)
    syncer.start()
    print(f"Insta Saver is running at {desktop.URL}  (library: {config.LIBRARY_DIR})")
    app.run(host=config.HOST, port=config.PORT, threaded=True, use_reloader=False)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="insta-saver", description="Keeps your Instagram saves on this computer.")
    parser.add_argument("action", nargs="?", default="open",
                        choices=["open", "serve", "stop", "logout", "install", "uninstall"],
                        help="open (default): open the app; serve: run it in this terminal; stop: stop it until "
                             "next login; logout: forget the Instagram login; install/uninstall: icons and login item")
    parser.add_argument("--library", help="folder for your saves")
    parser.add_argument("--port", type=int)
    args = parser.parse_args()
    if args.library:
        os.environ["INSTA_SAVER_HOME"] = args.library
    if args.port:
        os.environ["INSTA_SAVER_PORT"] = str(args.port)

    from . import auth, config, desktop
    if args.action == "serve":
        return _serve()
    if args.action == "stop":
        return 0 if desktop.stop() else 1
    if args.action == "logout":
        auth.log_out()
        print("Logged out. Your library is still here.")
        return 0
    if args.action == "uninstall":
        desktop.uninstall()
        print(f"Insta Saver is removed. Your saves are still in {config.LIBRARY_DIR}")
        return 0
    if not (desktop.install() if args.action == "install" else desktop.open_app()):
        print(f"Insta Saver couldn't start. Another program may be using port {config.PORT}. "
              f"The log is in {config.LOG_DIR}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
