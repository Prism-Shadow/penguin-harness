# File routes no longer follow links out of their folders

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `server`, `organization`, `workbench`
- **PR:** [#2223](https://github.com/Prism-Shadow/penguin-harness/pull/2223)

[中文版](2026-12-11-file-routes-no-links.zh.md)

Four routes that read or write files by a client-supplied path now resolve the path on disk and keep it inside its folder: a symbolic link inside the folder is not followed.

- **Organization handbook** (`…/organizations/:orgId/handbook` and `…/handbook/files/*path`): a document must be a regular file inside `handbook/`, reached through no link. A link reads as a missing document (404), is not deleted, and is not written through: a write or delete whose path passes through a link is refused with `400 invalid_path`. `handbook/` itself may still be a link, so a knowledge base kept elsewhere on purpose keeps working.
- **Workbench pages** (`…/workbenches/:id/ui/*`): a file under `ui/`, or the code a TSX page compiled to, is served only when it is a regular file reached through no link; anything else is a 404.
- **Session scratchpad files** (`GET /api/sessions/:sessionId/scratchpad/:fileName`): a link in the scratchpad is a 404.
- **Recalling a queued message** with attachments: an attachment replaced by a link is left out of what comes back.

The check is one shared helper in `@prismshadow/penguin-library-http/contained-file`, the same one plugin pages already used (`containedFile`, re-exported from `@prismshadow/penguin-server/plugin` as before).
