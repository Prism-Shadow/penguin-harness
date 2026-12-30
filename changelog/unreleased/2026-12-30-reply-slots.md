# Let a plugin draw the replies of an Agent

- **Date:** 2026-12-30
- **Type:** feat
- **Scope:** `library/session`, `library/messaging`, `library/trace`, `packages/web-plugin`, `packages/web`, `packages/ui`, `packages/server`, `packages/cli`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-30-reply-slots.zh.md)

- **Web App.** A plugin can fill the new slot `ChatModule.replyRenderers` and draw every assistant reply, prose included, while it streams and afterwards. It learns which reply the reader can answer, can put text into the message box, and gets a name for each reply that stays the same across page loads. A plugin loaded at run time can fill the slot too. Copy, read aloud and the outline take the reply as the plugin puts it into text.
- **Command line and messaging.** A server module can fill `ReplyTextModule.plain` and give a reply as text, also piece by piece. `?replies=plain` on a Session's messages and stream returns replies this way; `penguin run`, `input` and `log` use it for what they print, and `--json` keeps the original.
- **Without such a plugin** a reply stays readable: a tag at the start of a line is left out and its text is kept, and the app says when a part of the reply needs a plugin.
