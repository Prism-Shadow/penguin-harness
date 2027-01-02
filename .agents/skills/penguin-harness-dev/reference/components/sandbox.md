# Sandbox

Confines what a Session's processes can write, reach and see. Asking before a command runs is approval (`chat.md`); refusing commands by pattern is the command policy (`project.md`); choosing the folder is `workspace.md`.

## Where it lives

The policy and the routing are ours; each backend is a plugin, and nothing here imports one.

| Path | Holds |
| --- | --- |
| `packages/core/src/plugin/sandbox.ts` | The types a backend compiles against |
| `library/sandbox/src/service.ts` | Picks a backend for a policy, or refuses |
| `library/sandbox/src/{policy,settings-policy,settings-store}.ts` | Presets, settings, and the policy they give |
| `library/sandbox/src/{status,settings-status}.ts` | What this machine can enforce, for the card and the menu |
| `plugins/sandbox-{bwrap,seatbelt,wsl,dsh}/` | Linux, macOS, Windows, and the portable one (files only) |
| `packages/core/src/environment/tools/fs-worker.ts` | The file tools, run inside the sandbox |
| `library/session/src/sandbox-ceiling.ts` | What someone who is not an administrator may pick |
| `library/session/src/web/chat/permission-select.tsx` | The menu beside the message box |
| `library/setting/src/web/sandbox-backend-prompt.tsx` | Offers the backend a machine lacks |

## Rules

Routing
- Fail closed. When no backend covers every dimension of a policy, refuse the command; never run it unconfined and never drop a dimension silently.
- Choose a backend by what it can do. Registration order decides only between two that do as much.
- Full access with the network cut, or with masked paths, is still a policy and needs a backend.
- A backend that declines this system and one that failed are different answers. Saving the settings loads a failed one again.
- A backend rewrites the argument list and runs nothing itself. The types in core stay types, so a backend has no runtime dependency on core.

What it covers
- One policy covers commands, hook scripts, `stdio` MCP servers and the file tools. A new way to start a process goes through the same confiner. `http` and `sse` MCP servers are not covered.
- The root is the Session's Workspace, never the folder a single command runs in.
- `workspace-write` limits writes, not reads: the Workspace, the scratchpad, the Agent's workbench data and, by default, the temporary directory. Hiding a path is `maskPaths`. Say so in every text about it.
- Agent State is read-only under a confining policy, memory and Skills included. Do not add a write path around it.

Who decides
- It is off until an administrator turns it on.
- Store the policy with the Session when it is created. Saved settings reach new Sessions only.
- Anyone but an administrator may tighten a Session's policy and never widen it past the server's settings. Refuse on the server; the menu only shows it.
- Settings survive a hot update: `SandboxModule.park` carries them, or a push would lift every confinement.

## Change together

- A field or dimension of the policy: core's types, `library/sandbox` routing and status, every backend, the card, `settings.*.md`, PRFC-0009.
- A preset: the settings table, the composer's menu, both dictionaries.
- A backend: its `README.md`, the table at the top of `library/sandbox/src/module.ts`, and CI with `-f platforms=all`.
- What an Agent is told when a write fails: `penguin-orchestration/reference/workspace.md`.

## Prove it

- Routing and refusal: `library/sandbox/test/`, server `sandbox*.test.ts`.
- Policy of a Session and its ceiling: server `session-sandbox-api.test.ts`, `library/session/test/sandbox-ceiling.test.ts`, `session-sandbox-masks.test.ts`.
- File tools: core `sandbox-fs-helper.test.ts`. A backend: its package's `test`, on its own system.

## Read more

- `rfcs/PRFC-0009-sandbox.md`, the `README.md` of each `plugins/sandbox-*`
- `packages/docs/content/settings.en.md` (Sandbox), `quickstart-cli.en.md` (Sandbox on Ubuntu)
