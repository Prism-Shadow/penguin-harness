# The agent browser checks a click before pressing, reads typing back and waits for a quiet page

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `browser-automation`, `library/machine`, `docs`
- **PR:** [#2112](https://github.com/Prism-Shadow/penguin-harness/pull/2112)

[中文版](2026-12-09-browser-input.zh.md)

`penguin browser click` and `type` act the way a person does and report what really happened, actions are measured as soon as the page goes quiet instead of after a fixed second, and the new `penguin browser wait` replaces polling loops and sleeps.

## Clicks

- Before pressing, a click makes sure the element is attached, visible, enabled and no longer moving, scrolls it into view with mouse-wheel steps (`scrollIntoView` when it is more than three screens away or the wheel does not get there), and checks with a hit test that the element under the point is the target or inside it. The check runs again in the pause before the press, and an element that moved is followed once.
- When something covers the target, nothing is pressed and the call fails with `target_covered`, naming what covers it (`div.cookie-banner "We use cookies"`). `target_missing`, `target_hidden`, `target_disabled`, `target_unstable`, `target_not_editable` and `invalid_selector` (HTTP 422) say why `click`, `type` or `wait` did nothing; a missing element on a settled page fails in about half a second. A click is never sent twice.
- Selectors reach into open shadow roots and same-origin iframes.
- The pointer keeps its position per tab and moves along a curved path to a point inside the inner 60 % of the element: 8–25 steps, 150–650 ms by Fitts's law with minimum-jerk easing, then a 30–80 ms pause and a 50–110 ms press. Each gesture rides on the `builtin_browser_activity` event as `pointer: {kind, points}` for the Browser panel to draw, and a machine's gestures reach the hub's window through the hub channel's `activity` command.

## Typing

- Text of up to 64 characters that a US keyboard can type goes key by key, with trusted key events 35–110 ms apart and no synthetic `input`/`change` events; other text is still inserted at once.
- The field is read back after typing. The result carries `typed: {match, value}`; the CLI prints a `field:` line when the page changed the text, and a field that took nothing fails the call before `--submit` presses Enter. A password field's value is never reported.

## Waiting

- The fixed one-second settle after `exec`, `click` and `type` was replaced by a wait for the page to go quiet: loaded, 250 ms without a DOM change and no top-frame navigation, at most 3 seconds.
- `penguin browser wait <selector> | --text <text> | --gone <selector> [--timeout <s>]` (route `POST /api/builtin-browser/tabs/:tab/wait`) waits in the page until an element is visible, a text shows or an element is gone, across a navigation; running out of time is a failed result with exit code 1.
- The real-Chromium page-script tests launch Chromium with `--password-store=basic`, so they no longer hang on a desktop keyring that never answers.
