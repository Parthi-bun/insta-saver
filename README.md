<div align="center">
<img src="insta_saver/static/icon.svg" width="84" alt="">

# Insta Saver

**Keeps a copy of everything you save on Instagram, on your own computer.**<br>
Scroll it like reels, search it, and keep it even if the original disappears.

Windows · macOS · Linux

<img src="docs/feed.png" width="820" alt="The feed: a reel in the middle, pixel animals in the corner">
</div>

## Install

You need Chrome, Edge, Brave or Chromium for logging in. Nothing else.

**Windows** – open *PowerShell* from the Start menu, paste this and press Enter:

```powershell
irm https://raw.githubusercontent.com/Parthi-bun/insta-saver/main/install.ps1 | iex
```

**macOS or Linux** – open *Terminal*, paste this and press Enter:

```sh
curl -fsSL https://raw.githubusercontent.com/Parthi-bun/insta-saver/main/install.sh | sh
```

The app opens in your browser. Click **Log in to Instagram**, log in on Instagram's own page in the
window that appears, and you're done. Your saves start downloading straight away.

Next time, open it with the **Insta Saver** icon on your desktop or in your app menu. It also runs quietly
in the background from when you log in to your computer, so new saves arrive on their own.

## What it does

- **Saves everything:** reels, videos, photos and carousels, with captions and creators.
- **Feed:** scroll reels with the mouse wheel or keys, in fullscreen too.
- **Library:** a grid of everything, with search and filters.
- **Checks on its own:** every 3 days by default. The slider goes from 30 minutes to 30 days.
- **Delete and unsave:** remove something from your computer and, if you like, from Instagram too.
- **Pixel animals:** pet them, pick them up, feed them, or turn on their radio for rain sounds.

<img src="docs/library.png" width="820" alt="The library grid">

| Key | Does |
|---|---|
| <kbd>↑</kbd> <kbd>↓</kbd> or <kbd>J</kbd> <kbd>K</kbd> | Move between saves |
| <kbd>Space</kbd> | Play or pause |
| <kbd>M</kbd> · <kbd>F</kbd> · <kbd>/</kbd> | Mute · fullscreen · search |
| <kbd>Delete</kbd> | Delete this save |

## Please read first

- **This isn't an official app.** Instagram has no public way to export your saves, so this uses the same
  private requests as instagram.com. That's against Instagram's terms, and they could limit or suspend your
  account. It goes slowly on purpose to keep the risk low, but the risk is yours.
- **It can stop working** whenever Instagram changes its website. What you've already saved keeps working.
- **Personal use only.** The posts belong to the people who made them. Don't repost them.

## Privacy

- Everything stays on your computer. There's no server, account, tracking or analytics, and the app only
  talks to Instagram.
- You type your password into Instagram's page, never into this app. The login window is a separate, temporary
  browser profile. It's deleted once you're in, and your normal browser isn't touched.
- Your login session is kept in `session.json` in your library folder. Treat that file like a password.

## Questions

**Where are my files?** In the `InstaSaverLibrary` folder in your home folder. The folder button next to each
save takes you to it.

**How do I update?** Run the install command again. Your library and login stay.

**How do I remove it?** Your saves stay in `InstaSaverLibrary` until you delete that folder.

```powershell
& "$HOME\.insta-saver\bin\insta-saver.exe" uninstall   # Windows
```
```sh
~/.insta-saver/bin/insta-saver uninstall               # macOS or Linux
```

**How do I log out or switch accounts?** Run the same command with `logout` instead of `uninstall`, then open
the app and press *Sync now*.

**Can I use another folder or port?** Set `INSTA_SAVER_HOME` or `INSTA_SAVER_PORT` (default 8777) before
running the install command.

**It says "Needs login".** Instagram ends sessions now and then. Click *Log in* and do it again.

## For developers

```sh
git clone https://github.com/Parthi-bun/insta-saver && cd insta-saver
python3 -m venv .venv && .venv/bin/pip install -e ".[test]"
.venv/bin/python -m insta_saver serve   # run it
.venv/bin/python -m pytest              # test it
```

Python 3.10+, Flask and SQLite, with a plain HTML, CSS and JavaScript front end and no build step.

## Licence

[MIT](LICENSE)
