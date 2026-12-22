# See the Agent's mouse move, with a takeover bar above the page

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `web`, `ui`, `server`
- **PR:** [#2166](https://github.com/Prism-Shadow/penguin-harness/pull/2166)

[中文版](2026-12-11-browser-takeover-cursor.zh.md)

While an agent drives the built-in browser, its mouse pointer is now drawn on the page, moving
along the path the agent's mouse takes. A bar above the page says what the agent is doing, with
Take control, the whole time the agent holds the tab. The Take control button over the page's
content and the agent icon beside the address bar are gone.

## Details

- **The agent's cursor.** The cursor is a dark arrow shaped like the system pointer, with a light
  edge so it reads on any site. Beside it, a label says **Agent** and what the agent is doing
  (「Agent 点击页面」 / "Agent clicking"). It shows from the start of the agent's turn: it rests
  in the middle of the page, where the agent's pointer starts, until the first move. Then it
  follows each move at its own pace, and a click opens a ring from the tip. With reduced motion
  it jumps to where each move ends. It goes when you take control, and comes back when you hand
  control back.
- **The cursor moves for every pointer action.** Before typing into a field, the agent's pointer
  now moves onto it, so the cursor glides there instead of staying put. A field the pointer can't
  reach is still typed into. Mouse input the agent sends itself over raw CDP
  (`penguin browser cdp Input.dispatchMouseEvent`) is drawn too: the cursor glides to each new
  point, and a press shows its ring once the cursor arrives.
- **The driving bar.** A bar sits between the toolbar and the page, from the agent's first command
  until its turn lets go of the tab. It is in the panel's layout, so it never covers the page. It
  is always one line of the same height, so the page moves once when the bar comes and not again
  when you take control or hand back, at any window size, with or without a button.
  - While the agent holds the tab, the bar says what the agent is doing ("Agent is clicking"), or
    "Agent is using this tab" between commands, with **Take control**. With **Let me use the
    browser while the Agent drives** on, there is nothing to take, so it has no button.
  - Once you take control, it says "Agent is waiting for you", with **Hand back to Agent**.
  - The bar calls the agent **Agent** in every state, in English and Chinese alike.

  The agent icon beside the address bar is gone, since the bar says the same.
- **The shield.** Over a page the agent holds, the pointer shows "not allowed", and a press on the
  page brings the bar in again.
- **Taking control stops what was under way.** An action in progress when you take control stops
  before its next click, key or scroll, and fails with `user_in_control`, like the agent's later
  commands. A release still goes through, so no button or key is left held down.
- **Shared UI.** The cursor (`AgentCursor`, `placeAgentCursor`) and the shield (`DrivingShield`)
  are modules of the UI package; the bar is the UI package's notice strip, with a new
  `singleLine` option that keeps a notice to one row of one height. The component library
  has a new **Agent driving** board. The cursor's colours are a new `agent-cursor` token group
  (`--ui-agent-cursor-ink`, `-edge`, `-shadow`, `-drop`), the same in every built-in theme and
  mode. A theme pack that does not declare them gets Frost's.
- **The user's own Chrome** keeps its toolbar icon, its card and its extension popup controls.
  Its pages are in Chrome, where the app draws nothing. The in-flight stop applies there too.
