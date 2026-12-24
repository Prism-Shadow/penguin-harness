# An app that asks an Agent

## Background jobs: launch, poll, persist

`await host.run(...)` resolves when a turn **starts**. `await host.sessionResult(id)` is also a **snapshot**, never a wait. Its `status` is `running`, `completed` or `failed`; `text` is the final assistant answer only on success, and `error` explains failure. `sessionStatus() === "idle"` alone does not prove success.

Use this pattern for uploads, research and support tickets:

- On POST, validate input, create a Session and persist a job containing its `sessionId` and `status: "running"` with `host.setState`. Start the turn and return the job immediately. Catch launch failures and persist `failed`.
- On GET, for each running job call `host.sessionResult(sessionId)`. Leave `running` jobs alone. Persist `completed` plus the returned text, or `failed` plus the error. Never mark a running snapshot failed because its text is empty.
- Let the page poll GET every few seconds while visible; to show the answer as it is written, follow the Session too ([follow-the-agent.md](follow-the-agent.md)). Reopening the tab or reloading code resumes from persisted session ids. Do not keep the only job state in a detached promise or a timer that disappears on reload.
- For text reports, ask the Agent to put the complete report in its **final answer**; store that returned text and serve it with a download content type and `Content-Disposition: attachment`. Link directly to the same-origin report route with an `<a download>`; avoid fetching a Blob and clicking an object URL, which did not download in the embedded browser. Verify the saved file, not a toast saying it started. No Trace parsing or cross-workspace report-file probe is needed.
- `host.getState()` is synchronous, `unknown`, initially `null`. Serialize only the shared state update. Read the latest state, clone it, apply the change and await `host.setState`. Keep Session creation, dispatch and result polling outside this lock so a slow Session cannot block another.
- Store large upload bytes and persistent artifacts in the workbench's `dataDir` with `node:fs` (see [data.md](data.md)), outside the watched source folder. Keep metadata in host state. Source changes trigger reloads; runtime files in `workbenches/<id>/` trigger needless rebuilds and enter version history. `import.meta.url` points into `.build/<revision>/`, not the source root.


## Design the interaction before writing the UI

Choose one task people repeat. When improving an existing workbench, try that task with a real
item and note the exact step where you get stuck or lose work. See how an established app for
that task handles the step, using its official guide if needed. Adapt the interaction to the
workbench's content and Penguin's controls.

When a Skill does the work, study how a comparable AI service handles a follow-up, such as
revising a passage in Claude Artifacts or narrowing a search in ChatGPT deep research.
Follow [the assistant workflow](editors-and-chat.md#workbenches-that-use-a-skill)
for every AI assistant workbench, including new chats in an existing app.

- **Start with the request.** Put a ready-to-type composer and a few task examples on
  the home screen. Choosing an example fills an editable draft and any sample inputs.
  Wait for **Send** before calling the Agent. Keep the composer beside the result for revisions.
- **Keep conversations on the left.** Put **New chat** above a persistent desktop list.
  Mark the current chat and label running turns, unread replies and errors. While a turn
  runs, let people start another chat or switch and send a request there. On narrow
  screens the list can open in a left drawer.
- **Stream the reply.** Show the assistant's answer as it arrives. Keep progress to one
  short line that updates in place. Collapse step details and keep private reasoning
  out of the conversation.

For document editors and chat, the [same guide](editors-and-chat.md) covers saving,
model selection and turn progress.

**Queues and history**

- For triage queues, show a compact, centered list of titles, statuses and
  update times. Open one item's conversation in a dialog or detail panel. Keep follow-up messages
  within that item's Session. Add search or pagination when a growing list needs it; long replies
  scroll inside the detail view instead of stretching the main page.
- Derive each title from `host.sessionTitle(sessionId)` once available, with a short question
  preview while waiting. If a queue uses a new-question dialog, ask for the question only.
  Keep drafts when people dismiss and reopen the dialog. Persist the list and its Session IDs
  with `host.setState`.
- Dialogs need an obvious close button, Escape, and dismissal by clicking the surrounding blank
  backdrop. Only dismiss when the pointer starts and ends outside the dialog; dragging selected
  text out of it must not close it. Trap focus while open and restore focus to the opener on close.
  Native `<dialog>.showModal()` provides the keyboard and focus foundation, but implement and test
  backdrop dismissal yourself.
- To print, call `window.print()` in the page itself and write the paper's layout under
  `@media print`: the app prints a light copy of the page as it stands. A window the page opens
  can't print.

**Progress and recovery**

- Show progress immediately and prevent duplicate submissions. For Agent tasks, show live
  activity and the answer as it arrives ([follow-the-agent.md](follow-the-agent.md)). Offer Stop. For long
  tasks, show elapsed time. Label any time estimate as approximate and keep showing progress
  if it runs out. Keep the request on failure and offer Retry.
- Keep the code small, page and handler apart. Use real empty, loading and error states;
  never leave blank alert boxes or display internal errors as a successful answer.

For an assistant, [try a real request and revision](editors-and-chat.md#try-it-in-the-app).
For a list, open two independent items and follow up in one. If it uses a dialog, dismiss it
with the backdrop and Escape in separate trials. Reopen each item and reload. Check that
answers stay separate, drafts survive dismissal and a long reply leaves the list usable.
