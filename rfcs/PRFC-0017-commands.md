# PRFC-0017 Symmetric Commands

[中文版](PRFC-0017-commands.zh.md)

- Feature Name: `commands`
- Start Date: 2027-01-02
- Category: Harness / Runtime
- Related: [PRFC-0001](./PRFC-0001-module.md), [PRFC-0003](./PRFC-0003-plugin.md), [PRFC-0024](./PRFC-0024-cli-modules.md)

## Summary
[summary]: #summary

This RFC defines a single, runtime-symmetric command primitive shared across the browser runtime, the server runtime, and host processes. Domain modules and plugins contribute commands through the same static-data plus bound-code slot pattern defined in [PRFC-0001](./PRFC-0001-module.md#guide-level-explanation), and every runtime exposes a uniform command registry supporting structured input, structured outcomes, contextual availability, and cross-runtime federation. Human surfaces (command palette, keybindings, menus), cross-domain callers, and both server-side and future browser-side harnesses invoke the same command contract without coupling domain libraries to one another or binding imperative actions to UI layout trees.

## Motivation
[motivation]: #motivation

Across the harness, imperative actions currently split into incompatible ad-hoc channels:

1. **Closed zero-argument UI shortcuts**: Browser commands live in a static table owned by the web environment and accept no input payload or structured return value. Domain libraries cannot contribute new commands through the module tree, so cross-domain actions fall back to bespoke event channels or cross-library re-export hubs.
2. **One-way host relays**: Host actions exposed by a desktop shell travel over a separate HTTP relay as zero-argument fire-and-forget strings, disconnected from browser-side command dispatch and from server-owned actions.
3. **Cross-library web dependency cycles**: When one domain needs another domain's action (for example, opening a drafted conversation in the session domain from an agent, model, plugin, or workbench screen), direct imports or re-export hubs introduce dependency cycles between domain libraries and leak UI-hook details across package boundaries.
4. **Preparation for a browser-side harness**: The web environment and server environment share one modular architecture, and the browser runtime will also host agent harnesses. An agent or browser-side harness cannot click a local component's dialog state or mount JSX into a layout slot; it requires introspectable, headless commands with structured input, deterministic outcomes, and clear error codes.

Unifying command contribution, discovery, and execution across runtimes solves all four tensions with one mechanism.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### One primitive across every runtime

A command is a named imperative action with a stable namespaced identifier (such as `session.openAiChat`, `dock.toggleRight`, or `host.checkUpdates`). Every runtime — browser, server, and desktop host — runs the same conceptual registry with three sources of commands:

1. **Static module contributions**: A domain module or plugin contributes commands through the kernel's data-and-code split ([PRFC-0001](./PRFC-0001-module.md#guide-level-explanation)), matching how CLI commands contribute under [PRFC-0024](./PRFC-0024-cli-modules.md#guide-level-explanation). The manifest carries the static descriptor (identifier, localized label, surface visibility, and optional execution hints); the class binds the handler function.
2. **Scoped live registrations**: A mounted view or active session may register a command handler (or override an existing command while in scope) with a `when` availability predicate. When that scope unmounts, its registration disappears automatically.
3. **Federated remote offers**: A runtime may mirror command descriptors announced by a connected peer runtime (for example, the server mirroring desktop host offers, and the browser mirroring server offers).

### Headless actions vs. declarative UI composition

Commands and embeddable UI components solve orthogonal problems and never mix:

- **Commands are headless imperative actions.** A command mutates state, navigates, opens a global overlay, or runs a server/host operation, and returns a structured outcome. A command never takes a layout mode such as inline vs. modal and never mounts JSX into a caller's DOM tree.
- **Embeddable widgets stay declarative components.** Panels, pickers, and controlled forms live in shared UI component libraries and compose through normal component trees when a caller needs inline layout, local form state, or custom submission behavior.
- **Interactive openers layer over headless commands.** When a workflow needs both human form guidance and programmatic/harness execution, the underlying domain action is a parameterized headless command (callable directly by code and harnesses), while an optional human-facing opener command displays a global dialog whose submission invokes that headless command.

### Projection onto human surfaces and harnesses

Every consumer reads the same registry as a projection tailored to its capabilities:

- **Command palette and menus** list commands marked user-facing whose `when` predicate holds and whose input can be supplied without programmatic arguments (or collected interactively).
- **Keybindings** bind chords to command identifiers in the same registry, respecting active focus and overlay blockers.
- **Domain modules** invoke another domain's action by command identifier and typed input without importing the owning library's implementation.
- **Server-side and browser-side harnesses** introspect available descriptors, check availability, invoke commands with structured inputs, and inspect structured success or error outcomes.

### Symmetric cross-runtime dispatch

A caller executes a command through a single entry point: `execute(id, input)`. The local registry resolves the target transparently:

- If a local handler is registered and available, it runs in-process.
- If the command belongs to a federated peer runtime, the registry forwards a uniform envelope carrying the command identifier and JSON input over the peer transport and awaits the structured outcome.
- Intermediaries never maintain a hardcoded allowlist of peer command identifiers; they validate only whether the peer currently offers the requested identifier, allowing host, server, and browser builds to evolve on independent schedules.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Command descriptor

Each command entry in a registry carries immutable or announced metadata:

- **Identifier**: A non-empty dotted or hyphenated string unique within its owning namespace (for example, `domain.action`). Duplicate static identifiers within one runtime fail boot or drop the conflicting contribution with a diagnostic, following [PRFC-0001](./PRFC-0001-module.md#reference-level-explanation) and [PRFC-0024](./PRFC-0024-cli-modules.md#reference-level-explanation).
- **Presentation**: Optional localized title, search keywords, and post-dispatch notice text for user-facing commands. Internal programmatic commands may omit presentation and mark themselves non-palette (`hidden` or `surface: "internal"`).
- **Availability (`when`)**: A synchronous predicate indicating whether the handler can run in the current runtime context. When multiple scoped handlers register for the same identifier, dispatch checks them in last-registered-first-served order, skipping handlers whose `when` returns false or that explicitly decline.
- **Origin and execution semantics**: Metadata indicating where the handler executes (`local` vs. federated peer) and whether execution completes with a direct result or returns an accepted asynchronous handle.

### Execution envelope and outcomes

Every execution resolves to a structured outcome rather than an opaque void or untyped exception:

- **Handled**: The command ran and produced an optional JSON-serializable output payload (or an explicit accepted status for fire-and-forget host relays).
- **Unavailable**: No handler exists for the identifier, every registered handler's `when` predicate returned false, or the target peer runtime is disconnected.
- **Unauthorized**: The handler's runtime rejected the caller's identity or role.
- **Invalid input**: The input failed validation against the handler's expected contract.
- **Failed**: The handler executed and reported a structured operational error.

Handlers may be synchronous or asynchronous; the registry's `execute` contract normalizes both to a uniform `Promise` outcome while also allowing synchronous availability queries (`canExecute`) for immediate UI rendering and keyboard shortcut dispatch.

### Federation and transport symmetry

Peer runtimes exchange two message shapes over their transport (HTTP, WebSocket, or IPC):

1. **Offer snapshot**: The peer's current list of discoverable command descriptors, already filtered for the caller's authorization scope.
2. **Invocation request / response**: Command identifier plus optional JSON input, answered by the structured outcome envelope.

Because browser, server, and desktop host share this envelope, federation is symmetric: a browser runtime can execute server and host commands, a server runtime can execute desktop host commands, and a server-side harness can invoke browser-side commands over a connected session channel when permitted.

### Authorization and trust boundary

Client-side `when` predicates and filtered offer lists are convenience signals for discovery and UI rendering, never security controls. The runtime node that owns a handler enforces authorization on every invocation:

- Server-owned and host-relayed commands enforce authenticated principal and role checks (for example, admin-only checks for host machine operations) on both offer listing and execution.
- Browser-owned commands execute within the signed-in browser session's authority and reject remote harness invocations unless explicitly permitted by the session boundary.

### Boundary with resource APIs

Commands complement, rather than replace, resource APIs:

- Resource reads and standard entity mutations (listing, fetching, patching domain records) remain standard HTTP/query APIs to preserve caching, invalidation, and REST semantics.
- Commands model imperative actions: user-triggered palette and shortcut actions, host/runtime operations, cross-domain handoffs that break library cycles, and harness-callable capabilities.

## Invariants
[invariants]: #invariants

### Commands are headless actions, never layout mounts

> Under any UI framework or surface redesign, a command still represents an imperative action with structured input and outcome rather than an inline view mount into a caller's layout tree.

Commands decouple callers from execution through an identifier and data payload. Because human surfaces, cross-domain callers, and browser-side or server-side harnesses invoke the same primitive without sharing a React component tree, allowing a command to specify inline DOM embedding would leak host layout assumptions into the command contract and break headless execution.

### Single invocation contract across runtimes and callers

> Whether a command is executed by a human surface, another domain module, or a browser-side or server-side harness, and whether its handler resides locally or on a federated peer runtime, invocation still uses the same identifier, structured input, and structured result contract.

Unifying static module contributions, scoped view registrations, and federated remote offers behind one `execute(id, input)` contract keeps callers location-transparent. Moving a command's implementation between server and browser runtimes requires no changes to callers or harness orchestration.

### Handler runtime owns authorization

> Under any federation topology or client-side discovery filter, authorization and capability validation still execute at the runtime node that owns the command handler.

Availability predicates and filtered offer lists improve usability and prevent dead menu items, but a remote peer can always craft a raw invocation request. Enforcing principal and role checks at the owning handler node guarantees that federation never weakens host or server security boundaries.

### Discovery never freezes peer capabilities

> When a federated peer runtime announces a command offer unknown to an intermediary or client build, the intermediary still forwards valid offered invocations without requiring a hardcoded command allowlist.

Desktop hosts, servers, and hot-updated web bundles ship on independent schedules. Checking only whether the peer currently offers the requested identifier lets new commands appear and execute immediately across mismatched versions without coordinating lockstep releases.

## Drawbacks
[drawbacks]: #drawbacks

- **Indirection for local cross-domain calls**: Replacing a direct function import with `execute("session.openAiChat", input)` trades static jump-to-definition ergonomics for zero compile-time coupling between domain libraries. Shared typed command keys or lightweight contract packages mitigate typo risk without reintroducing implementation dependencies.
- **Extra envelope ceremony for simple shortcuts**: Existing zero-argument keybinding handlers require a thin adapter or default result normalization so they participate in the structured outcome contract without losing synchronous `keydown` `preventDefault` behavior.
- **Risk of command-bus overuse**: Without discipline, contributors might push ordinary CRUD queries or local component callbacks into the global command registry, turning it into an untyped service locator. The resource-API boundary and headless-action invariant exist specifically to counter this.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### Chosen design: one symmetric command registry across runtimes

Because the web app and server already share the same kernel module and slot system ([PRFC-0001](./PRFC-0001-module.md#guide-level-explanation)), introducing one symmetric command abstraction directly extends existing patterns rather than inventing a frontend-only event bus alongside a backend-only relay. It immediately eliminates ad-hoc request channels (`requestSettings`, `requestDefaultModels`, `requestAiChat`) and breaks domain library cycles while laying the exact foundation needed for a browser-side harness.

### Rejected alternatives

1. **Per-feature event channels in the web environment**: Adding `requestAiChat`, `requestSettings`, and `requestDefaultModels` one by one avoids a shared registry, but linearly bloats the web environment with domain-specific glue, provides no unified discovery for the command palette or a browser-side harness, and cannot federate with server or host commands.
2. **Supporting `mode: "inline" | "modal"` on commands**: Letting a command mount inline UI into a caller's container conflates imperative actions with declarative component composition. It forces DOM/portal leaks into command payloads and breaks headless callers such as harnesses.
3. **Routing all HTTP CRUD through the command bus**: Unifying resource reads and mutations under commands would forfeit HTTP caching, standard status semantics, and query-layer invalidation without adding value for palette or harness discovery.
4. **Do nothing**: Domain libraries continue to couple through cross-library re-export hubs, new dialogs keep adding ad-hoc request helpers, and a future browser-side harness would have to scrape or patch React state instead of invoking first-class commands.

## Prior art
[prior-art]: #prior-art

- **VS Code Commands (`vscode.commands.registerCommand` / `executeCommand`)**: Demonstrates the durability of a single namespaced command registry shared by menus, keybindings, command palette, extensions, and programmatic callers, with `when` clauses for contextual availability and structured return values.
- **Eclipse Theia / Language Server Protocol (`workspace/executeCommand`)**: Shows how a uniform command envelope bridges local UI commands and remote server-contributed commands without hardcoding extension command IDs in the client.
- **PenguinHarness CLI Modules ([PRFC-0024](./PRFC-0024-cli-modules.md#guide-level-explanation))**: Establishes the static-descriptor plus bound-code contribution split and dynamic server-to-client command discovery that this RFC generalizes across browser, server, and host runtimes.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Typed input/output contracts across packages**: Whether shared programmatic command contracts (input/output types for well-known domain commands) live in each domain's lightweight types subpath or in a dedicated command-contracts surface.
- **Interactive parameter elicitation**: How the command palette should prompt a human user when a user-facing command declares required parameters, versus filtering parameterized commands out of the palette by default.
- **Non-goals**: This RFC does not replace REST resource endpoints, does not prescribe a specific keyboard shortcut conflict-resolution UI, and does not define the full browser-side harness agent loop beyond the command primitive it invokes.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Browser-side harness tool projection**: Exposing a filtered subset of registered browser and federated commands directly as callable tools to an in-browser agent runtime, using the same descriptors and structured outcomes.
- **Server-to-browser command dispatch**: Allowing a server-side agent or workflow (under explicit user authorization) to invoke browser-side navigation or inspection commands over an active session channel.
- **Audit and telemetry hooks**: Recording command executions uniformly across browser, server, and host runtimes for tracing and replay diagnostics.

## Changes

### v1.0.0

- Initial version defining the symmetric command registry, contribution model, headless action boundary, and cross-runtime federation semantics.
