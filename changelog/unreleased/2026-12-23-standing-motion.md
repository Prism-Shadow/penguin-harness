# A running conversation costs far less, and nothing moves while it waits for you

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `kit`, `ui`, `library/session`, `desktop`, `plugins`

[中文版](2026-12-23-standing-motion.zh.md)

The light over a running step, turning marks, pulses, dots and carets used to have the page drawn again up to 120 times a second for as long as they were on screen. They look almost the same and now draw a fraction of that. While a question waits for you, the conversation says so and nothing in it moves.

## Details

- A step that asks for your approval, also one asked by a subagent, shows an hourglass and "Waiting for you" in its group's line. Its own row and the subagent's node say that they wait as well, without a moving light or a turning mark.
- The light over a running step's text is the same idea drawn another way: it slides over the text instead of repainting it.
- The wind in the weather card drifts and fades instead of running along its lines as dashes. The bar of the start window and the placeholders of the Doodle and Geek themes look as before.
- What runs out of sight, scrolled away in a long conversation for example, stands still until it is back in view.
- The titles of running tool calls and plans carry the moving light again.
- In your own markup, `shimmer` needs its text in `ShimmerText`, and the `shimmer-color-*` classes are gone: the light takes the colour of the text.
- An endless animation that would repaint in every frame now fails the build.
