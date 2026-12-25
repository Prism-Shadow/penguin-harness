# @prismshadow/penguin-tui

Interactive full-screen terminal UI for PenguinHarness, built on `@earendil-works/pi-tui` and `@prismshadow/penguin-cli-runtime`. This package owns the TUI source under `packages/tui/src/` and tests under `packages/tui/test/`, and exports `runTui` and `TuiRuntimeOptions` from `./src/index.ts`.

## Ownership

`runTui` wires `bootstrapInteractiveSession`, `InteractiveSession`, and `Transcript` from `@prismshadow/penguin-cli-runtime` to the terminal screen (`src/screen/`). This package owns screen layout, chrome, transcript projection, local notices, localized TUI copy, and TUI slash-command routing. It also owns approval and permission prompts, draft recall, external editor launch, and interactive pickers and overlays (models, agents, sessions, settings, tasks, login).

Server state stays authoritative. The TUI adds no parallel agent runtime or wire protocol. Leaving closes the SSE subscription and disposes the screen while running Tasks continue on the server. When a session can be reattached, `runTui` prints a `penguin tui` resume hint.

## Dependencies and packaging

`@prismshadow/penguin-cli` lazy-loads `runTui` from `@prismshadow/penguin-tui` only after TTY checks pass. Both `@prismshadow/penguin-cli` and `@prismshadow/penguin-tui` share UI-agnostic session and transcript logic through `@prismshadow/penguin-cli-runtime` package exports, with no duplicated runtime code and no cross-package relative imports.

- Depends on `@prismshadow/penguin-cli-runtime`, `@earendil-works/pi-tui`, `@prismshadow/a2ui`, `@prismshadow/mmsp` (`^0.6.1`), `@prismshadow/penguin-core`, and `@prismshadow/penguin-server`. Keeping `@prismshadow/mmsp` aligned across CLI, TUI, and `@prismshadow/penguin-cli-runtime` matches peer resolution for core and server so pnpm links runtime sources instead of injecting stale workspace copies.
- Never depends on `@prismshadow/penguin-cli`.
- Marked `"private": true` and never published to npm.
- Exports TypeScript source (`./src/index.ts`) for workspace consumers; building, typechecking, and testing still require built `@prismshadow/penguin-core` and `@prismshadow/penguin-server`.
- `@prismshadow/penguin-cli` bundles private workspace packages (`@prismshadow/penguin-cli-runtime` and `@prismshadow/penguin-tui`) into `dist/` with `tsup`, while keeping `@earendil-works/pi-tui` as a production dependency so its native keyboard helpers resolve at runtime.

## Development

`TuiRuntimeOptions` accepts overrides for the terminal, output stream, timers, external editor, and action runners, so tests can pair them with `@prismshadow/penguin-cli-runtime/testing` instead of mocking internal modules. The `build` script checks the `tsup` bundle against built `@prismshadow/penguin-core` and `@prismshadow/penguin-server`.

```bash
pnpm --filter @prismshadow/penguin-tui typecheck
pnpm --filter @prismshadow/penguin-tui test
pnpm --filter @prismshadow/penguin-tui build
```
