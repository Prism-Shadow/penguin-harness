# Terminal

A person's shell on the server's computer, drawn in the chat's dock. It is not where an Agent runs commands: that is the engine's command tool, which shares nothing with it except the `penguin` launcher on `PATH`.

## Where it lives

| Path | Holds |
| --- | --- |
| `library/terminal/src/manager.ts`, `session.ts` | Who owns which shell and for how long; one pty with its screen |
| `library/terminal/src/routes.ts`, `identity.ts` | `/api/terminals` and who is calling |
| `library/terminal/src/stream.ts`, `frames.ts`, `snapshot.ts` | The protocol on the WebSocket |
| `library/terminal/src/ws.ts` | The handshake, which belongs to the runtime |
| `library/terminal/src/shell.ts`, `shell-startup.ts`, `cli-notice.ts` | Which shell, `penguin` first on `PATH`, the first line |
| `library/terminal/src/pty-module.ts`, `spawn-helper.ts` | Finding a node-pty that loads here |
| `packages/server/src/terminal/manager.ts` | Binds it to the server |
| `packages/server/src/services/cli-shim.ts` | Writes `<root>/bin/penguin`, for terminals and Agents |
| `library/terminal/src/web/`, `library/session/src/web/dock/dock-terminal.ts` | The panel and the view pool; which shells a conversation has |

A shell is a process in memory. Nothing about it is stored.

## Rules

- A shell belongs to a user, never to a Project: it runs as the server's system account and reads what that account reads. No route may find another user's.
- `sessionId` on a shell is a label for the panel, not a permission. Only `PATCH` changes it.
- Accept a signed-in browser session only. The local API token gets 401, so an Agent cannot type into a person's shell; keep it that way.
- A live shell is not tied to a connection. Closing the page leaves it running; an exited one stays for a short grace so that a reload still shows its last screen.
- Register every pty in the resource registry, outside the App: a hot update must not end it. A restart does.
- The server owns the screen (a headless xterm). An attach resizes first, then sends one restore frame, then live output, and subscribes to output before it takes the snapshot, or a line is lost.
- Keep the handshake, the Origin check and the cookie check in the runtime. Everything after the upgrade is platform code, so that an update can change it.
- Keep the output throttle leading and trailing. Trailing only delays every keystroke.
- A pty has one size and one claimant. A resize from any other viewer is ignored, or an idle tab squashes the active one.
- Put the harness's `penguin` first after the user's startup files and again before each prompt: both rewrite `PATH`.
- Load node-pty from this computer's own copies before the one an update pushed, which was built elsewhere.
- Never remount xterm when the panel moves between docks: the pool owns the element, the body only adopts it.
- Open only `http` and `https` links from output.
- A machine's terminal is a relay. Pass its frames on unread; the id carries machine and user, and the owner check stays the runtime's.
- Do not merge `shell.ts` with the engine's shell choice: a person's login shell and a tool's shell answer different questions.

## Change together

- A frame or its meaning: `src/frames.ts` and `src/web/terminal-frames.ts`, `stream.ts`, `web/terminal-stream.ts`. An open page may be older than the server.
- A shortcut: `packages/web/src/lib/shortcuts/registry.ts`, `terminal-keys.ts`, both dictionaries, `chat#use-a-terminal`.
- The launcher: `cli-shim.ts`, `configuration#path-launcher`, `cli-notice.ts`.
- What an Agent may do here: `penguin-orchestration/reference/terminal.md`.

## Prove it

- Lifetime, ownership, routes: `library/terminal/test/terminal.test.ts`, `packages/server/test/terminal.test.ts`
- Protocol and throttle: `packages/server/test/terminal-stream.test.ts` (timing: run it alone)
- `PATH` and launcher: `packages/server/test/terminal-path-first.test.ts`, `terminal-cli-target.test.ts`
- Panel, links, touch: `library/terminal/src/web/test/`; in a browser `packages/web/e2e/terminal.spec.mjs`

## Read more

- `packages/docs/content/chat.en.md` (Use a terminal), `server-api.en.md` (Terminals), `rfcs/PRFC-0002-hmr.md`
