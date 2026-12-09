# PRFC-0010 UI Modules

[中文版](PRFC-0010-ui-modules.zh.md)

- Feature Name: `ui-modules`
- Start Date: 2026-10-13
- Category: PRFC-0001
- Related: [PRFC-0001](PRFC-0001-module.md), [PRFC-0003](PRFC-0003-plugin.md), [PRFC-0014](PRFC-0014-workflow.md), [PRFC-0022](PRFC-0022-rfc-invariant.md)

## Summary
[summary]: #summary

The Web App frontend is a **kernel module tree** built on the same module mechanism as the server ([PRFC-0001](PRFC-0001-module.md)): the same `@Interface`, `@Component`, and `@Module` decorators, the same generated `ifaces.json` signature table, and the same boot discipline that validates the entire tree before the first component renders. Built-in domains, shipped plugins, and dynamically loaded runtime plugins all contribute UI through named slots and a narrow host face rather than importing host internals or breaking stylesheet isolation.

This PRFC settles ten durable architectural boundaries:

1. **Boot before first render.** A single composition root imports module definitions and boots the tree once before mounting React; boot performs no network I/O and fails fast if contracts do not match.
2. **The composition module is named `WebApp`.** `WebAppModule` owns layout framing, routing, and the unified page table (`WebAppModule.pages`), eliminating naming collisions with terminal shells, host shells, and the UI library's `AppShell` primitive.
3. **Feature UI arrives through named slots; the base imports no feature.** Session providers, global layers, builtin page renderers, user-event handlers, sidebar sections/modes/badges, dock panels, and chat session tabs are all slot contributions; cross-feature dependencies cross interfaces only.
4. **Unified page table across compile-time, server data, and runtime plugin origins.** One reader folds server contributions (`GET /api/contributions`) and runtime plugin contributions into the same page table, with compile-time host routes taking precedence and conflicts skipped.
5. **The rescue surface lives permanently outside the composition root.** The command palette, safe mode (`?safe`), and boot-failure fallback mount outside the router error boundary so a broken page or failed module tree can never remove the recovery path.
6. **Three-tier plugin UI hosting via a narrow host face and browser import map.** Shipped plugins compile in through a stable host face package; runtime external plugins compile via server-side JIT, load natively through `<script type="importmap">`, and boot through the real kernel with per-plugin fault isolation.
7. **Host Peer Contract (`peerDependencies`) with fail-fast major-version interception.** Shared host singletons (`react`, `react-dom`, host face, UI kit, kernel) must be declared as `peerDependencies` (never bundled, never dev-only), validated against the host's emitted `host-peers.json` before JIT compilation so major upgrades (such as `react@19` to `react@20`) are intercepted cleanly and fixed via plugin update or local recompilation.
8. **Cascade-isolated styling: recommended unified Tailwind utilities plus optional scoped CSS Modules.** Tailwind utilities locked to host design tokens are the **recommended** styling convention — compiled into a **single** host-managed `@layer utilities` sheet (never separate per-plugin Tailwind sheets, which cause undefined cascade behavior). Tailwind is **not mandatory**: plugins may independently author scoped CSS Modules (`*.module.css`) or namespace-prefixed third-party CSS wrapped into `@layer plugin`, strictly below Theme Packs (`@layer ui-base..ui-font`), with zero per-plugin CSS codegen.
9. **Semantic-First HTML, ARIA & accessibility contract, and two-layer theming (`tokens` + `data-slot`).** Plugin UIs pair native Semantic HTML with closed-role shared UI components (grouped by domain subpath, never CSS-as-Props or thin layout wrappers), delegate composite WAI-ARIA APG widgets and Escape-layer stacking to the shared UI library, adapt to containers/locale/user motion & text-size preferences, and pass `stylelint`, `oxlint` (`jsx-a11y`), `axe`, and keyboard verification.
10. **Explicit fault, lifecycle, stacking, and security boundaries.** Every runtime plugin contribution mounts inside a dedicated ErrorBoundary with deterministic resource and stylesheet teardown on unload, obeys host `z-index` ceilings below the rescue surface, complies with host CSP, and uses sandboxed `iframe` hosting whenever untrusted isolation is required.

## Motivation
[motivation]: #motivation

Before modularizing the frontend, the Web App accumulated six structural failures:

- **Adding a page or feature required editing the host base.** The router imported every feature page directly; sidebar navigation looked up titles and icons in host tables; global providers, overlays, and SSE event dispatchers named features directly, making it impossible to extract features into plugins.
- **Cross-feature coupling via internal imports.** Features imported one another's internal files directly, turning core views into multi-thousand-line tangles with cyclic dependencies.
- **Vocabulary collision.** Naming the composition module "shell" collided with the terminal page, desktop/server host shells, and the UI library's `AppShell` component.
- **Monolithic CSS coupling and per-plugin utility UB.** Even after plugin JavaScript became dynamically loadable via import maps, styling remained tied to a single host stylesheet with hardcoded `@source` globs across the monorepo. Conversely, naively compiling a separate Tailwind stylesheet per plugin into `<style>` tags or `@layer plugin` causes undefined behavior under W3C CSS Cascade rules (cross-plugin/host utility clobbering, async load-order races, broken portals under `[data-plugin]` scoping, and `:root` theme token drift).
- **Unchecked host runtime ABI upgrades.** Putting `react` only in `devDependencies` without a runtime peer check leaves external plugins silently exposed when the host upgrades across major versions (such as `react@19` to `react@20`), producing opaque compiler errors or late runtime crashes instead of an actionable upgrade/recompile gate.
- **High friction and poor AI/skill ergonomics.** Hand-rolling custom style linters, per-plugin `.d.ts` code generators, bloated component-level CSS variable APIs, or JSX style-prop proxies slowed both humans and coding agents and made plugin authoring skills difficult to distribute.

Extending [PRFC-0001](PRFC-0001-module.md) across the module graph, host peer ABI contract, and styling/UI contract lets a plugin contribute server behavior and frontend UI as one coherent, independently verifiable unit.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### The composition root and named slots

A single composition root lists `WebAppModule`, domain web modules, and shipped plugin web modules. Booting the tree validates every `@Use` dependency and slot contribution against the generated `ifaces.json` before React mounts.

A feature or plugin contributes a routed page by declaring a contribution to `"WebAppModule.pages"` and binding its component:

```ts
@Module({
  contributes: {
    "WebAppModule.pages": [
      {
        id: "example.page",
        key: "example",
        path: "/example",
        frame: "shell",
        nav: "main",
        admin: false,
        released: true,
        order: 100,
      },
    ],
  },
})
export class ExampleWebModule {
  @Bind("example.page") page = ExamplePage;
}
```

The base collects all feature-owned UI exclusively through slots:

- **`WebAppModule.pages`**, **`sessionProviders`**, **`layers`**, and **`pageRenderers`**: routed pages, signed-in session context providers ordered outermost-first, singleton overlays/headless runtimes mounted once beside every page, and named renderers for server-contributed builtin pages.
- **`SessionsModule.userEvents`**: claim-based dispatch for the server event stream (`/api/events`), including per-handler `resync(source)` policies.
- **`SidebarModule.sections`**, **`modes`**, and **`navBadges`**: sidebar regions (with `Scope` and `Overlays` staying resident across mode switches), work modes beyond the default `"dev"` mode, and navigation badges.
- **`DockModule.panels`** and **`ChatModule.sessionTabs`**: resident dock panels gated by an `active` prop, and chat session tab strips consuming server-contributed tab data.
- **Interfaces**: shared capabilities such as row actions or chat drafts cross declared `@Interface` contracts, never direct file imports.

### Unified page table and rescue surface

Server-contributed pages (`GET /api/contributions`) and runtime plugin pages fold into the same page table read by both the router and the sidebar:

- Contributions are fetched once per signed-in user, discarded and refetched on user switch, and cleared on sign-out. While the initial fetch is pending, the catch-all fallback route waits so direct navigation to a contributed URL is not bounced.
- On fetch failure, the table keeps compile-time pages — no contributed page is load-bearing.
- Entries whose key or path collides with a compile-time route or `/login` are skipped.
- `PageData.frame` (`"shell" | "bare"`) remains a published layout discriminant ("with or without the app chrome"), distinct from module naming.

The **rescue surface** (command palette, safe-mode indicator, and boot-failure fallback root) mounts permanently outside the router error boundary. Entering safe mode (`?safe`, persisted per tab in `sessionStorage`) disables and clears dynamic contributions and rejects stale in-flight responses.

### Three-tier plugin UI hosting

Plugin web UIs run behind a single narrow host face (`@prismshadow/penguin-web-plugin`) in three hosting tiers:

1. **Shipped plugins** export a `./web` entry compiled alongside the host and registered as children of the composition root. They import only the host face, the shared UI library, React, and `@prismshadow/penguin-core/kernel`.
2. **Runtime external plugins (in-tree)** are compiled on demand by the server's JIT compiler and advertised in the plugin manifest. The browser resolves shared host singletons (`react`, `react-dom`, `@prismshadow/penguin-ui` / `@prismshadow/penguin-kit`, `@prismshadow/penguin-core/kernel`, `@prismshadow/penguin-web-plugin`) natively through `<script type="importmap">` and boots each plugin's modules through the real kernel against a host `WebAppModule` bridge. Any plugin that fails peer-version validation, JIT compilation, or kernel validation is isolated into `unsatisfied` without disrupting valid plugins or the host app.
3. **Sandboxed `iframe` pages** host plugins that need full document/realm isolation, a non-React UI framework, or long-term version freeze across host major upgrades.

Headless interactive UI engines (such as Base UI or ARIA widget primitives) remain encapsulated inside the shared UI library and are never exposed directly on the shared import map, allowing the host to upgrade or swap underlying widget engines without breaking plugins.

### Host Peer Contract and React major-version lifecycle

Every in-tree Web UI plugin shares the host's single React fiber tree, hook dispatcher, and Context through `<script type="importmap">`. Two React major versions cannot coexist in the same tree. Therefore:

- **`react` (and every other import-map host singleton) MUST be declared in `peerDependencies`**: plugins must never bundle `react` in `dependencies` or `bundledDependencies`, and must never omit it from `peerDependencies` (declaring it only in `devDependencies` strips the runtime compatibility contract from published packages).
- **Host-provided peers do not trigger `npm install`**: the plugin installer's dependency classifier exempts host-provided import-map peers from requiring `npm`, preserving fast zero-npm direct installs and preventing duplicate copies of React inside plugin directories.
- **Optional `tailwindcss` peer**: plugins opting into Tailwind utility classes declare `"tailwindcss": "^4.0.0"` in `peerDependencies` (so future Tailwind major upgrades are caught symmetrically); plugins written strictly in CSS Modules + semantic `--ui-*` tokens omit `tailwindcss` and remain unaffected by Tailwind major upgrades.
- **Fail-fast interception on `react@19` to `react@20` (and other host major upgrades)**:
  1. **Pre-compile semver gate**: the host build emits `host-peers.json` with the exact versions served by its import map. Before JIT compilation (and during install, version selection, and `vet`), the host verifies every plugin's `peerDependencies` against `host-peers.json`. A plugin declaring `react@^19.0.0` on a `react@20.0.0` host is **immediately intercepted** into `unsatisfied` with a clear diagnostic (`Peer dependency mismatch: plugin requires react@^19.0.0, host provides react@20.0.0`) rather than silently running with a mismatched ABI or surfacing opaque `@types/react` compile errors.
  2. **JIT TypeScript gate**: once `peerDependencies` is updated to the host's major range, the server JIT compiles the plugin's source against the host's distributed `dist/types/` (`@types/react@20`), catching removed APIs and type changes with exact file and line diagnostics before browser execution.
  3. **Recovery paths**: either the **plugin author publishes a compatible release** (which market version selection can pick automatically against `host-peers.json`), or the **user / coding agent updates `peerDependencies`, fixes breaking API calls, and triggers local JIT recompilation** — without rebuilding the host.
- **Minimizing upgrade blast radius**: plugins should keep business logic in pure React-free TypeScript modules (MVVM separation) and avoid deprecated React APIs (enforced via `oxlint`, such as forbidding `forwardRef` in favor of the `ref` prop).

### Cascade-isolated styling: recommended unified Tailwind + optional scoped CSS Modules

Styling ownership is enforced by W3C CSS Cascade Layers in one canonical order declared before any plugin or utility rule opens:

```css
@layer theme, base, components, plugin, utilities, ui-base, ui-theme, ui-accent, ui-font;
```

- **Host shell split (static shell + single dynamic utility sheet)**:
  - **`app-shell.css` (static, never recompiled for plugins)**: declares the canonical layer order, `@layer theme` (locked semantic design tokens with raw default palette disabled so arbitrary colors such as `bg-red-500` cannot be emitted), `@layer base` (preflight), `@layer components` (shared UI library base stylesheets), and `@layer ui-base..ui-font` (Theme Packs and user preferences).
  - **`utilities.css` (single host-managed `@layer utilities`)**: compiled in **one deterministic pass** from `candidates(host) ∪ candidates(active runtime plugins)` against the host's exact `@theme` and `@custom-variant` prelude. When no active runtime plugin introduces utility candidates outside the host set, the prebuilt static utility sheet is served with zero server work; when new candidates appear, the server builds one content-hashed merged stylesheet and the browser swaps `<link id="penguin-tw-utilities">` atomically after `onload` (zero FOUC).
- **Tailwind utilities are *recommended*, not mandatory**:
  - Using host-locked Tailwind utilities gives host pages, shared UI components, and plugins one consistent authoring idiom with high first-guess accuracy for both humans and AI agents.
  - **Per-plugin standalone Tailwind compilation is strictly forbidden**: emitting separate per-plugin Tailwind `<style>` sheets (whether into `@layer utilities` or `@layer plugin`) breaks Tailwind's global shorthand-before-longhand ordering and causes cross-plugin/host style corruption and async load-order races.
- **Independent CSS Modules and prefixed third-party CSS in `@layer plugin`**:
  - Plugins that prefer not to couple to Tailwind — or that need custom grids, `@keyframes`, pseudo-elements, or third-party widget CSS (such as `xterm.js`, `CodeMirror`, or `KaTeX`) — can independently author scoped CSS Modules (`*.module.css`) or namespace-prefixed CSS.
  - Both the host bundler and server JIT hash CSS Module class names (guaranteeing disjoint selector sets and Portal compatibility) and wrap them into `@layer plugin` with the canonical layer-order prelude.
  - Because `components < plugin < utilities < ui-base..ui-font`, scoped CSS Modules in `@layer plugin` cleanly override shared component defaults, can be adjusted by element-level utilities when mixed on the same element, never clash across plugins, and always yield to Theme Packs.

### Semantic-First HTML, UI library boundaries, and two-layer theming

- **Native Semantic HTML carries document and interaction semantics**: `<table>`, `<thead>`, `<th scope="col" aria-sort>`, `<tbody>`, `<tfoot>`, `<dl>`/`<dt>`/`<dd>`, `<code>`, `<strong>`, and native `<button>` elements.
- **No CSS-as-Props and no thin layout wrappers**: shared UI components expose closed semantic roles and accessibility contracts rather than arbitrary CSS property proxies (`weight`, `mono`, `tabular`, `truncate`, `shrink`) or thin flex wrappers (`Stack`, `Inline`, `VisuallyHidden`). Layout uses Tailwind utilities (`flex gap-2`, `sr-only`) or co-located `*.module.css`.
- **Shared UI library inclusion criterion**: recurring interaction patterns and recognized industry-standard patterns (such as shadcn/ui and AI SDK Elements — tool-call cards, approvals, plans, model selectors, context usage) belong in the shared UI library, organized under domain subpaths (such as `/chat`) separate from core primitives so plugins do not reinvent inconsistent versions. Bespoke single-page layouts remain in their owning feature or plugin.
- **Two-layer Theme Contract (minimal semantic tokens + `data-slot`)**:
  - **Layer 1 (semantic tokens)**: a compact set of semantic custom properties covering color, radius, typography, elevation/shadow, and spacing/density scale — avoiding proliferation of per-component size/padding tokens (`--ui-badge-pad-md`, etc.).
  - **Layer 2 (`data-slot` hooks in `@layer ui-theme`)**: shared UI components attach stable, uniformly named `data-slot` attributes to their parts so expressive Theme Packs (such as `doodle` or `geek`) can restyle component geometry in `@layer ui-theme`. `data-slot` names are treated as a tested public theming API contract.

### Accessibility (ARIA), responsiveness, and internationalization

- **First Rule of ARIA (native semantics first, ARIA for state only)**: plugins use native interactive and structural HTML (`<button>`, `<a href>`, `<table>` / `<th scope="col">` / `<caption>`, `<dl>`, `<nav>`, `<section aria-labelledby>`) rather than `<div role="button">` or `<div role="table">`. ARIA attributes express dynamic state and accessible names that HTML lacks natively: `aria-sort` (sortable columns), `aria-expanded` / `aria-controls` (disclosures and expandable tree rows), `aria-pressed` (toggle buttons), `aria-current="page"` (active navigation), `aria-busy` / `aria-live="polite"` (async status and announcements), and `aria-label` or `sr-only` text for icon-only controls.
- **Composite WAI-ARIA APG widgets belong to the shared UI library**: plugins must not hand-roll focus traps, focus restoration, roving `tabindex`, `aria-activedescendant`, Escape-key stacking, or background `inert` management for dialogs, popovers, dropdown/context menus, tabs, comboboxes, or tooltips. All composite interactive widgets are provided by the shared UI library (wrapping Base UI internally).
- **Landmark, heading, and keyboard continuity**: `WebApp` owns the top-level `<header>`, `<nav>`, and `<main>` landmarks. Each plugin page renders inside `<main>` (never nesting a second `<main>`), starts its heading hierarchy at `<h1>` via `PageHeader` without skipping heading levels, preserves visible `:focus-visible` rings (never stripping outlines without a token focus ring), and remains fully keyboard operable.
- **Two-tier accessibility verification**: static `oxlint` (`jsx-a11y`) catches invalid ARIA attributes, missing accessible names, and non-semantic click handlers at lint time; automated runtime `axe` scans and keyboard-only walks verify rendered pages across light/dark themes and desktop/mobile widths.
- **Container-driven responsiveness, scroll containment, and user preferences**: a plugin UI may render in a full desktop page (`1440px`), a split Workbench pane, a Dock panel, or a narrow mobile viewport (`390px`). Layouts adapt through intrinsic flex/grid wrapping and `@container` queries rather than viewport `@media (min-/max-width)` breakpoints, scroll inside their own `PageFrame` container without causing outer document scrollbars, use `rem`/token scales so the user's root text-size preference (`xs`–`xl`) works uniformly, and honor `prefers-reduced-motion` / `data-motion="reduced"` and `forced-colors`.
- **Internationalization (i18n)**: plugins read the active locale from the host face (`@prismshadow/penguin-web-plugin`) instead of creating private language toggles or reading `navigator.language` directly. Shared UI kit labels come from the host's provider; plugin-owned copy lives in plugin-local message catalogs with at least an English fallback, formatted with `Intl.NumberFormat` / `Intl.DateTimeFormat` and logical CSS properties (`padding-inline`, `margin-inline`, `ps-*`/`pe-*`) where directionality applies.

### Stacking, fault isolation, lifecycle cleanup, and trust boundary

- **Stacking (`z-index`) and Escape-layer discipline**: plugins never hardcode numeric `z-index` values (such as `z-index: 9999`). Overlay elevation uses only the host's semantic layer scale (`--layer-*` / `z-<layer>`), strictly below the Rescue Surface (`CommandPalette`, safe-mode banner) and global notifications. Dismissible overlays participate in the shared UI library's Portal and Escape-layer stack rather than attaching raw `window` `Escape` listeners that collide across plugins.
- **Per-plugin ErrorBoundary and deterministic unload cleanup**: every runtime plugin contribution (page, dock panel, sidebar section, or layer) mounts inside its own ErrorBoundary so a render crash degrades locally with a recovery action and never unmounts the host shell or sibling plugins. Disabling, unloading, or disposing a plugin deterministically tears down timers, `AbortController` requests, event-stream subscriptions, DOM listeners, and the plugin's dynamically mounted `@layer plugin` `<link>` stylesheets.
- **CSP compliance and in-tree vs. `iframe` trust model**: in-tree `importmap` plugins execute in the host's origin and JS realm — they are **trusted installed code**, not a security sandbox, yet must still obey host CSP (no `eval`/`new Function`, no unsanitized HTML injection, no external CDN script/font loads, and no direct reads/writes to host-private `penguin.*` `localStorage` keys; plugin persistence uses plugin-scoped storage or server APIs). Any untrusted third-party UI or foreign-framework app must run in the **sandboxed `iframe`** tier with explicit `postMessage` channels.

### Zero-codegen types and standard mechanical guardrails

To keep plugin packages and agent authoring skills lightweight and independently distributable:

- **Zero per-plugin CSS codegen**: plugin development does not require running a `.d.ts` generator (`cmk`), maintaining `.cache/` directories, or configuring `tsconfig` `rootDirs`. Ambient `declare module "*.module.css"` declarations are emitted directly into the distributed host type bundle (`dist/types/`) for external plugins, and inherited cleanly for in-repo plugins — never committed as loose `.d.ts` files inside source directories.
- **Standard community linters instead of custom parsers**:
  - **CSS Modules (`stylelint`)**: validates every `var(--*)` against the UI package's token stylesheets, requires design tokens for colors, transition durations, and `z-index`, detects unused class names and class-name typos against co-located components, and disallows `!important`, `:global()`, manual `@layer`, `@import`, bare global type/universal/ID selectors, and viewport width/height `@media` queries (while permitting accessibility media queries such as `prefers-reduced-motion` and `forced-colors`).
  - **TSX (`oxlint`)**: enforces built-in `jsx-a11y` semantic and ARIA rules, forbids deprecated React APIs (`forwardRef`, legacy lifecycles) to reduce major-upgrade friction, and uses `no-restricted-imports` to block deep private UI imports, unexposed headless engines, and direct Tailwind CSS imports inside plugin code.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Kernel boot and module addressing

- `bootWeb()` assembles the composition root through `moduleDefOf` + `bootModules` with a no-op resource registry (the frontend tree owns no server-side live resources) and returns `WebApp.Root`.
- Slot keys are addressed by the providing module's name (for example, `"WebAppModule.pages"`), while slot type contracts accompany the provided `@Interface` (mirroring the server's `HttpModule.routes` split).
- Ordering across contributions in a slot is data (`order: number`, ascending), never tree topology.
- `ifaces.json` is generated from source before typecheck, test, dev, and build, and is not committed.
- Decorators remain native ES stages (`target: "es2022"`), not downleveled.

### Page merge, conflict, and persistence semantics

- Compile-time pages populate the table first, sorted by `order`.
- Server-contributed and runtime plugin pages append afterward; any contribution whose `key` or normalized `path` collides with a compile-time page or `/login` is skipped.
- Builtin server contributions resolve their renderer by name from `WebAppModule.pageRenderers` (missing names are skipped); iframe contributions render through `WebApp`'s sandboxed frame page.
- Saved dock layouts remain backward-compatible: unknown panel `kind`s without a contributor are ignored in memory without rewriting persisted layout storage.

### Runtime plugin compilation, peer validation, and stylesheet lifecycle

- The host build emits:
  - shared runtime ESM chunks and the `<script type="importmap">`;
  - `host-peers.json` recording exact runtime versions of every import-map singleton (plus the host's Tailwind version when enabled);
  - a materialized `dist/types/` tree containing declarations for `@prismshadow/penguin-core/kernel`, the shared UI library, React, and `@prismshadow/penguin-web-plugin` (including emitted `css-modules.d.ts` referenced from the distributed `index.d.ts`);
  - `tw-prelude.css` (self-contained locked `@theme`, `@custom-variant`, and custom `@utility` definitions) and `tw-candidates.json` (the host's compiled utility candidate set).
- Before JIT compiling any runtime plugin's `browser` entry, the server validates every declared `peerDependencies` range against `host-peers.json`. On mismatch, compilation is skipped and the plugin is reported in `unsatisfied` with its required vs. host-provided versions.
- During JIT compilation (which already builds a `ts.Program` over the plugin's browser source graph):
  - Candidate tokens are extracted from the plugin's browser source files into a content-hashed `tw-candidates.json`.
  - If the union `candidates(host) ∪ candidates(active plugins)` contains any utility outside `candidates(host)`, the server runs one cached pure-JS Tailwind v4 `compile(tw-prelude.css).build(union)` pass and advertises `utilitiesUrl` (`/assets/modules/_tw/<union-hash>.css`, `immutable`) in `/assets/modules.json`. The browser loads the new stylesheet and swaps `<link id="penguin-tw-utilities">` only after `onload`.
  - Any `*.module.css` imported by the plugin is compiled into a hashed stylesheet wrapped in `@layer plugin` (with the canonical layer-order prelude) plus an ESM key-map module (`*.module.css.js`), mounted while the plugin is active and removed on unload.
- Plugin CSS Modules must not author `@layer` manually; the build/JIT pipeline owns layer placement uniformly across dev, production, and runtime loading.

### Naming and boundary rules

- Internal addressing uses the `WebApp` vocabulary uniformly (`WebAppModule`, `WebApp`, `WebAppModule.pages`) with no legacy `ShellModule` aliases kept for in-memory bundle contracts.
- `PageData.frame` (`"shell" | "bare"`) stays unchanged as a published layout discriminant.
- Module definition files are imported only by the composition root; base layers import no feature internals; cross-feature edges are ratcheted monotonically downward by static boundary tests.
- All frontend state and UI code follow strict separation: transport/API, pure state logic, thin React hooks, and semantic presentational views.

## Invariants
[invariants]: #invariants

### Base imports no feature

> No module in the host composition layer imports a feature or plugin's internal implementation; all feature UI enters through declared slots or `@Interface` contracts.

Violating this re-couples the host bundle to concrete features, prevents extracting domains into plugins, and breaks whole-tree validation.

### Rescue surface stays outside the composition root

> The command palette, safe-mode controls, and boot-failure fallback mount outside the router error boundary and do not depend on module-tree contributions to render.

If the rescue surface depended on the module tree, a broken page or invalid boot manifest would destroy the user's ability to enter safe mode or recover.

### Plugins never shadow host routes

> Compile-time host routes and `/login` always take precedence over server-contributed and runtime plugin pages; conflicting keys or paths are skipped.

Allowing dynamic contributions to shadow core routes would permit a misbehaving or malicious plugin to hijack authentication or core navigation.

### Host singletons are peer dependencies, intercepted before load on major mismatch

> Every in-tree Web UI plugin declares host-provided import-map singletons (`react`, `react-dom`, host face, UI library, kernel) in `peerDependencies`, and the host intercepts any semver mismatch against `host-peers.json` into `unsatisfied` prior to JIT compilation and browser loading.

Allowing plugins to bundle React or omit `peerDependencies` leads to dual-React crashes or silent ABI breakage across major upgrades (`react@19` to `react@20`), hiding the true cause behind opaque type or runtime failures instead of guiding the author or user to update and recompile.

### Theme Packs always outrank plugin styles and utilities

> Every plugin CSS Module executes inside `@layer plugin` and all Tailwind utilities execute inside a single host-managed `@layer utilities`, both strictly below `@layer ui-base`, `@layer ui-theme`, `@layer ui-accent`, and `@layer ui-font`, with the canonical layer order declared before any rule opens.

If a plugin loaded unlayered CSS or opened `@layer plugin` before the canonical layer order was declared, plugin rules would either be wiped by preflight resets or override user themes and accessibility preferences.

### No per-plugin Tailwind stylesheets; Tailwind is optional for plugins

> Utility classes in `@layer utilities` are always produced by a single unified compilation pass from the union of host and active plugin candidates against the host's locked `@theme`; per-plugin standalone Tailwind stylesheets are forbidden, and plugins may independently author scoped CSS Modules in `@layer plugin` without using Tailwind.

Compiling separate Tailwind stylesheets per plugin breaks Tailwind's global shorthand-before-longhand ordering and causes cross-plugin/host clobbering, async load-order races, broken portals, and theme token drift. Keeping Tailwind recommended rather than mandatory preserves zero-Tailwind independence for plugins using CSS Modules or third-party prefixed CSS.

### UI primitives expose closed semantic roles and stable `data-slot` hooks

> Shared UI components expose closed semantic variants, accessibility contracts, and stable `data-slot` theming hooks rather than CSS-as-Props proxies (`weight`, `mono`, `tabular`, `truncate`, `shrink`), thin flex wrappers (`Stack`, `Inline`), or bespoke single-page layouts.

Turning leaf UI components into style-prop proxies or proliferating component-level CSS variables bloats the UI and theming contracts while degrading consistency and AI authoring accuracy.

### Native semantics first; composite ARIA and Esc layers belong to the shared UI library

> Plugins author native Semantic HTML plus state-only ARIA attributes inside `WebApp`'s single `<main>` landmark, delegate all composite WAI-ARIA APG widgets, Portals, and Escape-layer stacking to the shared UI library, and stay strictly below the rescue surface on the semantic `z-index` scale.

Hand-rolling `<div role="button">` controls, ad-hoc focus traps, raw `window` Escape listeners, or arbitrary `z-index: 9999` values breaks screen-reader navigation, causes cross-plugin overlay collisions, and can obscure or hijack the rescue surface.

### Plugin failures and lifecycles are isolated; untrusted UI runs in a sandboxed iframe

> Every runtime plugin UI contribution mounts behind a per-plugin ErrorBoundary with deterministic resource and stylesheet teardown on unload, obeys host CSP and plugin-scoped storage boundaries, and uses sandboxed `iframe` hosting whenever untrusted execution isolation is required.

Without per-plugin render boundaries and unload cleanup, one crashing or disabled plugin can white-screen the app or leak background polling and stale CSS rules; conflating in-tree `importmap` plugins with a security sandbox creates false isolation guarantees.

## Drawbacks
[drawbacks]: #drawbacks

- **Fixed entry-chunk overhead**: bundling the kernel and schema validator into the frontend entry adds a non-tree-shakeable fixed cost (~55 kB gzipped) in exchange for whole-tree validation before first render.
- **Host Tailwind version coupling for utility-using plugins**: plugins that opt into recommended Tailwind utilities couple to the host's Tailwind major version and locked `@theme` token vocabulary (parallel to sharing `react` via import map). Plugins that need full independence from Tailwind major upgrades can opt into scoped CSS Modules (`@layer plugin`) and `--ui-*` tokens instead.
- **Server-side unified utility rebuild on new plugin candidates**: installing or enabling a runtime plugin that introduces utility classes absent from the host triggers one pure-JS Tailwind compile pass (~tens of milliseconds, cached by candidate-set hash) and swaps `<link id="penguin-tw-utilities">`.
- **No `tsc` CLI typo check on CSS Module keys**: omitting per-plugin `.d.css.ts` codegen means `tsc --noEmit` treats CSS Module imports via the ambient wildcard declaration; class-name typos are instead caught statically by `stylelint`'s co-located unused-class check (`css-modules-kit/no-unused-class-names`) and at test time.
- **Public stability burden on `data-slot` names**: shifting expressive theming from component-level CSS variables to `data-slot` selectors makes `data-slot` attribute names a versioned public contract that must be guarded against accidental renames.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Reusing PRFC-0001 instead of a bespoke frontend DI container**: the frontend faces the exact same cross-compilation interface validation problem as the server once external plugins contribute web halves; reusing `ifaces.json` and `bootModules` avoids maintaining two incompatible module systems.
- **Single host-merged `@layer utilities` + optional `@layer plugin` CSS Modules vs. per-plugin Tailwind compilation**: empirically verified in headless Chromium with `tailwindcss@4.3.2`, compiling a separate Tailwind sheet per plugin (even inside `@layer plugin`) corrupts host/plugin shorthand-longhand pairs (`.p-4` overriding `.px-3`), causes non-deterministic async load-order races, breaks Portals when `[data-plugin]` scoping is added, and drifts theme spacing variables. Merging candidates into one pure-JS Tailwind compile pass (241 KB, zero native Oxide bindings required) preserves single-idiom Tailwind ergonomics for humans and AI without UB, while keeping `@layer plugin` CSS Modules open for plugins that want zero Tailwind coupling.
- **Mandatory `peerDependencies` + `host-peers.json` gate vs. best-effort `devDependencies` loading**: relying only on `tsc` or runtime errors during a `react@19` to `react@20` upgrade yields unpredictable partial failures and opaque diagnostics. Enforcing `peerDependencies` with a pre-compile semver gate (while exempting host-provided peers from `npm install`) makes major-version incompatibility explicit, safe, and immediately actionable for both plugin authors and local recompilation.
- **Two-layer theming (semantic tokens + `data-slot`) vs. component-level CSS tokens**: enumerating `--ui-<component>-<part>-<size>` variables for every component causes combinatorial API bloat and still cannot express structural theme overrides (such as sketchy borders or custom shapes). Keeping a small semantic token set plus stable `data-slot` hooks in `@layer ui-theme` keeps the contract learnable in one rule.
- **Industry-standard domain subpaths (`/chat`) vs. strict multi-consumer gating**: excluding widely recognized patterns (such as tool-call cards, approvals, or model selectors) until a second caller appears forces every future plugin to build inconsistent clones; grouping recognized domain patterns under explicit subpaths keeps core primitives lean while preventing fragmentation.
- **Standard linters (`stylelint`, `oxlint`) vs. custom linter scripts**: hand-written regex/AST scripts drift and duplicate community tooling. Composing `stylelint` and `oxlint` enforces token usage, isolation, dead-class detection, accessibility, deprecated-API checks, and import boundaries with zero custom parser maintenance.

## Prior art
[prior-art]: #prior-art

- **[PRFC-0001](PRFC-0001-module.md) "Module"** and **[PRFC-0024](PRFC-0024-cli-modules.md) "CLI Modules"**: establish the same two-half contribution model (static manifest data + bound code) and process-ownership boundaries on the server and CLI.
- **[PRFC-0014](PRFC-0014-workflow.md) "Workflow"**: introduced the first server-to-web slot (`WebModule.sessionTabs`) folded via `/api/contributions`.
- **W3C CSS Cascading and Inheritance Level 5 (`@layer`)** and **WAI-ARIA Authoring Practices Guide (APG)**: provide the native cascade isolation and semantic table/disclosure/landmark accessibility contracts used here.
- **shadcn/ui (Base UI + `data-slot`)** and **AI SDK Elements**: establish widely recognized component anatomies, domain subpaths, and `data-slot` theming conventions that coding agents produce accurately on first attempt.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Dev-server (`vite dev`) candidate sync for runtime plugins**: in production, `tw-candidates.json` and `tw-prelude.css` are emitted by the host build; wiring an equivalent zero-drift dev middleware when testing runtime plugins against `vite dev` remains to be finalized.
- **Runtime plugin `.module.css` JIT and `host-peers.json` implementation**: completing server-side `.module.css` compilation (scoping + `@layer plugin` wrapping + `<link>` mount/unmount lifecycle), unified utility rebuilding, and pre-compile `peerDependencies` gating in the runtime plugin compiler and installer.
- **Cross-browser command palette shortcut**: `Mod+Shift+P` may be intercepted first by Firefox; user rebinding exists, and whether the default shortcut should change remains open.
- **Kernel boundary linting for `@Use()` surface bloat**: static checks preventing fat interfaces or unused injected dependencies are PenguinHarness-specific and outside standard CSS/TSX linters.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Richer page-table contributions**: hierarchical nav indentation, per-page file renderers, and server-driven page removal reusing the same merge and precedence rules.
- **Server data contributions beyond pages**: sidebar sections, badges, and dock panels arriving purely as server data where no custom client code is needed.
- **Shared data-fetching context on the import map**: exposing a single host-managed query cache (such as TanStack Query's client context) alongside React on the shared import map — covered by the same `peerDependencies` / `host-peers.json` contract — so plugins share cache invalidation and background refresh with host pages.
- **Automated agent-assisted plugin upgrade on major host bumps**: using structured `unsatisfied` peer-mismatch diagnostics plus JIT `tsc` errors to let a local coding agent upgrade `peerDependencies`, migrate deprecated React/Tailwind usage, and recompile user-installed source plugins in one guided step.

## Changes

### v1.0.0

- Initial version defining the frontend kernel module tree (`WebAppModule`, slots, unified page table, rescue surface), three-tier plugin UI hosting (shipped, runtime import-map, and sandboxed iframe), mandatory `peerDependencies` + `host-peers.json` fail-fast interception for React and other host major upgrades, cascade-isolated styling (recommended single host-merged `@layer utilities` Tailwind sheet plus optional scoped CSS Modules in `@layer plugin`, strictly banning per-plugin Tailwind sheets), Semantic-First HTML with ARIA/accessibility, container responsiveness, i18n, and two-layer `tokens` + `data-slot` theming, stacking/ErrorBoundary/unload/CSP trust boundaries, zero-codegen host type distribution, and standard `stylelint` / `oxlint` mechanical guardrails.
