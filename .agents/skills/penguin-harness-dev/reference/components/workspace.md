# Workspace

The folder a Session works in: choosing it, the temporary one, how folders group the list, and the preview of its pages. What keeps commands inside it is `sandbox.md`; the Files panel is `file-browser.md`; the Skills a folder holds are `skill.md`.

## Where it lives

| Path | Holds |
| --- | --- |
| `library/workspace/src/` | path check, folder picker and its places, groups of the list; beside them the file service |
| `library/workspace/src/web/` | picker and select |
| `<agent>/workspaces/tmp-<8 hex>/` | temporary Workspaces |
| `packages/server/src/http/routes/preview.ts`, `library/platform/src/preview-token.ts` | pages of a Workspace on their own origin |
| `packages/desktop/src/folder-access.ts` | folder permission on macOS |

## Rules

The folder
- There is no Workspace entity. A Session carries a path, fixed when it is created; a subagent, a fork and a model switch keep it.
- A path someone names must exist. Resolve it with realpath, never create it, and put no limit on where it is: the account's file permissions decide.
- Create a temporary Workspace only when none is named. All folders directly under an Agent's `workspaces/` form one group in the list.
- Keep file routes inside the root by resolving links first and comparing the prefix after.
- An unreadable folder is an error with its own code, never an empty list: on macOS that is an unanswered permission.

Preview
- Serve pages of a Workspace only from the preview host. On the App's own origin they would run with the user's session.
- The token in the path is the only credential: bound to the Session and the host, short-lived, signed with a secret made per process.

## Change together

- Path rules: Windows and macOS behave differently, so run CI with `-f platforms=all`.
- The form of temporary paths: core `session-support.ts`, `workspace-group.ts`, web `session-grouping.ts`.

## Prove it

- `library/workspace/test/`, server `dirs.test.ts`, `dirs-access.test.ts`, `workspace-files.test.ts`, `workspace-preview.test.ts`.

## Read more

- `packages/docs/content/concepts.en.md` (Workspace), `configuration.en.md` (Workspace preview origin)
