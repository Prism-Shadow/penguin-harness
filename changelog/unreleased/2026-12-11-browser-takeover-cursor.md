# See the Agent's mouse, and take over from a notice over the page

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `web`, `ui`, `server`
- **PR:** [#2166](https://github.com/Prism-Shadow/penguin-harness/pull/2166)

[中文版](2026-12-11-browser-takeover-cursor.zh.md)

While an agent drives the built-in browser, its mouse pointer is now drawn on the page where you
can see it. The page no longer shows a Take control button over its content all the time. Move
the pointer over the page and a notice says the agent is operating it, with Take control.

## Details

- **The agent's cursor.** The cursor is a dark arrow shaped like the system pointer, with a light
  edge so it reads on any site. Beside it, a label says **Agent** and what the agent is doing
  (「Agent 点击页面」 / "Agent clicking"). It shows from the start of the agent's turn: it rests
  in the middle of the page, where the agent's pointer starts, until the first move. Then it
  follows each move at its own pace, and a click opens a ring from the tip. With reduced motion
  it jumps to where each move ends. It goes when you take control, and comes back when you hand
  control back.
- **The shield.** Over a page the agent holds, the pointer shows "not allowed". With the pointer
  over the page, or focus moved into it with Tab, a notice comes up at the top centre: 「Agent
  正在操作此页面」 / "An agent is operating this page", with **Take control**. It goes when the
  pointer leaves. A press on the page brings the notice in again.
- **Taking control stops what was under way.** An action in progress when you take control stops
  before its next click, key or scroll, and fails with `user_in_control`, like the agent's later
  commands. A release still goes through, so no button or key is left held down.
- **Shared UI.** The cursor (`AgentCursor`, `placeAgentCursor`) and the shield (`DrivingShield`)
  are modules of the UI package. The component library has a new **Agent driving** board.
  The cursor's colours are a new `agent-cursor` token group (`--ui-agent-cursor-ink`, `-edge`,
  `-shadow`, `-drop`), the same in every built-in theme and mode. A theme pack that does not
  declare them gets Frost's.
- **The user's own Chrome** keeps its card and extension popup controls. Its pages are in Chrome,
  where the app draws nothing. The in-flight stop applies there too.
