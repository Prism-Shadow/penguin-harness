# Search opens with less work in its first frames

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-23-palette-restyles-less.zh.md)

Opening search over a long conversation makes its heaviest frame about a quarter lighter. It looks the same and takes the same time.

## Details

- The height of the result list, which the list measures a frame after it opens, no longer restyles every row in it.
- The rows of an open select are no longer restyled while its popup is being placed. That is a smaller step: in the app the difference is within the noise.
- Measured in the Web App with both changes off and on, on the graphics chip, 8 openings each: longest frame 6.3 to 4.5 ms (median), frames over 3 ms 10.0 to 7.4 per opening, main thread in total 61.5 to 57.1 ms.
