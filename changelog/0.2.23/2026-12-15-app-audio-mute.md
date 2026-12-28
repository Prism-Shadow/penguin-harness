# Apps: a speaker on the app that makes sound, and a click to mute it

- **Date:** 2026-12-15
- **Type:** feature
- **Scope:** `web`, `ui`, `server`, `library/http`, `library/workbench`
- **PR:** [#2250](https://github.com/Prism-Shadow/penguin-harness/pull/2250)

[中文版](2026-12-15-app-audio-mute.zh.md)

An app now shows when it makes sound, the way a browser tab does. While an app plays sound, a speaker appears just before the × on its row under **Apps** in the sidebar, and on its tab when it is docked beside a conversation. Select the speaker to mute the app: it changes to a crossed speaker, which stays there while the app is muted, even when it is silent. Select it again to unmute. The tooltip says what a click does: **Mute app** or **Unmute app**.

The mute is per app and kept with your account, so a muted app stays muted when you close and reopen it, after a reload, and in another browser. It works the same in the desktop app and in the Web App, and it covers sound from `<audio>` and `<video>`, from Web Audio, and from frames nested inside the app's page. A muted app keeps running; only its sound is silenced.

The server now adds a short audio script at the start of the `<head>` of every page it serves for an app (a workbench's `ui/` files and a plugin's pages). The rest of the page is served as written. A page from a server older than this version has no such script, so its app shows no speaker and cannot be muted.
