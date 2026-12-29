# A long chat opens while the disk is full

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `trace`

[中文版](2026-12-29-open-on-full-disk.zh.md)

Opening a long chat for the first time writes down marks, so that its history can be read in parts. On a full disk that write failed, and the chat with it. The history now opens without them, and they are written once there is room.
