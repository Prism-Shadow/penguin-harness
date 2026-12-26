# Settings rows keep their text at every window width, and hold still while a page loads

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-22-settings-every-width.zh.md)

In windows 768 to 832 px wide, the names under Module requests disappeared. They stay now. At in-between widths, a field or a long value gets narrower before it squeezes the text beside it.

On Server and Account & users, the rows below a list that was still loading jumped when it arrived. They now appear once, in their final place.
