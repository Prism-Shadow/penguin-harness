# A conversation that opens quickly shows no grey bars first

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/session`, `library/workspace`, `kit`

[中文版](2026-12-23-loading-bars.zh.md)

Opening a conversation for the first time used to flash three grey bars before its messages. The bars now appear only when loading takes longer than a moment, and they fade in where the messages will stand.

## Details

- The bars start 150 ms after the wait begins and stay until the messages are there. Until then the page under the title is empty.
- They stand on the messages' own column at every window width, also beside an open panel.
- In light mode, loading placeholders on every page are a little darker, so that they can be seen on the grey page. Dark mode is unchanged.
