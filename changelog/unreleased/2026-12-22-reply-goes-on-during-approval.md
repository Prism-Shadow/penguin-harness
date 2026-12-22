# The model's reply goes on while a tool call waits for approval

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `core`, `amsp`, `web`, `cli`, `library/session`, `library/agent`, `library/trace`, `ui`, `docs`
- **PR:** [#2368](https://github.com/Prism-Shadow/penguin-harness/pull/2368)

[中文版](2026-12-22-reply-goes-on-during-approval.zh.md)

A tool call that waits for a person, or for a pre-tool-use hook, no longer holds up the reply it is part of. The text and the calls the model writes after it appear at once, and the request ends when the model is done. The reply used to stop at the call until the answer came: with an answer after 2 seconds, the text behind the call arrived 2 seconds late.

## Details

- Calls are still decided one at a time in call order, each call is on disk before its decision and its decision before its tool starts, and the next request still waits for the result of every call. An approved call starts at once, also while the reply goes on.
- `approval_decision` may now follow the `request_end` of its request. The [message flow page](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/docs/content/message-flow.en.md) lists what is guaranteed.
- When a request fails or is stopped while calls still wait, those calls are dropped with it: they are not decided, not run and not told to the retried request, which makes its own calls. A call approved before the failure runs to its end, and its result reaches the retry.
- In the Web App a conversation that follows the newest text stops at a waiting question and keeps it in view while the reply goes on below; the jump button leads to the newest text. Once the question is answered the conversation is back at the bottom.
- A question about a dropped call is withdrawn. The Web App takes its card down, `penguin chat`, `run` and `input` close the prompt and ask the retry's question, and an SDK host learns it from the new `signal` in the approval callback's second argument.
- An SDK client written with `@prismshadow/amsp` gets the same `signal` in the third argument of `onApproval`, and asks the retry's question even when the withdrawn one is never answered.
- A pre-tool-use hook whose answer cannot be read now fails its call with an error the model reads. It used to end the whole run.
- Output speed and API time take off an approval wait only where it held the reply back, in the Web App, the Trace analysis and the Session totals. See [Backward compatibility](2026-12-22-backward-compatibility.md).
