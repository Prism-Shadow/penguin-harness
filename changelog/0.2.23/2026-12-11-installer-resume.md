# Installer: running it again after an interruption just works, and the download resumes

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `install.sh`, `install.ps1`, `library/machine`
- **PR:** [#2177](https://github.com/Prism-Shadow/penguin-harness/pull/2177)

[中文版](2026-12-11-installer-resume.zh.md)

An install that stopped part way — Ctrl-C, a dropped ssh session, a killed process, a full disk — could leave working directories and a half-replaced program behind, and every new attempt downloaded the whole bundle again. On a server whose `/tmp` is a small tmpfs, an older installer also failed every time with `tar: … Cannot write: No space left on device`. Now running the same command again picks up where the last run stopped.

## Details

- **One install at a time.** A lock in the install directory (`flock` on `.installer.lock`, or a pid-checked `.installer.lock.d` where `flock` is missing; an exclusively opened `.installer.lock` on Windows) refuses a second install into the same directory while one runs, naming the running process, and leaves the first one's files alone.
- **Leftovers are cleaned up first.** The run that holds the lock finishes what a killed run left: a swap it left half done is rolled back to the previous version (the swap now records each new directory in `.old.<pid>/.swap-journal` before moving it, and marks the backup `.committed` once the new version has run from its final path; a committed backup is only deleted). It then removes stale `.install.*` and `.staging.*` directories, and the working directories older installers left in `TMPDIR` or `/tmp` (`tmp.*`, and a machine install's `penguin-release.*`) when they belong to the user, hold only installer files and have not changed for an hour.
- **The download is kept and resumes.** The published `.sha256` is fetched first; the bundle goes to `<install dir>/.cache/download` and belongs to that checksum, not to the host that served it. A partial download resumes (`curl -C -`; `Invoke-WebRequest -Resume`, or a ranged request on Windows PowerShell 5.1), also from the other source; a verified one is reused (`Using cached download …`); a kept file that does not match is discarded and downloaded once more. The download is deleted once the install works; `--keep-download` (`-KeepDownload`) keeps it.
- **Free space is checked up front.** Before downloading (when the release manifest gives the bundle's size) and before unpacking, the installer checks the filesystem that holds the install directory and stops with one `error:` line naming the filesystem, the MB needed and the MB free. Nothing is written to `TMPDIR` any more.
- **Failures say what to do.** A failed tar step names the step instead of ending on tar's own lines; both it and the disk-space error say what a re-run reuses. An interrupted run says how much of the download is kept. Messages no longer tell you to remove files by hand. On a machine install these `error:` lines are what the Machines page shows.
- Removing the program from a machine (`library/machine`) also removes the lock, the kept download and an interrupted install's working directories.
- Older installers' leftovers are handled as described in [the compatibility note](2026-12-11-backward-compatibility.md#leftovers-of-interrupted-installs-by-older-installers).
