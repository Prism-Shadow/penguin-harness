# Installer: no RAM-backed temporary files, and every slow step says what it is doing

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `install.sh`, `install.ps1`, `library/machine`
- **PR:** [#2162](https://github.com/Prism-Shadow/penguin-harness/pull/2162)

[中文版](2026-12-11-installer-low-memory.zh.md)

`install.sh` kept its working files in `mktemp -d`, which is `/tmp`. On Linux servers where `/tmp` is a tmpfs (the default on Debian 13, Fedora and Arch), the downloaded bundle, the payload taken out of it and the unpacked program tree — about 1.6 GB for `linux-x64` — were all held in RAM: on a 2 GB machine the install either failed with "No space left on device" during extraction or used up the memory and made the machine unresponsive. After `Bundle checksum OK.` it also printed nothing for every remaining step.

## Details

- The working directory is now a `.install.XXXXXX` directory inside the install home (`~/.penguin` by default), on disk and on the same filesystem as the final directories, so moving the program into staging is a rename instead of a copy. A failed first install removes the install home it created when it is empty.
- The downloaded bundle is deleted once it is unpacked, and the extracted payload once it is extracted. A local archive passed with `--archive` is never deleted.
- The bundle/program-archive check reads only the archive's first MiB instead of decompressing the whole archive a second time.
- New progress lines: `Opening installer bundle ...`, `Extracting ...`, `Installing ...` and, on an upgrade, `Removing the previous version ...`. `install.ps1` already printed the first two and now prints the last two.
- Both checksum layers, the preflight run of the candidate, the swap and the rollback are unchanged.
- When an installer run on a remote machine fails, the failure detail no longer includes the progress lines (`Extracting ...`, `Installing ...`) printed just before the program's own error.
