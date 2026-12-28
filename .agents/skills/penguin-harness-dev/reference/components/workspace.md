# Workspace

The folder a Session works in, and what confines the Session to it: choosing it, the temporary one, the sandbox and the preview of its pages. The Files panel is `file-browser.md`; what a command may do before it runs is approval (`chat.md`) and the command policy (`project.md`).

## Where it lives

| Path | Holds |
| --- | --- |
| `library/workspace/src/` | path check, folder picker and its places, groups of the list, file service, Skills found in a folder |
| `library/workspace/src/web/` | picker and select |
| `<agent>/workspaces/tmp-<8 hex>/` | temporary Workspaces |
| `packages/core/src/plugin/sandbox.ts` | the types a sandbox backend compiles against |
| `library/sandbox/src/` | routing to a backend, settings, status, presets |
| `plugins/sandbox-{bwrap,seatbelt,wsl,dsh}/` | the backends |
| `packages/core/src/environment/tools/fs-worker.ts` | file tools inside the sandbox |
| `library/session/src/sandbox-ceiling.ts` | what someone who is not an administrator may pick |
| `packages/server/src/http/routes/preview.ts`, `library/platform/src/preview-token.ts` | pages of a Workspace on their own origin |
| `packages/desktop/src/folder-access.ts` | folder permission on macOS |

## Rules

The folder
- There is no Workspace entity. A Session carries a path, fixed when it is created; a subagent, a fork and a model switch keep it.
- A path someone names must exist. Resolve it with realpath, never create it, and put no limit on where it is: the account's file permissions decide.
- Create a temporary Workspace only when none is named. All folders directly under an Agent's `workspaces/` form one group in the list.
- Keep file routes inside the root by resolving links first and comparing the prefix after.
- An unreadable folder is an error with its own code, never an empty list: on macOS that is an unanswered permission.

The sandbox
- Fail closed. When no backend covers every dimension of a policy, refuse the command; never run it unconfined and never drop a dimension silently.
- Choose a backend by what it can do, not by the order it was registered.
- One policy covers commands, hooks, `stdio` MCP servers and the file tools. A new way to start a process goes through the same confiner.
- A backend rewrites the argument list and runs nothing itself. The types in core stay types, so a backend has no runtime dependency on core.
- Store the policy with the Session when it is created. Saved settings reach new Sessions only.
- Someone who is not an administrator may tighten a Session's policy and never widen it past the server's settings. The menu and the server use one comparison.
- `workspace-write` limits writes, not reads; hiding a path is `mask-paths`. Say so in every text about it.
- Agent State is not writable under a confining policy.

Preview
- Serve pages of a Workspace only from the preview host. On the App's own origin they would run with the user's session.
- The token in the path is the only credential: bound to the Session and the host, short-lived, signed with a secret made per process.

## Change together

- A policy field or dimension: core types, `library/sandbox` routing and status, every backend, the settings card, `settings.*.md`, PRFC-0009.
- A preset: the settings table, the permission menu of the composer, both dictionaries.
- Path rules: Windows and macOS behave differently, so run CI with `-f platforms=all`.
- The form of temporary paths: core `session-support.ts`, `workspace-group.ts`, web `session-grouping.ts`.

## Prove it

- `library/workspace/test/`, server `dirs.test.ts`, `dirs-access.test.ts`, `workspace-files.test.ts`, `workspace-preview.test.ts`.
- `library/sandbox/test/`, server `sandbox*.test.ts`, `session-sandbox-api.test.ts`, core `sandbox-fs-helper.test.ts`, `library/session/test/sandbox-ceiling.test.ts`.
- A backend: its package's `test`, on its own system.

## Read more

- `rfcs/PRFC-0009-sandbox.md`, the `README.md` of each `plugins/sandbox-*`
- `packages/docs/content/settings.en.md` (Sandbox), `quickstart-cli.en.md` (Sandbox on Ubuntu), `configuration.en.md` (Workspace preview origin)
