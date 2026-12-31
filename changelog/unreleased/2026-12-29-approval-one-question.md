# An approval answers only the question it was given for

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`, `session`, `server`, `web`, `amsp`, `plugins/task-manager`, `plugins/use-bento-slides`

[中文版](2026-12-29-approval-one-question.zh.md)

Each approval request now has an id of its own, and an answer names it. A second press, or an answer from another window, never answers the next question.

## Details

- The answer to an approval takes the request's `id`, in the server API and in the Agent API. Without it, an answer is taken while only one request was ever made under its `tool_call_id`, and refused with `409` `approval_ambiguous` after that. The Web App, the Task Manager, the slides workbench, the terminal and `@prismshadow/amsp` send it.
- An older terminal, and a page of an older Web App that is still open, don't show this refusal: the request stays open until it is answered from a current one.
- A subagent's request stays open when the subagent moves to the background, or when its parent stops waiting for it. It is put to you once, and a changed approval mode does not answer it.
- When a run is stopped, the requests it leaves behind close on every page. The new event `approval_closed` names them, and a late answer returns `404`. A subagent in the background keeps its own.
- After a change of the model settings, a request from a subagent that still works can be answered, and an open request no longer holds the change back.
