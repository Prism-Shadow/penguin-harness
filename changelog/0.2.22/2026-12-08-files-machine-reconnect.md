# Folders on a machine that is out of reach wait for it

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `web`, `ui-gallery`
- **PR:** [#1947](https://github.com/Prism-Shadow/penguin-harness/pull/1947)

[中文版](2026-12-08-files-machine-reconnect.zh.md)

When the machine a folder is on is out of reach, the Files panel, the file browser of an Agent's plugin parts and the Workspace picker no longer show an error. They show the machine's cover, the one a remote conversation's dock wears, and read the folder again once the machine is back.

## Details

- A read that never reached the machine shows no error of its own: no red listing error, no file that "can't be previewed", no search error. A machine counts as out of reach when the machines list says so, or when a request comes back with a code that means it never reached the machine. The wording of an error is never read. A refusal from a machine that answers, such as a missing path or a permission, is still shown as before, and Workspaces on this server are unaffected.
- In a remote conversation's dock, the dock's cover already stands over the Files panel, so the panel adds none of its own. Once that cover lifts, the panel reads the listing, the open folders, the open file and the search again in place, so a listing that failed while the machine was away no longer stays red. Text typed in the editor stays and can be saved once the machine is back.
- Where no dock cover stands, the panel lays the same cover over itself: the new chat's Files panel on a folder of a remote machine, and a request that never reached a machine the machines list still reads as connected. In the second case the cover offers one Retry.
- The file browser of a Skill's, hook package's or workbench's files lays the cover over itself with the note "They'll show up as soon as it's back.", and opens the part's lead file once the machine is back.
- The Workspace picker shows the cover where a folder could not be listed because ssh cannot reach the machine (reconnecting, stopped reconnecting, or its stored password refused), instead of saying the folder does not exist, and lists the folder again once ssh reaches the machine.
- A file preview that fails now carries the server's error code rather than the bare status, so a machine that is out of reach no longer reads as an unsupported file.
- In the component gallery, the demo machine answers its folders' file routes itself, and its ssh listing fails while it is down.
