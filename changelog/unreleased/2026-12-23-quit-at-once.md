# On a busy Mac, the desktop app is gone right after you quit it

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `desktop`

[中文版](2026-12-23-quit-at-once.zh.md)

On macOS the desktop app now ends as soon as its server has stopped and its data is saved. Before, on a busy Mac, it stayed in the Dock for 15 seconds to more than a minute and a half after its windows had closed, and opening it again in that time did nothing.

## Details

- Before it ends, the app makes sure that what its pages stored is on the disk: a message you were typing, and the cookies of the built-in browser. If that takes longer than a second, the app ends the slow way, as before.
- A download that is still running is cancelled and its unfinished file deleted, as before.
- It also ends the slow way if you changed the zoom in the last ten seconds or so before quitting, so that the new zoom is kept.
- Restarting for an update is unchanged, and so are Windows and Linux.
