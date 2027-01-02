# File Browser

The Files panel and the file API behind it: list, read, write, move, delete and search one Workspace, and pick a folder. An Agent's own file access is the tools' job, and what a Session may write is the sandbox's; neither passes through here.

## Where it lives

| Path | Holds |
| --- | --- |
| `library/workspace/src/workspace-files-service.ts` | Every operation, and the confinement to the Workspace |
| `library/workspace/src/workspace-files-routes.ts` | The handlers, registered for both ways to name a Workspace |
| `library/workspace/src/workspace-file-policy.ts`, `byte-range.ts` | Media types, the upload cap, ranges |
| `library/workspace/src/dirs-routes.ts`, `dir-places.ts`, `workspace-guard.ts` | The folder picker: browsing, drives and standard folders, validation |
| `packages/server/src/services/reveal-path.ts` | Shows a file in the system's file manager |
| `library/workspace/src/web/` | The panel's container (`workspace-browser.tsx`) and the picker |
| `packages/ui/src/components/files/`, `content/workspace-file-editor/` | What it looks like |
| `packages/web/src/lib/reply-link.ts`, `library/workspace/src/web/file-path.ts` | Which links and paths in a reply open the panel |

No CLI and no data of its own: the state is the files.

## Rules

- Register a file operation once, in `registerWorkspaceFileRoutes`. A Session (`/api/sessions/:id/files`) and a folder (`/api/projects/:p/workspace-files?workspace=`) must never differ in confinement or headers.
- Check every path twice, on the text and on its real path, then do the I/O on the real path. Either check alone lets a symlink or `..` out.
- Open for writing without following a final symlink.
- Leave an entry out of a listing when its target lies outside the Workspace.
- Take the version marker before reading the content, so a change in between makes the marker stale rather than wrong.
- A write or delete with a stale `ifVersion` answers 409 `file_changed` and touches nothing. Move and create never overwrite: 409 `target_exists`.
- Treat every file as hostile: `nosniff` and `no-store` always, HTML as `text/plain` unless it is previewed, a preview under a CSP sandbox without `allow-same-origin`, SVG under `sandbox`.
- Stream downloads, video and audio by range from an open handle. Only an inline preview reads a file whole, and that read has a cap.
- Bound the search by hits and by entries walked, and say `truncated`.
- Never lose unsaved text: not on a file switch, a finished turn, a change on disk, a lost machine or another Session.
- A folder that may not be read is an error with its own code, never an empty list; on macOS an unanswered privacy prompt looks the same.
- Never touch a drive from this process in `dir-places.ts`: a dead network drive blocks a thread pool thread. Discovery runs in a child process with a deadline.
- Offer reveal only to the desktop app's own window (403 `desktop_shell_only`): the server cannot tell another browser from a remote one.
- When a Workspace is on a machine that is out of reach, keep the panel mounted under the machine's cover and read again when it returns. Do not turn it into an error.
- The directory form takes Project access only, because the same access can open a Session in that folder.
- The panel calls the domain through `scope`; a new scope starts it over.

## Change together

- An operation or a field: `contract.ts`, the service, `packages/web/src/api/workspace-files.ts`, `server-api` in both languages.
- A file type: `workspace-file-policy.ts`, the preview's choice in `library/workspace/src/web/workspace-tree.ts`, `files#preview-a-file`.
- What a reply may link: `reply-link.ts` or `file-path.ts`, the default prompt in `packages/core/src/state/default-config.ts`, and `penguin-orchestration/reference/file-browser.md`.
- The look: the component in `packages/ui`, with its gallery board.

## Prove it

- Confinement, versions, headers: `packages/server/test/workspace-files.test.ts`
- Create and move, downloads, preview, reveal: `workspace-files-create-move`, `workspace-file-downloads`, `workspace-preview`, `reveal-path` in the same folder
- Picker: `library/workspace/test/`
- Panel and editor: `library/workspace/src/web/test/`, `packages/web/test/workspace-tree*.test.ts`

## Read more

- `packages/docs/content/files.en.md`, `server-api.en.md` (Workspace files, Workspace file responses)
