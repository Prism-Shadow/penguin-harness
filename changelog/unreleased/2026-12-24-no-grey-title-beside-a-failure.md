# A page that couldn't open no longer looks as if it were loading

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `agent`, `organization`, `web`

[中文版](2026-12-24-no-grey-title-beside-a-failure.zh.md)

When an Agent or a company's overview couldn't be read, a grey bar could still stand where its name goes, above the message. The title is now “Agent settings” or “Overview” until the name is known. An Agent the server couldn't read has a Retry button, which keeps its place and the keyboard's focus while it asks again.
