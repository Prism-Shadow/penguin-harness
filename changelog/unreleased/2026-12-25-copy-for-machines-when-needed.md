# A first start no longer unpacks a copy of the app that only other machines need

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2498](https://github.com/Prism-Shadow/penguin-harness/pull/2498)

[中文版](2026-12-25-copy-for-machines-when-needed.zh.md)

The app carries a copy of itself to install on other machines. Each new version unpacked it at its first start, for everyone: about 110 MB on disk, 3 seconds of processor time and over 1 GB of memory. It is now unpacked at the first install on another machine; with such a machine, a new version still unpacks it at its first start. Copies of earlier versions are removed at the next start.

Until the first install, the Machines page names the app's version without the suffix of its build.
