# The chat is drawn with the component library's own parts

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `web`, `kit`

[简体中文](2026-12-25-chat-on-kit-parts.zh.md)

- The chat's top bar, its details, the dock and the message box, and the cover over the Files panel of a machine that is offline, use parts of the component library in place of shapes drawn for one screen. New parts: `IconText`, `CoveredPane`, `SortableDropLine`, `ChatHeaderStats`, `ChatHeaderFind`, `MessageScrollerNotice`, `AttachmentProgress`, `PromptInputCover` and `DockTabAction`; `AgentAvatar` has a size `xs` for a line of text.
- A conversation whose machine is offline shows its notice in the same place as the message box, without a line across the page.
- The context panel is as high as what it holds: no empty strip under a short ranking, and no jump from tools to files.
