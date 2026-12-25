# Files panel: video and audio play in place; one Edit button in every view

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `workspace`, `ui`, `web`
- **PR:** [#2168](https://github.com/Prism-Shadow/penguin-harness/pull/2168)

[中文版](2026-12-11-file-preview-media.zh.md)

Video files (`mp4`, `m4v`, `webm`, `mov`, `ogv`) and audio files (`mp3`, `wav`, `m4a`, `aac`, `ogg`, `oga`, `opus`, `flac`) now play in the Files panel, the read-only file browser and an organization's cited-file preview, in the browser's own player. The player loads the file straight from its content URL and fetches only its metadata until Play is pressed. When the browser cannot decode a file, the preview says so and points to Download. `avif`, `bmp` and `ico` images now preview inline too. The content endpoint serves these files with their real media types.

The file viewer now has a single Edit button. It sits in the path row, next to the Preview / Source toggle, whichever view is on screen, and it always opens the source editor. The pill floating over the text now holds only Wrap, Copy code and, for an HTML file, Open in new tab.
