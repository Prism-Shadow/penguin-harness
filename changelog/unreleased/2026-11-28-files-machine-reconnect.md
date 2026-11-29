# The Files panel waits for a machine that is out of reach

- **Date:** 2026-11-28
- **Type:** feature
- **Scope:** `web`, `ui`, `ui-gallery`
- **PR:** [#1947](https://github.com/Prism-Shadow/penguin-harness/pull/1947)

[中文版](2026-11-28-files-machine-reconnect.zh.md)

When the machine a Workspace's files are on drops, the Files panel no longer shows an error. What it already showed stays, and the machine's state stands at the foot of the panel, the way it does on a remote conversation's input box.

## Details

- The listing and the open file stay where they were. A last line says they are from before the connection dropped. The band at the panel's foot uses the conversation's words and actions: the attempt and countdown with Retry now and Stop retrying, Retry and Go to Machines once retrying stops, a stopped server, an install or restart in progress. If nothing was shown yet, the state is the panel's body.
- A file chosen while the machine is away says it can't be opened until the machine is back, and a folder opened then waits. Upload, New, rename, delete, download and save are disabled with the reason. Nothing is queued.
- Text typed in the editor stays there through the drop and can be saved once the machine is back. Edit is not offered on a file shown from before the drop.
- Once the machine is back, the band says the files are being updated. The listing, the open folders and the open file are read again in place, keeping the scroll position and selection and leaving the editor's text alone.
- A machine counts as out of reach when the machines list says so, or when a request comes back with a code that means it never reached the machine. The wording of an error is never read. A refusal from a machine that answers, such as a missing path or a permission, is still shown as before. Workspaces on this server and panels on other machines are unaffected.
- The read-only file browser of an Agent's plugin parts does the same. The Workspace picker shows the machine's state where a folder on it could not be listed because ssh cannot reach it, and lists the folder again once it can.
- `@prismshadow/penguin-ui` adds `PaneStatus`, which places a status as a band at a pane's foot or as its body. The Files panel's menu rows take a `held` reason. The component gallery shows both on the retry board.
