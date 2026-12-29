# Sending takes you to your message

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2339](https://github.com/Prism-Shadow/penguin-harness/pull/2339)

[中文版](2026-12-22-send-goes-to-your-message.zh.md)

Sending a message while scrolled up in a conversation left the page where it was, with neither the message nor the answer in view. The page now goes down to the message in one movement and follows the answer.

## Details

- Scroll up at any time, on the way down or while the answer arrives, and the page stays where you put it.
- Steering and queued messages do the same, and so does a message to a subagent.
- A message that could not be sent, one sent from another window and one a schedule sends leave the page alone.
