# @prismshadow/penguin-cli-runtime

UI-agnostic session, command, and transcript runtime shared by `@prismshadow/penguin-cli` and `@prismshadow/penguin-tui`. Both hosts import shared modules through this package's exports, avoiding code duplication and cross-package relative imports.

## Ownership and exports

This package owns interactive session orchestration, server task streaming, shared command helpers, transcript projection, and the shared fake server used in tests. Each concern is exposed as a subpath export in `package.json`:

| Area | Exports |
| --- | --- |
| Interactive session | `./interactive/bootstrap`, `./interactive/session`, `./interactive/approval`, `./interactive/slash-commands`, `./interactive/types` |
| Server session and tasks | `./server-session`, `./server-task`, `./session-view`, `./task-outcome`, `./model-readiness`, `./approval-liveness` |
| Shared commands | `./browser-command`, `./composer-mode-command`, `./goal-command`, `./switch-model-command`, `./thinking-command` |
| Transcript and rendering | `./transcript`, `./transcript/*` (`port`, `shared`, `speed`, `tool-output`, `turn-timing`, `types`, `usage`), `./a2ui-stream`, `./output-collapse`, `./render`, `./tool-render` |
| Test fakes | `./testing` (`./test/fake-server.ts`) |

Server state stays authoritative. This runtime talks to `@prismshadow/penguin-server` over the existing server API and introduces no parallel agent runtime or wire protocol.

## Dependencies and packaging

Both `@prismshadow/penguin-cli` and `@prismshadow/penguin-tui` depend on `@prismshadow/penguin-cli-runtime`. `@prismshadow/penguin-cli` runs CLI and REPL flows directly against it and lazy-loads `runTui` from `@prismshadow/penguin-tui` only after TTY checks pass.

- Depends on `@prismshadow/a2ui`, `@prismshadow/mmsp` (`^0.6.1`), `@prismshadow/penguin-core`, and `@prismshadow/penguin-server`. Declaring `@prismshadow/mmsp` matches CLI and TUI peer resolution for core and server, so pnpm links runtime sources instead of injecting stale workspace copies.
- Never depends on `@prismshadow/penguin-cli`, `@prismshadow/penguin-tui`, or `@earendil-works/pi-tui`.
- Marked `"private": true` and never published to npm.
- Exports TypeScript source (`./src/*.ts` and `./test/fake-server.ts`) for workspace consumers instead of shipping its own `dist/` build; typechecking and tests still require built `@prismshadow/penguin-core` and `@prismshadow/penguin-server`.
- `@prismshadow/penguin-cli` bundles private workspace packages (`@prismshadow/penguin-cli-runtime` and `@prismshadow/penguin-tui`) into `dist/` with `tsup`, while keeping `@earendil-works/pi-tui` as a production dependency so its native keyboard helpers resolve at runtime.

## Development

This package has no build script of its own; workspace consumers import its TypeScript sources directly once `@prismshadow/penguin-core` and `@prismshadow/penguin-server` are built. Use `./testing` as the shared fake server in CLI and TUI tests.

```bash
pnpm --filter @prismshadow/penguin-cli-runtime typecheck
pnpm --filter @prismshadow/penguin-cli-runtime test
```
