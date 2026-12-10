# Take control of the browser from the Agent, and hand it back

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `server`, `web`, `cli`, `skills`, `browser-extension`
- **PR:** [#2113](https://github.com/Prism-Shadow/penguin-harness/pull/2113)

[中文版](2026-12-09-browser-takeover.zh.md)

While an agent's turn uses the browser, the tabs it uses are its own, and the page no longer takes
the user's clicks, scrolling and keys by accident. The user can take control at any time and hand
it back when done; the agent waits meanwhile instead of fighting them for the page.

## Details

- **Turn lease.** An agent's first browser command in a turn holds every tab its Session uses,
  renewed by each command, until the turn ends, the Session stops or 30 seconds pass idle (not
  while the user holds control). `--tab active` stays on the agent's tab when the user switches
  tabs, and the toolbar's agent icon no longer blinks off between commands.
- **Built-in browser.** The agent's pointer is drawn over the page with a short label of what it is
  doing. A shield over the page catches the user's pointer, and the server ignores their keys
  (`Input.setIgnoreInputEvents`, lifted around each agent input), with **Take control** at the
  bottom of the page. Once the user takes control, the shield goes and the toolbar shows **Hand
  back to Agent**.
- **User's Chrome.** The extension blocks the user's input on a held tab, and keeps its debugger
  attached for the whole turn. **Take control** and **Hand back to Agent** are in the extension's
  popup and on the tab's card in the Browser panel. On a machine, the lease follows the machine's
  activity and its commands answer `user_in_control` too.
- **Setting.** **Let me use the browser while the Agent drives**, in **Plugins › Browser
  automation**, off by default: on, nothing blocks the user's input, while the pointer and the
  lease stay. It is per user, and the agent's token cannot change it.
- **API.** `GET`/`PUT /api/builtin-browser/user-input` (`{allowWhileDriving}`) and
  `POST /api/builtin-browser/tabs/:tab/control` (`{to: "user" | "agent"}`), both for the signed-in
  person only; the `builtin_browser_control` event and the status's `leases`. While the user holds
  control, the agent's browser commands answer `409` `user_in_control`. Raw
  `penguin browser cdp Input.setIgnoreInputEvents` is refused (`cdp_refused`).
- **CLI and Skill.** `penguin browser status` prints `control: agent (you)` or `control: user`. The
  browser-automation Skill tells the agent to say what it needs and wait on `user_in_control`, and
  to ask the user to take control for a CAPTCHA, a two-factor code or a payment confirmation.
- **Plugin styles.** The Web App's stylesheet now includes the Tailwind classes that only a plugin's
  web code uses; before, such classes (in the storage breakdown, for one) had no effect.
