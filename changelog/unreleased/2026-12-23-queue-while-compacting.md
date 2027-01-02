# Send messages while the context is being compacted

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `web`, `library/session`, `library/platform`
- **PR:** [#2434](https://github.com/Prism-Shadow/penguin-harness/pull/2434)

[中文版](2026-12-23-queue-while-compacting.zh.md)

The composer in the Web App and the desktop app no longer waits for `/compact` or a model switch to finish. A message sent meanwhile is queued, and it is sent by itself when the compaction ends.

## Details

- With an empty message box the button is still **Stop**. With a message in it, the button reads **Queue as the next message** and queues it, whichever mid-run send mode is set. Text, images, files, recordings, Skills and quotations all queue.
- Queued messages show above the box, as they do behind a running Task, and can be recalled in the same way. They are sent in order after the compaction, also when it failed or was stopped.
- The `/` menu opens while the context is being compacted, with what it offers while a Task runs.
- A message sent from a page that does not know yet that a Task or a compaction has started is queued instead of being refused with an error.
- Text typed while the previous message is still on its way to the server stays in the box. It used to be cleared together with that message.
- Fixed two cases on the server for a message that arrives just as a run or a compaction ends while others are queued: it could be sent ahead of them, and after a change to the Agent's or the Project's model settings it could make them disappear.
