# A message the model has not answered yet says that it waits

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-22-waiting-for-the-answer.zh.md)

As soon as a message is sent, a line stands where the answer will be: "Waiting for the answer", and after five seconds how long it has been. While a model said nothing, sometimes for half a minute, the only sign was a small "Running" beside the title.

## Details

- The first of the answer takes the line's place in the same update, so the text above doesn't move. It doesn't move either when the request fails instead, or when the answer is complete.
- After Retry the line stands under the failed request, which says "It was sent again" instead of what to do about it.
- A conversation opened in the middle of a long wait shows the whole wait.
- The line isn't shown where something else says so: a tool that runs, a connection being made, a retry.
