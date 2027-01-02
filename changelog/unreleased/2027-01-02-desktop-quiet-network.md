# The desktop app goes online only where you would expect

- **Date:** 2027-01-02
- **Type:** feature
- **Scope:** `desktop`, `web`, `server`
- **PR:** [#2633](https://github.com/Prism-Shadow/penguin-harness/pull/2633)

[中文版](2027-01-02-desktop-quiet-network.zh.md)

The desktop app downloads its spell-check dictionary from the project's own release server instead of Google, sends nothing with an update check that tells one installation from another, and has a switch for automatic update checks.

## Spell check

- On Windows and Linux the app downloads the dictionary for the system's language from the bucket of the releases. This holds for every session of the app, the built-in browser's included. macOS uses the system's spell checker and downloads nothing.
- When the server has no dictionary for a language, there is no spell check for it. Google is never asked instead. A dictionary already on disk is kept and used.
- The workflow "Publish spell-check dictionaries" takes the dictionaries from the Electron release in use, checks them against the lockfile and the Chromium source, and publishes them with their licence texts and sources. The release workflow warns when the ones for the current Electron are missing.

## Update checks

- Every installation sends the same value in `x-user-staging-id`, for the metadata, the packages and their redirects. The random id an earlier version left in `.updaterId` is replaced by that value at the next start.
- Settings → General has **Check for updates automatically**, in the app's own window only, on by default. Turned off, the app opens no connection for updates until you check yourself.
- `PENGUIN_UPDATE_CHECK=off` has the same effect on the desktop app, and the switch then shows off and cannot be changed. Before, the variable reached only the server.
- The app chooses its download source with the first check, about 20 seconds after the window is shown, instead of as soon as it is shown.
- The app's own window no longer has the server look for releases as well. A browser signed in to the server still does.
- `PUT /api/desktop/update/auto-check` carries the switch to the app, and the updater's status has `autoCheck`.
