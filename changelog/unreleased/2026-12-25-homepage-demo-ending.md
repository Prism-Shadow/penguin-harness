# The home page demo reaches its end again

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `landing`, `ui-gallery`
- **PR:** [#2536](https://github.com/Prism-Shadow/penguin-harness/pull/2536)

[中文版](2026-12-25-homepage-demo-ending.zh.md)

On a desktop, the demo at the top of the home page stopped at the score curve and kept offering "Stop demo". Its last scene used the half-page drop targets that [#1815](https://github.com/Prism-Shadow/penguin-harness/pull/1815) removed.

## Details

- The last scene shows the way that exists today: the demo opens the conversation, then drags the running Self-Evolution Workbench from the sidebar onto the conversation's right dock.
- When the demo has ended, the button offers "Play demo" again and the app stays as it is, on a phone too.
- A step that the app no longer offers ends the demo where it stands: after 30 seconds, or after 90 seconds for the round itself.
