# The storage page has its full height before the sizes arrive

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `plugins/storage`

[中文版](2026-12-23-storage-sizes-hold.zh.md)

In the storage settings, everything under the first box jumped down when the first measurement after a start of the server ended, because a short box gave way to three taller parts. The bar of what takes the space and the kinds of data under it now stand there at their full height from the start, and the sizes come into their places.

## Details

- The kinds of data keep the same room whichever of them are found.
- On a phone the time of the measurement has its own line, so the button for a new measurement no longer moves with it.
- A first measurement that fails says why in the bar's place.
