# The window answers while a conversation is being opened

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-23-conversation-drawn-in-pieces.zh.md)

A conversation you open was drawn in one long step, and nothing else could happen until it was done. It is now prepared in short steps while the page you came from stays, and then appears whole in one frame. A press in between is answered sooner, a conversation you press past is not shown on the way, and what you type in between waits for the message box of the conversation you chose, New chat included. Enter sends it there, never to the one you left.
