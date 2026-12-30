# A first start no longer unpacks a copy of the app that only other machines need

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2498](https://github.com/Prism-Shadow/penguin-harness/pull/2498)

[中文版](2026-12-25-copy-for-machines-when-needed.zh.md)

The app keeps a copy of itself to install on other machines. Each new version unpacked it at its first start, for everyone: about 110 MB on disk, 3 seconds of processor time and over 1 GB of memory. It is now unpacked when you first install on another machine. If you already have one, a new version still unpacks it at its first start, to bring that machine up to date.

The next start also removes the copies of earlier versions, which installs from npm and with the install script used to keep. Until the first install, the Machines page names the app's version without the suffix of its build.
