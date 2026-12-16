# Built-in browser: the Agent bar floats over the page and can be closed

- **Date:** 2026-12-15
- **Type:** fix
- **Scope:** `plugins/browser-automation`, `ui`, `ui-gallery`
- **PR:** [#2263](https://github.com/Prism-Shadow/penguin-harness/pull/2263)

[中文版](2026-12-15-browser-takeover-bar-float.zh.md)

While an agent's turn holds a tab, the built-in browser shows a bar with what Agent is doing and 「接管」 / Take control, or 「交还给 Agent」 / Hand back to Agent after you take control. This bar used to take a row between the toolbar and the page, pushing the page down. It is now a one-line card floating at the top centre of the page, and its × hides it.

## Details

- The page starts right under the toolbar. It no longer moves when the bar appears, changes or goes away.
- The card has a fixed width: the page's width less a small margin, at most about 28rem. Its buttons stay in place when the action changes or control changes hands. A long line ends in an ellipsis, and the buttons and the × stay whole.
- The bar lies above the shield and below the Agent cursor, so its buttons work on a locked page and the cursor's label is never covered.
- The × only hides the bar; the page stays locked. These bring it back:
  - a press on the locked page;
  - taking control or handing back;
  - the agent's next turn.
- While the bar is hidden, a status icon after the address bar stands in for it: a robot, or a hand once you hold the page. Click it to bring the bar back.
- With the × on the card, the English line for when you hold the page is shortened from "Agent is waiting for you" to "Agent is waiting". Every line then still fits whole in the browser panel of a 1024 px window. The Chrome view's card uses the same line.
- The UI package's `Notice` gains a `floating` variant: a card that lies over other content on an opaque surface. The component gallery's Agent driving board shows the floating bar.
- Design: [penguin-harness-design #726](https://github.com/Prism-Shadow/penguin-harness-design/pull/726).
