# The desktop app is an ordinary client, and an update stops every process of its installation first

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `desktop`, `server`, `web`, `docs`
- **PR:** [#2137](https://github.com/Prism-Shadow/penguin-harness/pull/2137)
- **Issue:** [#2126](https://github.com/Prism-Shadow/penguin-harness/issues/2126)
- **Breaking:** yes — `/api/me` no longer carries `desktopMode`, `PENGUIN_DESKTOP_TOKEN` is ignored, and the desktop app no longer runs single-user

[中文版](2026-12-10-desktop-plain-client.zh.md)

Desktop mode and attach mode are gone. The server behaves the same whether the desktop app, `penguin server` / `penguin web`, launchd or cron started it, and the desktop app is a client of it with a credential of its own: a `desktop` session it mints into the data root. Updating the app from its window or its menu now closes the windows and stops every process of the app's own installation before ShipIt (macOS), NSIS (Windows) or the AppImage swap replaces the files, which ended "App Still Running" and the installer's "cannot be closed" when a `penguin server` or `penguin web` from the bundled command was running.

## The app on launch and quit

- The app connects to the server holding its data root when there is one and starts its own otherwise. Either way it signs its window in with a minted session and opens the desktop link, `GET /api/desktop/link`: a WebSocket that carries the updater, tray, folder-access, window and built-in-browser frames the forked server's message port used to carry.
- A server of the app's own installation that reports a version other than the app's (one that was running before an update) is stopped and replaced; servers of other installations are connected to whatever they run. When a server the app did not start goes away, the app waits up to 10 seconds for it to come back before starting its own.
- Quitting stops only a server the app started.

## Updating

- Every install path goes through one gate: close every window (a window with unsaved edits asks first, and **Keep editing** cancels the update with nothing stopped), stop the app's own server, then stop every other process running from the installation — the data root's server through its shutdown endpoint when it runs this installation, the rest with SIGTERM, then SIGKILL (`taskkill /T /F` on Windows). Processes are matched by executable path inside the `.app` bundle, the install directory or the AppImage, never by name; the app's own processes and Squirrel's ShipIt are left alone.
- `desktop.log` lists each process stopped, its command and the method. A process that will not exit, or is started again (a launchd job, a cron entry, a service), stops the update within about 30 seconds with a dialog naming its pid, command and parent; the window then reopens.
- The About dialog has one desktop path in the app's window whoever started the server; while the app is not linked, the section says so on one line with a **Retry** text action, the relays answer `503` `shell_unreachable`, and nothing falls back to `penguin update`.

## Server

- Every server serves the desktop routes. They check the caller — a `desktop` session — and whether an app is linked: `403` `desktop_shell_only` for any other session, `503` `shell_unreachable` while no app is linked. `POST /api/desktop/shutdown` takes an admin `desktop` session instead of a Bearer token.
- Users and Project members can be managed in the desktop app; the `desktop_single_user` refusal is gone. The first-login link is printed whoever started the server.
- The built-in browser is offered while a desktop app is linked to the server, whoever started it; without a link the server offers the Chrome backend and accepts a hub as a machine.
- `PENGUIN_ACCEPT_OWN_ORIGIN=1`, which the app sets on a server it starts, replaces the desktop token as the switch for accepting the request's own origin during the Penguin Remote transition.

## Compatibility

- API clients that read `desktopMode` from `GET /api/me` get nothing: read `sessionVia === "desktop"` to recognise the desktop app's window.
- A script that set `PENGUIN_DESKTOP_TOKEN` to drive the desktop endpoints must sign in with a `desktop` session instead; `/api/auth/claim` no longer redeems a desktop token.
- Compatibility with older pushed platforms and older layers is described in [backward compatibility](2026-12-10-backward-compatibility.md).
