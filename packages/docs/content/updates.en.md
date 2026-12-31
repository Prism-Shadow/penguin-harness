---
title: Update PenguinHarness
description: Check which version you are running, and update the desktop app, a CLI install, or a Docker deployment.
---

Check which version of PenguinHarness you are running, and update it in the way that matches your install.

- **Which version is running?** See [Check the running version](#check-the-running-version).
- **Updating from the browser?** See [Update from the Web App](#update-from-the-web-app).
- **Using the desktop app?** See [Update the desktop app](#update-the-desktop-app).
- **Installed the CLI?** See [Update a CLI install](#update-a-cli-install).
- **Running in Docker?** See [Update a Docker deployment](#update-a-docker-deployment).
- **Have remote machines?** See [Update remote machines](#update-remote-machines).
- **Want to test the next version early?** See [Try a release candidate](#try-a-release-candidate).
- **Don't want update checks?** See [Turn off the update check](#turn-off-the-update-check).

## Check the running version

In the Web App:

- The new-chat page shows the running version on a version line such as `vX.Y.Z · Last updated Jul 26`. The release workflow stamps the date into the build, so it is shown without any network access. Dev builds and releases from before the stamping, v0.1.2 and earlier, show no date.
- In the sidebar user menu, the **About** row directly under **Settings** shows the running version, muted, on its right.

In a terminal:

- `penguin -v`, the same as `penguin version`, prints the running build's one-line identity, and `penguin version --json` prints the full build info. See [penguin version](/cli#penguin-version).
- `penguin update --check` reports the installed and the latest versions and changes nothing.

## Update from the Web App

Updating works the way an app updater does, from one dialog.

### Open the About dialog

Two entries open the dialog:

- The **About** row directly under **Settings** in the sidebar user menu. While an update is moving, a status line appears under it: **Checking…**, **New version vX available**, **Downloading vX 42%** or **Restart to update to vX**. Selecting the row opens the About dialog; the update runs in its **Software Update** section.
- The small superscript on the new-chat page's version line. It reads **New version available** when a release is offered, **Downloading update** while a download runs, and **Restart to update** once the download is ready.

### Run the update

1. Open the About dialog. Its **Software Update** section shows the result of the last check, and the app checks GitHub once per page load. **Check for updates** runs a fresh check that skips the cached result.
2. When a newer release is available, the dialog offers it with a **Release notes** link. Nothing is downloaded until you continue.
3. Click **Download and update**. A progress bar follows the download.
4. To keep working, close the dialog. Closing cancels nothing: the **About** row keeps showing the percentage under its label, and once the release is ready, a dot appears on the user button and a toast announces it.
5. Click **Restart and update** to finish.

> [!NOTE]
> Non-admins can read the release notes but cannot run the update.

If the download fails, the dialog shows the update command's own output and offers **Retry**. An install that cannot update itself, such as a source checkout, an unrecognized layout, or Windows, says why in the dialog.

### What happens on a server

- The download is `penguin update` running in the background, and the progress bar reads the installer's own progress. The data directory is not touched.
- The restart is real when the service runs under `penguin web` or `penguin server`, which supervise it: the service comes back on the new release, and the page reloads by itself.
- When the service was started some other way, the dialog tells you to restart it by hand instead.

## Update the desktop app

In the desktop app, the same dialog drives the app's own updater. It does so only in the app's own window, where the server release never appears.

The app checks for releases on its own schedule but never downloads on its own. A release it finds shows up as the dot on the user button and under the **About** row. To install it:

1. Open the About dialog.
2. Click **Download and update**. The percentage is the updater's real progress.
3. Click **Restart and update**. The app restarts into the downloaded build.

The app's native **Check for Updates…** menu item offers the same download-then-restart steps in native dialogs.

This works the same whoever started the server the app is connected to: the app itself, `penguin server` or `penguin web`, or a launchd or cron job.

Before the new build is installed, the app closes its windows and stops every process of its own installation, so that nothing holds the files being replaced:

- the server the app started;
- a `penguin server` or `penguin web` running from the app's bundled `penguin`, whoever started it;
- any other process running from the app's files.

The app asks a server to shut down first and ends the rest; `desktop.log` lists each process it stopped and how. Processes of another installation, such as a CLI install of `penguin` or a source checkout, are never touched. If a window has unsaved edits, the app asks first, and **Keep editing** cancels the update with nothing stopped.

If a process does not exit, or exits and is started again — typically by a launchd job, a cron entry or a service — the update stops and a dialog names the process, its pid and its parent. Stop or unload that job, then click **Restart and update** again.

> [!NOTE]
> A browser signed in to a server that runs the app's bundled `penguin` shows the server update in its About dialog, and the server answers that its `penguin` is updated with the desktop app. Only the app's own window updates the app.

Two forms of the app cannot replace themselves, and the dialog says so: a Linux install owned by the system package manager (`.deb`), which you update through the package manager, and a development run. The [Desktop app](/quickstart-desktop) page covers the installers.

### The bundled `penguin` command

The `penguin` command that the desktop app installs comes from the same build as the app, so updating the app updates the command. Running `penguin update` with that command changes nothing: it explains that the command is replaced when the app updates, and points you to the application menu.

## Update a CLI install

`penguin update` upgrades an install in place, with the mechanism it was installed with:

```bash
penguin update --check     # report versions only
penguin update             # upgrade to the latest release, after confirming
```

| Install type | What `penguin update` does |
| --- | --- |
| Tarball install (`install.sh`) | Re-runs the official installer |
| Global npm/pnpm/yarn/bun install | Runs that package manager's global install |
| Source checkout | Refuses; update it with `git pull` and a rebuild |

`--release <tag>` targets a specific release, and `-y` skips the confirmation. The data root is never touched.

> [!NOTE]
> On Windows, `penguin update` does not upgrade in place and tells you what to run instead. To upgrade an install made with the Windows installer, run the installer again.

Running the install script again also upgrades an install; its files are swapped atomically. See [penguin update](/cli#penguin-update) for every option and the download source rules, and the [Installation reference](/quickstart-cli#installation-reference) for the installers.

## Update a Docker deployment

Pull a newer tag and recreate the container. The data root is on the volume and carries over:

```bash
docker compose pull && docker compose up -d
```

Updating from inside the container is not supported. See [Upgrade the container](/quickstart-docker#upgrade-the-container) for the details.

## Update remote machines

A remote machine must run the same version as the server it is connected to. When the versions differ, the server cannot connect to the machine: conversations on it stop updating live, although their lists still load.

After updating the server, bring every machine to the same version from the **Machines** page: **Update** on one machine, or **Update all**. Each update reinstalls the program on that machine and restarts its server, so anyone using it is briefly cut off.

If a machine already shows the server's version but still cannot connect, use **Restart server** on it. If it still cannot connect, reinstall the server's version on that machine.

## Try a release candidate

A release candidate is the next version, published for testing before the release. Its version ends in `-rc.N`, such as `v0.3.0-rc.1`. An update never moves a release to a candidate: you get one only by installing it yourself.

| Install | How to get the candidate |
| --- | --- |
| Desktop app | Download its installer from the pre-release on the [releases page](https://github.com/Prism-Shadow/penguin-harness/releases) |
| CLI install | `penguin update --release v0.3.0-rc.1` |
| npm | `npm install -g @prismshadow/penguin-cli@0.3.0-rc.1` |

Once you run a candidate, updates offer you the next candidates and then the release they lead to. After you install that release, you are offered releases only.

> [!WARNING]
> A candidate opens the same data directory and may upgrade the data in it. An older version is not guaranteed to read upgraded data. Back up the data directory first, or run the candidate on another one by setting `PENGUIN_HOME`.

To stop early, install a release by its version, for example with `penguin update --release`.

## Turn off the update check

Set `PENGUIN_UPDATE_CHECK=off` to turn off the automatic release check. That is all it turns off: model requests, an enabled remote-control connection, provider key authorization and the proxy test still reach the network. With the check off, the update dialog says **Update checks are disabled (PENGUIN_UPDATE_CHECK=off)**. See the [Configuration Reference](/configuration#environment-variables).
