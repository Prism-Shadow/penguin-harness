# See conversation costs in Support and AI Slides

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `plugins/penguin-support`, `plugins/use-bento-slides`, `library/workbench`, `library/session`, `packages/web`

[中文版](2026-12-27-support-session-link.zh.md)

Added a link to the conversation beside a Support question’s status and in the AI Slides chat panel. The amount included follow-ups from other windows in that conversation, not all work on the presentation or in the app. Starting a new conversation cleared the old amount. Archived conversations stayed out of the sidebar until explicitly unarchived.

In a standalone workbench, the link opened the conversation in a new tab and left unsent text in the editor. In App Center it opened in the same tab.

Fixed two problems with machine-specific links. A late Agent list could redirect the unarchive request and cost lookup to the local server. After unarchiving, the chat page could still show the archive notice until a reload.

## Workbench pages

Added `bindSessionLink(link, sessionId, locale)` for pages that display the link and `followSessionLink(sessionId, onChange)` for those that use the data directly. Both followed only the page’s own agent. The link showed the cost in the viewer’s currency and flagged unpriced usage.
