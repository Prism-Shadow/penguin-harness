# A report on what PenguinHarness sends over the network

- **Date:** 2027-01-02
- **Type:** docs
- **Scope:** `docs`, `scripts`
- **PR:** [#2635](https://github.com/Prism-Shadow/penguin-harness/pull/2635)

[中文版](2027-01-02-network-report.zh.md)

The docs have a new page, [Network Report](https://penguin.ooo/docs/network-report/). It lists every connection PenguinHarness opens, when, to whom and with what content, and how to turn it off. The list comes from the code and from a recording of everything version 0.2.23 sent.

## Details

- `scripts/network-report/run.sh` repeats the recording for a release package, on Linux and without root access. It runs the release in a network of its own, decrypts and stores what it sends, and searches it for planted marks. A planted leak shows first that the recorder finds such marks.
- The model is a stand-in service on the same machine, so a run needs no API key.
- Options cover the Web App in a Chromium browser, the desktop app, and a run with the update check, the plugin market document and the plugin index turned off.
