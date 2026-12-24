# A file open in the panel is current when you come back to it

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/workspace`, `web`

[中文版](2026-12-24-open-file-is-current.zh.md)

When an Agent changed a file while you were on another page, such as Agents, or had the Files panel closed, the panel still showed the old text on your return. Now it shows the file as it is on disk, and you stay at the place where you were reading.

## Details

- A file deleted meanwhile says that it is no longer there.
- Text you typed and haven't saved stays as it is, and the editor says that the file has changed on disk.
- A picture or recording that an Agent makes again while you watch is the new one, too, once its turn ends.
- A video, PDF or web page that hasn't changed is not loaded again.
