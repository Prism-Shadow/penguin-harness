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

1. **Boot before first render.** A single composition root imports module definitions and boots the tree once before mounting the UI runtime; boot performs no network I/O and fails fast if contracts do not match.
2. **The composition module is named `WebApp`.** `WebAppModule` owns layout framing, routing, and the unified page table (`WebAppModule.pages`), eliminating naming collisions with terminal shells, host shells, and UI layout primitives.
3. **Feature UI arrives through named slots; the base imports no feature.** Session providers, global layers, builtin page renderers, user-event handlers, sidebar sections/modes/badges, dock panels, and chat session tabs are all slot contributions; cross-feature dependencies cross interfaces only.
4. **Unified page table across compile-time, server data, and runtime plugin origins.** One reader folds server contributions (`GET /api/contributions`) and runtime plugin contributions into the same page table, with compile-time host routes taking precedence and conflicts skipped.
5. **The rescue surface lives permanently outside the composition root.** The command palette, safe mode (`?safe`), and boot-failure fallback mount outside the router error boundary so a broken page or failed module tree can never remove the recovery path.
6. **Three-tier plugin UI hosting via a narrow host face and browser import map.** Shipped plugins compile in through a narrow host face; runtime external plugins compile on demand, load natively through browser import maps, and boot through the real module kernel with per-plugin fault isolation; untrusted or foreign-framework UIs run in sandboxed `iframe` pages.
7. **Host Peer Contract (`peerDependencies`) with fail-fast major-version interception.** Shared host singletons (UI framework runtime, host face, shared UI library, module kernel) must be declared as `peerDependencies` (never bundled, never dev-only), validated against the host's published peer-version manifest before JIT compilation so major upgrades (such as `react@19` to `react@20`) are intercepted cleanly and fixed via plugin update or local recompilation.
8. **Cascade-isolated styling: recommended unified Tailwind utilities plus optional scoped CSS Modules.** Tailwind utilities locked to host design tokens are the **recommended** styling convention — compiled into a **single** host-managed `@layer utilities` sheet (never separate per-plugin Tailwind sheets, which cause undefined cascade behavior). Tailwind is **not mandatory**: plugins may independently author scoped CSS Modules or namespace-prefixed third-party CSS wrapped into `@layer plugin`, strictly below Theme Packs (`@layer ui-base..ui-font`), with zero per-plugin CSS type codegen.
9. **Semantic-First HTML, ARIA & accessibility contract, and two-layer theming (`tokens` + `data-slot`).** Plugin UIs pair native Semantic HTML with closed-role shared UI components (grouped by domain subpath, never CSS-as-Props or thin layout wrappers), delegate composite WAI-ARIA APG widgets and Escape-layer stacking to the shared UI library, adapt to containers, locale, and user motion/text-size preferences, and pass mechanical static and runtime accessibility gates.
10. **Explicit fault, lifecycle, stacking, and security boundaries.** Every runtime plugin contribution mounts inside a dedicated error boundary with deterministic resource and stylesheet teardown on unload, obeys host `z-index` ceilings below the rescue surface, complies with host CSP, and uses sandboxed `iframe` hosting whenever untrusted isolation is required.

## Motivation
[motivation]: #motivation

Before modularizing the frontend, the Web App accumulated six structural failures:

- **Adding a page or feature required editing the host base.** The router imported every feature page directly; sidebar navigation looked up titles and icons in host tables; global providers, overlays, and server event dispatchers named features directly, making it impossible to extract features into plugins.
- **Cross-feature coupling via internal imports.** Features imported one another's internal files directly, turning core views into multi-thousand-line tangles with cyclic dependencies.
- **Vocabulary collision.** Naming the composition module "shell" collided with the terminal page, desktop/server host shells, and UI layout primitives.
- **Monolithic CSS coupling and per-plugin utility UB.** Even after plugin JavaScript became dynamically loadable via import maps, styling remained tied to a single host stylesheet with static source globs across the repository. Conversely, naively compiling a separate Tailwind stylesheet per plugin into `<style>` tags or `@layer plugin` causes undefined behavior under W3C CSS Cascade rules (cross-plugin/host utility clobbering, async load-order races, broken portals under ancestor scoping, and root theme token drift).
- **Unchecked host runtime ABI upgrades.** Declaring `react` only as a development dependency without a runtime peer check leaves external plugins silently exposed when the host upgrades across major versions (such as `react@19` to `react@20`), producing opaque compiler errors or late runtime crashes instead of an actionable upgrade/recompile gate.
- **High friction and poor AI/skill ergonomics.** Hand-rolling custom style linters, per-plugin CSS type code generators, bloated component-level CSS variable APIs, or JSX style-prop proxies slowed both humans and coding agents and made plugin authoring skills difficult to distribute.

Extending [PRFC-0001](PRFC-0001-module.md) across the module graph, host peer ABI contract, and styling/UI contract lets a plugin contribute server behavior and frontend UI as one coherent, independently verifiable unit.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### The composition root and named slots

A single composition root lists `WebAppModule`, domain web modules, and shipped plugin web modules. Booting the tree validates every `@Use` dependency and slot contribution against the generated `ifaces.json` before the UI runtime mounts.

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

Plugin web UIs run behind a single narrow **host face** in three hosting tiers:

1. **Shipped plugins** export a web entry compiled alongside the host and registered as children of the composition root. They import only the host face, the shared UI library, the UI framework runtime (`react`), and `@prismshadow/penguin-core/kernel`.
2. **Runtime external plugins (in-tree)** are compiled on demand by the server's JIT compiler and advertised in the runtime module manifest. The browser resolves shared host singletons (the UI framework runtime, the shared UI library, `@prismshadow/penguin-core/kernel`, and the host face) natively through `<script type="importmap">` and boots each plugin's modules through the real kernel against a host `WebAppModule` bridge. Any plugin that fails peer-version validation, JIT compilation, or kernel validation is isolated into `unsatisfied` without disrupting valid plugins or the host app.
3. **Sandboxed `iframe` pages** host plugins that need full document/realm isolation, a non-React UI framework, or long-term version freeze across host major upgrades.

Headless interactive UI engines (such as ARIA widget primitives) remain encapsulated inside the shared UI library and are never exposed directly on the shared import map, allowing the host to upgrade or swap underlying widget engines without breaking plugins.

### Host Peer Contract and React major-version lifecycle

Every in-tree Web UI plugin shares the host's single React fiber tree, hook dispatcher, and Context through the browser import map. Two React major versions cannot coexist in the same tree. Therefore:

- **`react` (and every other import-map host singleton) MUST be declared in `peerDependencies`**: plugins must never bundle `react` in `dependencies` or `bundledDependencies`, and must never omit it from `peerDependencies` (declaring it only as a development dependency strips the runtime compatibility contract from published packages).
- **Host-provided peers do not trigger package-manager installation**: the plugin installer's dependency classifier exempts host-provided import-map peers from requiring external package installation, preserving fast direct installs and preventing duplicate copies of React inside plugin directories.
- **Optional Tailwind peer**: plugins opting into Tailwind utility classes declare `tailwindcss` in `peerDependencies` (so future Tailwind major upgrades are caught symmetrically); plugins written strictly in CSS Modules and semantic design tokens omit `tailwindcss` and remain unaffected by Tailwind major upgrades.
- **Fail-fast interception on `react@19` to `react@20` (and other host major upgrades)**:
  1. **Pre-compile semver gate**: the host build emits a peer-version manifest recording the exact versions served by its import map. Before JIT compilation (and during installation, version selection, and static vetting), the host verifies every plugin's `peerDependencies` against that manifest. A plugin declaring `react@^19.0.0` on a `react@20.0.0` host is **immediately intercepted** into `unsatisfied` with a clear diagnostic (naming the required vs. host-provided versions) rather than silently running with a mismatched ABI or surfacing opaque type-checker errors.
  2. **JIT type-check gate**: once `peerDependencies` is updated to match the host's major range, the server JIT compiles the plugin's source against the host's distributed type declarations, catching removed APIs and type breaks with exact source locations before browser execution.
  3. **Recovery paths**: either the **plugin author publishes a compatible release** (which market version selection picks automatically against the host peer manifest), or the **user / coding agent updates `peerDependencies`, fixes breaking API calls, and triggers local JIT recompilation** — without rebuilding the host.
- **Minimizing upgrade blast radius**: plugins should keep business logic in pure framework-free TypeScript modules (MVVM separation) and forbid deprecated React APIs via static linting.

### Cascade-isolated styling: recommended unified Tailwind + optional scoped CSS Modules

Styling ownership is enforced by W3C CSS Cascade Layers in one canonical order declared before any plugin or utility rule opens:

```css
@layer theme, base, components, plugin, utilities, ui-base, ui-theme, ui-accent, ui-font;
```

- **Host stylesheet split (static shell + single dynamic utility sheet)**:
  - **Static host shell stylesheet (never recompiled for plugins)**: declares the canonical layer order, `@layer theme` (locked semantic design tokens with arbitrary raw color palettes disabled), `@layer base` (preflight), `@layer components` (shared UI library base stylesheets), and `@layer ui-base..ui-font` (Theme Packs and user preferences).
  - **Single host-managed utility stylesheet (`@layer utilities`)**: compiled in **one deterministic pass** from `candidates(host) ∪ candidates(active runtime plugins)` against the host's exact locked `@theme` and custom-variant prelude. When no active runtime plugin introduces utility candidates outside the host set, the prebuilt static utility sheet is served with zero server work; when new candidates appear, the server compiles one content-hashed merged stylesheet and the browser swaps the active utility `<link>` atomically after `onload` (zero FOUC).
- **Tailwind utilities are *recommended*, not mandatory**:
  - Using host-locked Tailwind utilities gives host pages, shared UI components, and plugins one consistent authoring idiom with high first-guess accuracy for both humans and AI agents.
  - **Per-plugin standalone Tailwind compilation is strictly forbidden**: emitting separate per-plugin Tailwind `<style>` sheets (whether into `@layer utilities` or `@layer plugin`) breaks Tailwind's global shorthand-before-longhand ordering and causes cross-plugin/host style corruption and async load-order races.
- **Independent CSS Modules and prefixed third-party CSS in `@layer plugin`**:
  - Plugins that prefer not to couple to Tailwind — or that need custom grids, `@keyframes`, pseudo-elements, or third-party widget stylesheets — can independently author scoped CSS Modules (`*.module.css`) or namespace-prefixed CSS.
  - Both the host bundler and server JIT hash CSS Module class names (guaranteeing disjoint selector sets and Portal compatibility) and wrap them into `@layer plugin` with the canonical layer-order prelude.
  - Because `components < plugin < utilities < ui-base..ui-font`, scoped CSS Modules in `@layer plugin` cleanly override shared component defaults, can be adjusted by element-level utilities when mixed on the same element, never clash across plugins, and always yield to Theme Packs.

### Semantic-First HTML, UI library boundaries, and two-layer theming

- **Native Semantic HTML carries document and interaction semantics**: `<table>`, `<thead>`, `<th scope="col" aria-sort>`, `<tbody>`, `<tfoot>`, `<dl>`/`<dt>`/`<dd>`, `<code>`, `<strong>`, and native `<button>` elements.
- **No CSS-as-Props and no thin layout wrappers**: shared UI components expose closed semantic roles and accessibility contracts rather than arbitrary CSS property proxies (`weight`, `mono`, `tabular`, `truncate`, `shrink`) or thin flex wrappers (`Stack`, `Inline`, `VisuallyHidden`). Layout uses Tailwind utilities or co-located scoped CSS Modules.
- **Shared UI library inclusion criterion**: recurring interaction patterns and recognized industry-standard patterns (such as tool-call cards, approvals, plans, model selectors, and context-usage displays) belong in the shared UI library, organized under domain subpaths (such as `/chat`) separate from core primitives so plugins do not reinvent inconsistent versions. Bespoke single-page layouts remain in their owning feature or plugin.
- **Two-layer Theme Contract (minimal semantic tokens + `data-slot`)**:
  - **Layer 1 (semantic tokens)**: a compact set of semantic custom properties covering color, radius, typography, elevation/shadow, and spacing/density scale — avoiding proliferation of per-component size and padding tokens.
  - **Layer 2 (`data-slot` hooks in `@layer ui-theme`)**: shared UI components attach stable, uniformly named `data-slot` attributes to their parts so expressive Theme Packs can restyle component geometry in `@layer ui-theme`. `data-slot` names are treated as a tested public theming API contract.

### Accessibility (ARIA), responsiveness, and internationalization

- **First Rule of ARIA (native semantics first, ARIA for state only)**: plugins use native interactive and structural HTML (`<button>`, `<a href>`, `<table>` / `<th scope="col">` / `<caption>`, `<dl>`, `<nav>`, `<section aria-labelledby>`) rather than `<div role="button">` or `<div role="table">`. ARIA attributes express dynamic state and accessible names that HTML lacks natively: `aria-sort` (sortable columns), `aria-expanded` / `aria-controls` (disclosures and expandable tree rows), `aria-pressed` (toggle buttons), `aria-current="page"` (active navigation), `aria-busy` / `aria-live="polite"` (async status and announcements), and `aria-label` or screen-reader-only text for icon-only controls.
- **Composite WAI-ARIA APG widgets belong to the shared UI library**: plugins must not hand-roll focus traps, focus restoration, roving `tabindex`, `aria-activedescendant`, Escape-key stacking, or background `inert` management for dialogs, popovers, dropdown/context menus, tabs, comboboxes, or tooltips. All composite interactive widgets are owned by the shared UI library.
- **Landmark, heading, and keyboard continuity**: `WebApp` owns the top-level `<header>`, `<nav>`, and `<main>` landmarks. Each plugin page renders inside `<main>` (never nesting a second `<main>`), starts its heading hierarchy at `<h1>` without skipping heading levels, preserves visible `:focus-visible` rings (never stripping outlines without a token focus ring), and remains fully keyboard operable.
- **Two-tier accessibility verification**: static TSX accessibility linting catches invalid ARIA attributes, missing accessible names, and non-semantic click handlers at lint time; automated runtime accessibility audits and keyboard-only walks verify rendered pages across color modes and desktop/mobile widths.
- **Container-driven responsiveness, scroll containment, and user preferences**: a plugin UI may render in a full desktop page, a split workbench pane, a dock panel, or a narrow mobile viewport. Layouts adapt through intrinsic flex/grid wrapping and `@container` queries rather than viewport `@media (min-/max-width)` breakpoints, scroll inside their own page frame without causing outer document scrollbars, use relative `rem`/token scales so the user's root text-size preference works uniformly, and honor reduced-motion and `forced-colors` preferences.
- **Internationalization (i18n)**: plugins read the active locale from the host face instead of creating private language toggles or reading `navigator.language` directly. Shared UI library labels come from the host's locale provider; plugin-owned copy lives in plugin-local message catalogs with at least an English fallback, formatted with standard `Intl` APIs and logical CSS properties (`padding-inline`, `margin-inline`, inline-start/end utilities) where directionality applies.

### Stacking, fault isolation, lifecycle cleanup, and trust boundary

- **Stacking (`z-index`) and Escape-layer discipline**: plugins never hardcode arbitrary numeric `z-index` values. Overlay elevation uses only the host's semantic layer scale, strictly below the Rescue Surface and global notifications. Dismissible overlays participate in the shared UI library's Portal and Escape-layer stack rather than attaching raw `window` `Escape` listeners that collide across plugins.
- **Per-plugin error boundary and deterministic unload cleanup**: every runtime plugin contribution (page, dock panel, sidebar section, or layer) mounts inside its own error boundary so a render crash degrades locally with a recovery action and never unmounts the host shell or sibling plugins. Disabling, unloading, or disposing a plugin deterministically tears down timers, abortable requests, event-stream subscriptions, DOM listeners, and the plugin's dynamically mounted `@layer plugin` stylesheets.
- **CSP compliance and in-tree vs. `iframe` trust model**: in-tree import-map plugins execute in the host's origin and JS realm — they are **trusted installed code**, not a security sandbox, yet must still obey host CSP (no dynamic code evaluation, no unsanitized HTML injection, no external CDN script/font loads, and no direct reads/writes to host-private browser storage keys; plugin persistence uses plugin-scoped storage or server APIs). Any untrusted third-party UI or foreign-framework app must run in the **sandboxed `iframe`** tier with explicit `postMessage` channels.

### Zero-codegen types and standard mechanical guardrails

To keep plugin packages and agent authoring skills lightweight and independently distributable:

- **Zero per-plugin CSS type codegen**: plugin development does not require running a per-plugin `.d.ts` generator, maintaining cache directories, or altering TypeScript `rootDirs`. Ambient CSS Module type declarations are emitted directly into the distributed host type bundle for external plugins and inherited cleanly for in-repo plugins — never committed as loose ambient `.d.ts` files inside package source directories.
- **Standard community linters instead of custom parsers**:
  - **CSS linting**: validates every CSS custom property reference against the host token contract, requires design tokens for colors, transition durations, and `z-index`, detects unused class names and class-name typos against co-located components, and disallows `!important`, `:global()`, manual `@layer`, `@import`, bare global type/universal/ID selectors, and viewport width/height `@media` queries (while permitting accessibility media queries such as `prefers-reduced-motion` and `forced-colors`).
  - **TSX linting**: enforces built-in semantic HTML and ARIA rules, forbids deprecated UI framework APIs to reduce major-upgrade friction, and enforces import boundaries blocking deep private UI paths, unexposed headless engines, and direct Tailwind CSS entry imports inside plugin code.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Kernel boot and module addressing

- The frontend composition root assembles all compile-time modules through the module kernel with a no-op resource registry (the frontend tree owns no server-side live resources) and exposes `WebApp`'s root component before mounting.
- Slot keys are addressed by the providing module's name (for example, `"WebAppModule.pages"`), while slot type contracts accompany the provided `@Interface` (mirroring the server's `HttpModule.routes` split).
- Ordering across contributions in a slot is data (`order: number`, ascending), never tree topology.
- `ifaces.json` is generated from source before typecheck, test, dev, and build, and is not committed.
- Decorators remain standard ES decorators without legacy downleveling semantics.

### Page merge, conflict, and persistence semantics

- Compile-time pages populate the table first, sorted by `order`.
- Server-contributed and runtime plugin pages append afterward; any contribution whose `key` or normalized `path` collides with a compile-time page or `/login` is skipped.
- Builtin server contributions resolve their renderer by name from `WebAppModule.pageRenderers` (missing names are skipped); iframe contributions render through `WebApp`'s sandboxed frame page.
- Saved dock layouts remain backward-compatible: unknown panel `kind`s without a contributor are ignored in memory without rewriting persisted layout storage.

### Runtime plugin compilation, peer validation, and stylesheet lifecycle

- The host build emits:
  - shared runtime ESM chunks and the browser import map;
  - a peer-version manifest recording exact runtime versions of every import-map singleton (plus the host's Tailwind major version when utility compilation is enabled);
  - a materialized host type bundle containing declarations for `@prismshadow/penguin-core/kernel`, the shared UI library, the UI framework runtime, and the host face (including emitted ambient CSS Module declarations);
  - a self-contained locked theme/variant prelude and the host's compiled utility candidate manifest.
- Before JIT compiling any runtime plugin's browser entry, the server validates every declared `peerDependencies` range against the host peer-version manifest. On mismatch, compilation is skipped and the plugin is reported in `unsatisfied` with its required vs. host-provided versions.
- During JIT compilation over a plugin's browser source graph:
  - Candidate utility tokens are extracted from the plugin's browser source files and cached by content hash.
  - If the union `candidates(host) ∪ candidates(active plugins)` contains any utility outside `candidates(host)`, the server runs one cached, pure-JS single-pass utility compilation against the host prelude and advertises the resulting content-hashed immutable stylesheet URL in the runtime module manifest. The browser loads the new stylesheet and swaps the active utility `<link>` only after `onload`.
  - Any `*.module.css` imported by the plugin is compiled into a hashed stylesheet wrapped in `@layer plugin` (with the canonical layer-order prelude) plus an ESM class-map module, mounted while the plugin is active and removed on unload.
- Plugin CSS Modules must not author `@layer` manually; the host bundler and server JIT own layer placement uniformly across development, production, and runtime loading.

### Naming and boundary rules

- Internal addressing uses the `WebApp` vocabulary uniformly (`WebAppModule`, `WebApp`, `WebAppModule.pages`) with no legacy `ShellModule` aliases kept for in-memory bundle contracts.
- `PageData.frame` (`"shell" | "bare"`) stays unchanged as a published layout discriminant.
- Module definition files are imported only by the composition root; base layers import no feature internals; cross-feature edges are ratcheted monotonically downward by static boundary tests.
- All frontend state and UI code follow strict separation: transport/API, pure state logic, thin framework hooks, and semantic presentational views.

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

> Every in-tree Web UI plugin declares host-provided import-map singletons (UI framework runtime, host face, shared UI library, `@prismshadow/penguin-core/kernel`) in `peerDependencies`, and the host intercepts any semver mismatch against its published peer-version manifest into `unsatisfied` prior to JIT compilation and browser loading.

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

Hand-rolling `<div role="button">` controls, ad-hoc focus traps, raw `window` Escape listeners, or arbitrary numeric `z-index` values breaks screen-reader navigation, causes cross-plugin overlay collisions, and can obscure or hijack the rescue surface.

### Plugin failures and lifecycles are isolated; untrusted UI runs in a sandboxed iframe

> Every runtime plugin UI contribution mounts behind a per-plugin error boundary with deterministic resource and stylesheet teardown on unload, obeys host CSP and plugin-scoped storage boundaries, and uses sandboxed `iframe` hosting whenever untrusted execution isolation is required.

Without per-plugin render boundaries and unload cleanup, one crashing or disabled plugin can white-screen the app or leak background polling and stale CSS rules; conflating in-tree import-map plugins with a security sandbox creates false isolation guarantees.

## Drawbacks
[drawbacks]: #drawbacks

- **Fixed entry-chunk overhead**: bundling the module kernel and schema validator into the frontend entry adds a fixed, non-tree-shakeable size cost in exchange for whole-tree validation before first render.
- **Host Tailwind version coupling for utility-using plugins**: plugins that opt into recommended Tailwind utilities couple to the host's Tailwind major version and locked `@theme` token vocabulary (parallel to sharing `react` via import map). Plugins that need full independence from Tailwind major upgrades can opt into scoped CSS Modules (`@layer plugin`) and semantic design tokens instead.
- **Server-side unified utility rebuild on new plugin candidates**: installing or enabling a runtime plugin that introduces utility classes absent from the host triggers one cached, pure-JS utility compile pass and swaps the active utility stylesheet.
- **No TypeScript CLI typo check on CSS Module keys**: omitting per-plugin CSS `.d.ts` codegen means the TypeScript compiler treats CSS Module imports via an ambient wildcard declaration; class-name typos are caught statically by co-located CSS unused-class linting and tests.
- **Public stability burden on `data-slot` names**: shifting expressive theming from component-level CSS variables to `data-slot` selectors makes `data-slot` attribute names a versioned public contract that must be guarded against accidental renames.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Reusing PRFC-0001 instead of a bespoke frontend DI container**: the frontend faces the exact same cross-compilation interface validation problem as the server once external plugins contribute web halves; reusing `ifaces.json` and kernel booting avoids maintaining two incompatible module systems.
- **Single host-merged `@layer utilities` + optional `@layer plugin` CSS Modules vs. per-plugin Tailwind compilation**: empirically verified in headless Chromium, compiling a separate Tailwind sheet per plugin (even inside `@layer plugin`) corrupts host/plugin shorthand-longhand pairs (`.p-4` overriding `.px-3`), causes non-deterministic async load-order races, breaks Portals when ancestor scoping is added, and drifts theme spacing variables. Merging candidates into one pure-JS single-pass compilation (requiring no native scanner bindings) preserves single-idiom Tailwind ergonomics for humans and AI without UB, while keeping `@layer plugin` CSS Modules open for plugins that want zero Tailwind coupling.
- **Mandatory `peerDependencies` + peer-manifest gate vs. best-effort development-dependency loading**: relying only on type-checking or runtime errors during a `react@19` to `react@20` upgrade yields unpredictable partial failures and opaque diagnostics. Enforcing `peerDependencies` with a pre-compile semver gate (while exempting host-provided peers from package-manager installation) makes major-version incompatibility explicit, safe, and immediately actionable for both plugin authors and local recompilation.
- **Two-layer theming (semantic tokens + `data-slot`) vs. component-level CSS tokens**: enumerating per-component size and padding variables causes combinatorial API bloat and still cannot express structural theme overrides (such as custom borders or shapes). Keeping a small semantic token set plus stable `data-slot` hooks in `@layer ui-theme` keeps the contract learnable in one rule.
- **Industry-standard domain subpaths (`/chat`) vs. strict multi-consumer gating**: excluding widely recognized patterns (such as tool-call cards, approvals, or model selectors) until a second caller appears forces every future plugin to build inconsistent clones; grouping recognized domain patterns under explicit subpaths keeps core primitives lean while preventing fragmentation.
- **Standard community linters vs. custom linter scripts**: hand-written regex/AST scripts drift and duplicate community tooling. Composing standard CSS and TSX linters with runtime accessibility audits enforces token usage, isolation, dead-class detection, accessibility, deprecated-API checks, and import boundaries with zero custom parser maintenance.

## Prior art
[prior-art]: #prior-art

- **[PRFC-0001](PRFC-0001-module.md) "Module"** and **[PRFC-0024](PRFC-0024-cli-modules.md) "CLI Modules"**: establish the same two-half contribution model (static manifest data + bound code), the `@prismshadow/penguin-core/kernel` module runtime, and process-ownership boundaries on the server and CLI.
- **[PRFC-0014](PRFC-0014-workflow.md) "Workflow"**: introduced the first server-to-web slot (`WebModule.sessionTabs`) folded via `/api/contributions`.
- **W3C CSS Cascading and Inheritance Level 5 (`@layer`)**, **WAI-ARIA 1.2**, **WAI-ARIA APG**, and **WCAG 2.2**: provide the native cascade isolation and semantic accessibility standards used here.
- **shadcn/ui** and **AI SDK Elements**: establish widely recognized component anatomies, domain subpaths, and `data-slot` theming conventions that coding agents produce accurately on first attempt.

### Authoritative references

| Source | Category | Scope in this RFC |
| --- | --- | --- |
| [PRFC-0001: Module](PRFC-0001-module.md) (`@prismshadow/penguin-core/kernel`) | Internal PRFC | Kernel module tree, decorators (`@Module`, `@Interface`, `@Component`, `@Bind`, `@Use`), and `ifaces.json` validation |
| [PRFC-0003: Plugin](PRFC-0003-plugin.md) | Internal PRFC | Plugin packaging, distribution, installation, and runtime lifecycle |
| [PRFC-0014: Workflow](PRFC-0014-workflow.md) | Internal PRFC | Server-to-web slot folding via `GET /api/contributions` |
| [PRFC-0022: RFC Invariant](PRFC-0022-rfc-invariant.md) | Internal PRFC | Architectural invariant specification discipline |
| [PRFC-0024: CLI Modules](PRFC-0024-cli-modules.md) | Internal PRFC | Sibling two-half module architecture for the CLI |
| [W3C CSS Cascading and Inheritance Level 5](https://www.w3.org/TR/css-cascade-5/) | W3C Standard | `@layer` cascade ordering (`theme..ui-font`) and conflict resolution |
| [W3C CSS Properties and Values API Level 1](https://www.w3.org/TR/css-properties-values-api-1/) | W3C Standard | Global document scope of `@property` declarations |
| [W3C CSS Containment Module Level 3](https://www.w3.org/TR/css-contain-3/) | W3C Standard | Container queries (`@container`) for slot-adaptive layouts |
| [W3C CSS Logical Properties and Values Level 1](https://www.w3.org/TR/css-logical-1/) | W3C Standard | Direction-agnostic spacing (`padding-inline`, `margin-inline`) |
| [WHATWG HTML Standard: Import Maps](https://html.spec.whatwg.org/multipage/webappapis.html#import-maps) | WHATWG Standard | Native browser module resolution for shared host singletons |
| [W3C Content Security Policy Level 3](https://www.w3.org/TR/CSP3/) | W3C Standard | Script, style, and resource execution constraints in the host document |
| [W3C WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/) | W3C Standard | Normative ARIA roles, states, and properties |
| [W3C WAI-ARIA Authoring Practices Guide (APG)](https://www.w3.org/WAI/ARIA/apg/) | W3C Standard | Keyboard interaction and focus patterns for composite widgets |
| [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/) | W3C Standard | Baseline accessibility conformance criteria |
| [ECMA-402 Internationalization API](https://tc39.es/ecma402/) | ECMA Standard | Locale-aware number and date/time formatting (`Intl`) |
| [React](https://react.dev/) | Ecosystem Spec | Shared in-tree UI runtime and `peerDependencies` major-version boundary |
| [Tailwind CSS](https://tailwindcss.com/docs) | Ecosystem Spec | Recommended utility-first styling model (`@theme`, unified `@layer utilities`) |
| [CSS Modules](https://github.com/css-modules/css-modules) | Ecosystem Spec | Optional locally scoped stylesheet modules (`@layer plugin`) |
| [Stylelint](https://stylelint.io) | Ecosystem Tool | Authoritative CSS static analysis and token/isolation linting |
| [css-modules-kit](https://github.com/mizdra/css-modules-kit) | Ecosystem Tool | Authoritative CSS Modules static analysis and unused/typo class checking |
| [Oxlint](https://oxc.rs/docs/guide/usage/linter) | Ecosystem Tool | Authoritative JS/TSX static analysis, accessibility, and import-boundary linting |
| [shadcn/ui](https://ui.shadcn.com/docs) | Ecosystem Convention | `data-slot` theming convention and composable component anatomy |
| [AI SDK Elements](https://elements.ai-sdk.dev/) | Ecosystem Convention | Recognized AI/chat domain component patterns |

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Development-server candidate sync for runtime plugins**: in production, the host's utility candidate manifest and locked theme prelude are emitted at build time; wiring an equivalent zero-drift mechanism when testing runtime plugins against a live development server remains to be finalized.
- **Runtime plugin CSS Modules JIT, unified utility rebuild, and peer-manifest gating implementation**: completing server-side `.module.css` compilation (scoping, `@layer plugin` wrapping, and `<link>` mount/unmount lifecycle), unified utility rebuilding, and pre-compile `peerDependencies` gating in the runtime plugin compiler and installer.
- **Cross-browser command palette shortcut**: `Mod+Shift+P` may be intercepted first by some browsers; user rebinding exists, and whether the default shortcut should change remains open.
- **Kernel boundary linting for `@Use()` surface bloat**: static checks preventing fat interfaces or unused injected dependencies are module-kernel-specific and outside standard CSS/TSX linters.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Richer page-table contributions**: hierarchical nav indentation, per-page file renderers, and server-driven page removal reusing the same merge and precedence rules.
- **Server data contributions beyond pages**: sidebar sections, badges, and dock panels arriving purely as server data where no custom client code is needed.
- **Shared data-fetching context on the import map**: exposing a single host-managed client query cache alongside the UI framework runtime on the shared import map — covered by the same `peerDependencies` contract — so plugins share cache invalidation and background refresh with host pages.
- **Automated agent-assisted plugin upgrade on major host bumps**: using structured `unsatisfied` peer-mismatch diagnostics plus JIT type-check errors to let a local coding agent upgrade `peerDependencies`, migrate deprecated framework or styling usage, and recompile user-installed source plugins in one guided step.

## Changes

### v1.0.0

- Initial version defining the frontend kernel module tree (`WebAppModule`, slots, unified page table, rescue surface), three-tier plugin UI hosting (shipped, runtime import-map, and sandboxed iframe), mandatory `peerDependencies` + peer-manifest fail-fast interception for React and other host major upgrades, cascade-isolated styling (recommended single host-merged `@layer utilities` Tailwind sheet plus optional scoped CSS Modules in `@layer plugin`, strictly banning per-plugin Tailwind sheets), Semantic-First HTML with ARIA/accessibility, container responsiveness, i18n, and two-layer `tokens` + `data-slot` theming, stacking/error-boundary/unload/CSP trust boundaries, zero-codegen host type distribution, and standard mechanical guardrails.
