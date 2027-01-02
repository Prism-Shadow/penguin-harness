# PRFC-0010 UI Modules

[中文版](PRFC-0010-ui-modules.zh.md)

- Feature Name: `ui-modules`
- Start Date: 2026-10-13
- Category: PRFC-0001
- Related: [PRFC-0001](PRFC-0001-module.md), [PRFC-0003](PRFC-0003-plugin.md), [PRFC-0014](PRFC-0014-workflow.md), [PRFC-0022](PRFC-0022-rfc-invariant.md)

## Summary
[summary]: #summary

The Web App frontend is a **kernel module tree** built on the same module mechanism as the server ([PRFC-0001](PRFC-0001-module.md)): the same `@Interface`, `@Component`, and `@Module` decorators, the same generated `ifaces.json` signature table, and the same boot discipline that validates each assembled tree before its components mount. Following the **"everything is a plugin"** principle, built-in domains, shipped plugins, and runtime external plugins contribute UI symmetrically through named slots and a narrow host face rather than importing host internals or breaking stylesheet isolation.

This PRFC settles ten durable architectural boundaries:

1. **Two-phase kernel boot.** The static composition root validates and boots once before the first UI render with no network I/O; runtime plugin modules validate and boot against a narrow runtime bridge before any runtime contribution mounts.
2. **The composition module is named `WebApp`.** `WebAppModule` owns layout framing, routing, and the unified page table (`WebAppModule.pages`), eliminating naming collisions with terminal shells, host shells, and UI layout primitives.
3. **Feature UI arrives through named slots; the base imports no feature.** Session providers, global layers, builtin page renderers, user-event handlers, sidebar sections/modes/badges, dock panels, and chat session tabs are all slot contributions; cross-feature dependencies cross interfaces only.
4. **Symmetric plugin page table with pattern-overlap protection.** Only kernel authentication and rescue endpoints (`/login`, `?safe`) are permanently reserved; all other pages are equal plugin contributions wrapped uniformly by `WebApp`'s route auth guard, with pattern-level overlap detection preventing accidental or unauthorized subpath shadowing.
5. **The rescue surface lives permanently outside the composition root.** Safe mode (`?safe`) activates before any runtime plugin module imports execute, and the command palette and boot-failure fallback mount outside the router error boundary so a broken page or failed module tree can never remove the recovery path.
6. **Three-tier plugin UI hosting with pre-compiled ESM distribution.** Shipped plugins compile alongside the host; runtime external plugins distribute **pre-compiled browser ESM** (private dependencies bundled, host singletons left as bare import-map specifiers, static `ifaces.json` and peer/style metadata attached) for zero-JIT hot-path loading, with local/dev source compilation producing the same artifact format; untrusted or foreign-framework UIs run in sandboxed `iframe` pages.
7. **Host Peer Contract (`peerDependencies`) with fail-fast major-version interception.** Shared host singletons (mapped from import-map subpaths back to their owning npm packages) must be declared in `peerDependencies` (never bundled, never dev-only), checked bidirectionally against the host's full-SemVer peer manifest prior to loading so major upgrades (such as `react@19` to `react@20`) are intercepted cleanly and fixed via plugin update or local rebuild.
8. **Cascade-isolated styling: recommended unified Tailwind utilities plus optional scoped CSS Modules.** Tailwind utilities locked to host design tokens are the **recommended** styling convention — compiled in **one deterministic pass** from the union of host and active plugin candidates (never separate per-plugin Tailwind sheets). Tailwind is **not mandatory**: plugins may independently author scoped CSS Modules or namespace-prefixed third-party CSS wrapped into `@layer plugin`, strictly below Theme Packs for competing normal declarations, with zero per-plugin CSS type codegen.
9. **Semantic-First HTML, surface-scoped ARIA & accessibility contract, and two-layer theming (`tokens` + `data-slot`).** Plugin UIs pair native Semantic HTML with closed-role shared UI components (grouped by domain subpath, never CSS-as-Props or thin layout wrappers), delegate composite WAI-ARIA APG widgets and Escape-layer stacking to the shared UI library, adapt to slot containers, locale, and user motion/text-size preferences, and pass static and manual/automated accessibility checks.
10. **Atomic snapshot activation, honest fault isolation, and enforceable `iframe` sandboxing.** Runtime code, routes, plugin CSS, and merged utilities activate as one versioned generation (discarding stale completions); render errors stay behind per-plugin error boundaries while load failures isolate per module; and untrusted UIs run inside opaque-origin sandboxed `iframe`s with per-frame `postMessage` validation.

## Motivation
[motivation]: #motivation

Before modularizing the frontend, the Web App accumulated six structural failures:

- **Adding a page or feature required editing the host base.** The router imported every feature page directly; sidebar navigation looked up titles and icons in host tables; global providers, overlays, and server event dispatchers named features directly, making it impossible to extract features into plugins.
- **Cross-feature coupling via internal imports.** Features imported one another's internal files directly, turning core views into multi-thousand-line tangles with cyclic dependencies.
- **Vocabulary collision.** Naming the composition module "shell" collided with the terminal page, desktop/server host shells, and UI layout primitives.
- **Monolithic CSS coupling and per-plugin utility cascade breakage.** Even after plugin JavaScript became dynamically loadable via import maps, styling remained tied to a single host stylesheet with static source globs across the repository. Conversely, naively compiling a separate Tailwind stylesheet per plugin into `<style>` tags or `@layer plugin` breaks Tailwind's global shorthand-before-longhand ordering under W3C CSS Cascade rules (cross-plugin/host clobbering, load-order races, broken portals under ancestor scoping, and root theme token drift).
- **Unchecked host runtime ABI upgrades and heavy server-side JIT.** Declaring `react` only as a development dependency without a runtime peer check leaves external plugins silently exposed across major upgrades (`react@19` to `react@20`), while running full TypeScript compilation on the server for every installed registry plugin adds unnecessary CPU and memory overhead on constrained hosts.
- **High friction and poor AI/skill ergonomics.** Hand-rolling custom style linters, per-plugin CSS type code generators, bloated component-level CSS variable APIs, or JSX style-prop proxies slowed both humans and coding agents and made plugin authoring skills difficult to distribute.

Extending [PRFC-0001](PRFC-0001-module.md) across the module graph, package format, host peer ABI contract, and styling/UI contract lets a plugin contribute server behavior and frontend UI as one coherent, independently verifiable unit.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Two-phase kernel boot and named slots

Frontend modules boot in two distinct phases under [PRFC-0001](PRFC-0001-module.md):

1. **Static boot (before first render)**: a single composition root lists `WebAppModule`, built-in domain modules, and shipped plugin modules. Boot validates every `@Use` dependency and slot contribution against `ifaces.json` with zero network I/O before mounting the UI runtime.
2. **Runtime boot (before runtime contributions mount)**: dynamically loaded external plugin modules validate and boot against a narrow runtime `WebAppModule` bridge — exposing only the explicitly published runtime slots (routed pages, global layers, and module gates) and host-face interfaces, never allowing a runtime contributor to depend back on the real `WebApp` root and form a code-slot cycle. When folding package-published `ifaces.json` tables into the host table, host signature definitions take precedence on collision (mirroring [PRFC-0024](PRFC-0024-cli-modules.md)).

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
- **`DockModule.panels`** and **`ChatModule.sessionTabs`**: resident dock panels whose background polling is gated by an `active` prop, and chat session tab strips projecting Agent-scoped `WebModule.sessionTabs` data ([PRFC-0014](PRFC-0014-workflow.md)) for the active Agent.
- **Interfaces**: shared capabilities such as row actions or chat drafts cross declared `@Interface` contracts, never direct file imports.

### Symmetric plugin page table and rescue surface

Because **everything is a plugin**, built-in domain pages and external plugin pages enter the same unified page table on equal footing:

- **Kernel-reserved core routes**: only minimal kernel authentication and recovery endpoints (`/login` and `?safe`) are permanently reserved and cannot be shadowed by any plugin.
- **Uniform route-level auth enforcement**: `WebApp` wraps every non-public page uniformly in its declared `auth` / `admin` guard (backed by server-side API authorization); route matching priority never serves as a security boundary.
- **Pattern-overlap conflict resolution (not bare string equality)**: route registration checks **pattern and prefix overlap** (for example, `/sessions/:id` vs. `/sessions/admin`) in addition to key collisions. Only a plugin explicitly configured with a replacement relationship (`replaces`) may take over an existing plugin's routes; otherwise, deterministic precedence keeps the first-registered owner, skips the conflicting route, and records a structured diagnostic. The host catch-all fallback runs only after all resolved routes fail to match.
- **Dynamic contribution lifecycle**: server contributions (`GET /api/contributions`) and runtime plugin snapshots load per signed-in user, refresh on contribution-change or resync events, discard stale completions on user switch, and clear on sign-out. While the initial fetch is pending, the catch-all fallback route waits so direct navigation to a contributed URL is not bounced. On fetch failure, the table keeps the last valid snapshot (or static baseline) without blocking the app — no dynamic contribution is load-bearing.
- `PageData.frame` (`"shell" | "bare"`) remains a published layout discriminant ("with or without the app chrome"), distinct from module naming.

The **rescue surface** (safe-mode trigger, command palette, and boot-failure fallback root) stays permanently outside the composition root and router error boundary. Entering safe mode via `?safe` (persisted per tab in `sessionStorage`) activates **before any runtime plugin module imports execute**, disabling and clearing dynamic contributions and rejecting stale in-flight responses — guaranteeing keyboard- and URL-reachable recovery even if a plugin fails during module evaluation or a top-layer modal or `iframe` traps focus.

### Three-tier plugin UI hosting and pre-compiled ESM package format

Plugin web UIs run behind a single narrow **host face** in three hosting tiers:

1. **Shipped plugins** export a web entry compiled alongside the host and registered as children of the static composition root. They import only the host face, the shared UI library, `react`, and `@prismshadow/penguin-core/kernel`.
2. **Runtime external plugins (in-tree)** distribute a **canonical pre-compiled browser ESM package format** (inspired by Angular Package Format) so production servers avoid running full TypeScript JIT compilation on the hot path:
   - **Pre-compiled browser-runnable ESM**: JSX and standard ES decorators are lowered at publish/build time; private third-party dependencies are bundled into the plugin's ESM; all host singletons (`react`, `react/jsx-runtime`, `react-dom`, `@prismshadow/penguin-core/kernel`, host face, shared UI library) remain external bare specifiers resolved natively by `<script type="importmap">`.
   - **Static package metadata**: each published package ships `peerDependencies`, `ifaces.json` ([PRFC-0003](PRFC-0003-plugin.md)), optional pre-hashed CSS Modules ready for `@layer plugin`, and an optional pre-extracted Tailwind utility candidate manifest.
   - **Fast server admission**: on load, the server validates `peerDependencies`, `ifaces.json`, and bare-import specifiers against the import-map allowlist in milliseconds with zero TypeScript compiler overhead, then serves the ESM assets statically.
   - **Local source / development compilation**: during local development or when a user/agent patches a local source plugin after a host upgrade, the build toolchain (or optional dev-mode compilation path) compiles TS/TSX source into the exact same canonical pre-compiled ESM + metadata format.
   - **Per-plugin isolation**: any plugin failing peer validation, import validation, module evaluation, or kernel validation is attributed individually and isolated into `unsatisfied` without affecting healthy siblings or the host app. Rejecting or unloading a plugin's browser UI isolates **only the browser half** and does not automatically tear down its server feature.
3. **Sandboxed `iframe` pages** host untrusted third-party UIs, non-React frameworks, or plugins requiring long-term version freeze across host major upgrades.

Headless interactive UI engines (such as ARIA widget primitives) remain encapsulated inside the shared UI library and are never exposed directly on the shared import map, allowing the host to upgrade or swap underlying widget engines without breaking plugins.

### Host Peer Contract and React major-version lifecycle

Every in-tree Web UI plugin shares the host's single React fiber tree, hook dispatcher, renderer (`react` + `react-dom`), and Context through the browser import map. Two React major versions cannot coexist in the same tree. Therefore:

- **Explicit package-to-subpath mapping**: the host defines a fixed mapping from allowed import-map bare specifiers — including compiler-injected subpaths such as `react/jsx-runtime` (owned by `react`) and `@prismshadow/penguin-core/kernel` (owned by `@prismshadow/penguin-core`) — to their owning npm packages. React and its renderer (`react` and `react-dom`) share one coordinated host resolution.
- **Bidirectional `peerDependencies` enforcement**:
  - Every in-tree Web UI plugin MUST declare all required host-provided singleton packages in `peerDependencies` (never bundled in `dependencies` or `bundledDependencies`, and never omitted by declaring only in `devDependencies`). **Missing a required browser peer is intercepted** just like a version mismatch.
  - The browser peer gate checks **only packages owned by the host's browser peer manifest** (ignoring non-host server peers so server-side dependencies are never falsely rejected).
  - The plugin installer's dependency classifier exempts **browser host-provided peers** from triggering package-manager downloads, preserving fast direct installs and preventing duplicate copies of React inside plugin directories.
- **Full-SemVer peer manifest and independent styling contract**:
  - The host publishes a peer manifest recording **full SemVer** versions of every import-map singleton and, when utility compilation is enabled, the full Tailwind compiler SemVer alongside a distinct host design-token/variant contract version.
  - Plugins opting into Tailwind utility classes declare `tailwindcss` in `peerDependencies` (and target the host token contract); plugins written strictly in CSS Modules and semantic design tokens omit `tailwindcss` and remain unaffected by Tailwind major upgrades.
- **Fail-fast interception and recovery on `react@19` to `react@20` (and other host major upgrades)**:
  1. **Pre-load semver gate**: before loading or compiling a plugin's browser entry (and during installation, version selection, and static vetting), the host validates required `peerDependencies` against its full-SemVer peer manifest under standard npm semver semantics. A plugin requiring `react@^19.0.0` on a `react@20.0.0` host is **immediately intercepted** into `unsatisfied` with a structured diagnostic naming the required vs. host-provided versions — never silently loaded with mismatched ABI.
  2. **Recovery paths**: either the **plugin author publishes a compatible pre-compiled release** (which version selection picks automatically within package pins and server compatibility constraints per [PRFC-0003](PRFC-0003-plugin.md)), or the **user / coding agent updates `peerDependencies`, fixes breaking API calls in local source, and rebuilds the canonical ESM artifact** against the host's distributed type declarations (with open browser tabs reloading when the host generation changes).
- **Minimizing upgrade blast radius**: plugins should keep business logic in pure framework-free TypeScript modules (MVVM separation) and forbid deprecated React APIs via static linting.

### Cascade-isolated styling: recommended unified Tailwind + optional scoped CSS Modules

Styling ownership is enforced by W3C CSS Cascade Layers in one canonical order declared **before any `@import` or rule opens a participating layer**:

```css
@layer theme, base, components, plugin, utilities, ui-base, ui-theme, ui-accent, ui-font;
```

- **Host stylesheet split (static shell + single dynamic utility sheet)**:
  - **Static host shell stylesheet (never recompiled for plugins)**: opens with the canonical `@layer` order declaration before any import, then loads `@layer theme` (locked semantic design tokens with raw default color palettes disabled), `@layer base` (preflight), `@layer components` (shared UI library base stylesheets), and `@layer ui-base..ui-font` (Theme Packs and user preferences).
  - **Single host-managed utility sheet (`@layer utilities` + candidate-dependent globals)**: compiled in **one deterministic pass** from the complete union of variant-qualified utility candidates across host sources, shared UI, shipped plugins, and active runtime plugin candidate manifests (including explicitly declared dynamic classes) against the host's effective locked `@theme` and custom variants (such as selector-based `dark`). This single compiled sheet owns `@layer utilities` together with any candidate-dependent `@keyframes`, `@property` registrations, and on-demand theme variable declarations so the generated output and static shell never diverge. When active runtime plugins add no candidates outside the host set, the prebuilt static utility sheet is served with zero server work.
- **Tailwind utilities are *recommended*, not mandatory**:
  - Using host-locked Tailwind utilities gives host pages, shared UI components, and plugins one consistent authoring idiom with high first-guess accuracy for both humans and AI agents.
  - **Per-plugin standalone Tailwind compilation is strictly forbidden**: emitting separate per-plugin Tailwind `<style>` sheets (whether into `@layer utilities` or `@layer plugin`) breaks Tailwind's global shorthand-before-longhand ordering and causes cross-plugin/host style corruption and load-order races.
- **Independent CSS Modules and prefixed third-party CSS in `@layer plugin`**:
  - Plugins that prefer not to couple to Tailwind — or that need custom grids, `@keyframes`, pseudo-elements, or third-party widget stylesheets — can independently author scoped CSS Modules (`*.module.css`) or namespace-prefixed CSS.
  - Both build-time bundling and runtime admission hash CSS Module class names (guaranteeing disjoint selector sets and Portal compatibility) and wrap rules into `@layer plugin` with the canonical layer-order prelude.
  - Because `components < plugin < utilities < ui-base..ui-font`, scoped CSS Modules in `@layer plugin` cleanly override shared component defaults, can be adjusted by element-level utilities when mixed on the same element, never clash across plugins, and yield to Theme Packs.
- **Unified CSS admission policy (protecting Theme Pack supremacy)**:
  - Theme Pack precedence applies to **competing normal declarations in the host document**. Because `!important` reverses cascade layer order and inline/unlayered rules bypass layers, one unified admission policy across plugin CSS Modules, third-party CSS, and utility candidates forbids: `!important` (including Tailwind important modifiers), unlayered rules, inline overrides of host theme tokens, arbitrary utility properties overriding `--ui-*` tokens, and plugin-authored global `@property` registrations.

### Atomic snapshot activation and generation consistency

Runtime plugin code, routes, plugin `@layer plugin` stylesheets, and the merged utility stylesheet activate as **one versioned generation snapshot**:

- **Stage before publish**: a new generation's plugin stylesheets and merged utility sheet must finish loading before its routes and components are exposed to the router and DOM (preventing unstyled flashes and mixed-version renders).
- **Discard stale completions**: any stylesheet load or manifest fetch completing after sign-out, safe-mode activation, user switch, or a newer generation is ignored.
- **Failure fallback**: if utility compilation or stylesheet loading fails, the browser retains the previous healthy snapshot (or static host baseline) and surfaces a diagnostic rather than partially mounting unstyled plugins.
- **Reload boundary**: if the server reports a host-generation change (including a host React, theme-contract, or compiler-contract upgrade that breaks compatibility with the currently loaded page), incompatible runtime activation defers until page reload rather than mixing incompatible host and plugin generations in one open tab.

### Semantic-First HTML, UI library boundaries, and two-layer theming

- **Native Semantic HTML carries document and interaction semantics**: `<table>`, `<thead>`, `<th scope="col" aria-sort>`, `<tbody>`, `<tfoot>`, `<dl>`/`<dt>`/`<dd>`, `<code>`, `<strong>`, and native `<button>` elements.
- **No CSS-as-Props and no thin layout wrappers**: shared UI components expose closed semantic roles and accessibility contracts rather than arbitrary CSS property proxies (`weight`, `mono`, `tabular`, `truncate`, `shrink`) or thin flex wrappers (`Stack`, `Inline`, `VisuallyHidden`). Layout uses Tailwind utilities or co-located scoped CSS Modules.
- **Shared UI library inclusion criterion**: recurring interaction patterns and recognized industry-standard patterns (such as tool-call cards, approvals, plans, model selectors, and context-usage displays) belong in the shared UI library, organized under domain subpaths (such as `/chat`) separate from core primitives so plugins do not reinvent inconsistent versions. Bespoke single-page layouts remain in their owning feature or plugin.
- **Two-layer Theme Contract (minimal semantic tokens + `data-slot`)**:
  - **Layer 1 (semantic tokens)**: a compact set of semantic custom properties covering color, radius, typography, elevation/shadow, and spacing/density scale — avoiding proliferation of per-component size and padding tokens.
  - **Layer 2 (`data-slot` hooks in `@layer ui-theme`)**: shared UI components attach stable, uniformly named `data-slot` attributes to their parts so expressive Theme Packs can restyle component geometry in `@layer ui-theme`. `data-slot` names are treated as a tested public theming API contract.

### Accessibility (ARIA), responsiveness, and internationalization

- **First Rule of ARIA (native semantics first, ARIA for state only)**: plugins use native interactive and structural HTML (`<button>`, `<a href>`, `<table>` / `<th scope="col">` / `<caption>`, `<dl>`, `<nav>`, `<section aria-labelledby>`) rather than `<div role="button">` or `<div role="table">`. ARIA attributes express dynamic state and accessible names that HTML lacks natively: `aria-sort`, `aria-expanded` / `aria-controls`, `aria-pressed`, `aria-current="page"`, `aria-busy` / `aria-live="polite"`, and `aria-label` or screen-reader-only text for icon-only controls.
- **Composite WAI-ARIA APG widgets belong to the shared UI library**: plugins must not hand-roll focus traps, focus restoration, roving `tabindex`, `aria-activedescendant`, Escape-key stacking, or background `inert` management for dialogs, popovers, dropdown/context menus, tabs, comboboxes, or tooltips. All composite interactive widgets are owned by the shared UI library.
- **Surface-scoped landmarks, headings, and keyboard continuity**:
  - `frame: "shell"` pages render inside `WebApp`'s single `<main>` landmark (never nesting a second `<main>`) and start their page heading hierarchy at `<h1>` without skipping heading levels;
  - `frame: "bare"` pages own their own `<main>` and `<h1>`;
  - dock panels, sidebar sections, and Portals use their respective region/complementary/dialog semantics rather than introducing duplicate `<main>` or `<h1>` landmarks.
  - All interactive controls preserve visible `:focus-visible` rings (never stripping outlines without a token focus ring) and remain keyboard operable.
- **Layered accessibility verification**: static TSX linting catches invalid ARIA attributes, missing accessible names, and non-semantic click handlers; automated runtime audits catch structural regressions; and manual keyboard and screen-reader walks verify focus flow and landmark behavior across color modes and viewports.
- **Container-driven responsiveness, scroll containment, and user preferences**: host slot frames establish CSS container-query contexts (with intrinsic flex/grid wrapping required as a fallback) so plugin UIs adapt seamlessly across desktop pages, split workbench panes, dock panels, and narrow mobile viewports without viewport `@media (min-/max-width)` breakpoints. Content scrolls inside its own page frame without triggering outer document scrollbars, uses relative `rem`/token scales to honor the user's root text-size preference, and respects reduced-motion and `forced-colors` preferences.
- **Internationalization (i18n)**: plugins read the active locale from the host face instead of creating private language toggles or reading `navigator.language` directly. Shared UI library labels come from the host's locale provider; plugin-owned copy lives in plugin-local message catalogs with at least an English fallback, formatted with standard `Intl` APIs and logical CSS properties (`padding-inline`, `margin-inline`, inline-start/end utilities) where directionality applies.

### Stacking, honest fault isolation, lifecycle cleanup, and `iframe` trust boundary

- **Stacking (`z-index`) and Escape-layer discipline**: plugins never hardcode arbitrary numeric `z-index` values. Overlay elevation uses only the host's semantic layer scale, strictly below the Rescue Surface and global notifications. Dismissible overlays participate in the shared UI library's Portal and Escape-layer stack rather than attaching raw `window` `Escape` listeners that collide across plugins.
- **Honest fault isolation and managed-resource cleanup**:
  - Every runtime plugin contribution mounts inside its own error boundary to isolate **render-phase failures** locally with a recovery action without unmounting the host shell or sibling plugins.
  - Module evaluation, setup, and kernel-validation failures are caught and attributed **per plugin** during loading so one broken module never marks healthy siblings `unsatisfied`.
  - Disabling, unloading, or disposing a plugin deterministically tears down **host-managed resources** (kernel subscriptions, registered slot contributions, event-stream handlers, and dynamically mounted `@layer plugin` stylesheets). Because browsers cannot unload already-evaluated ESM modules or arbitrary unmanaged side effects from a live JS realm, full memory/realm reclamation requires a page reload.
- **Same-realm cooperation vs. enforceable `iframe` sandboxing**:
  - In-tree import-map plugins execute in the host's origin and JS realm with host authority — they are **trusted installed code**, not a security sandbox. Host CSP (no dynamic code evaluation, no unsanitized HTML injection, no external CDN script/font loads) and plugin-scoped storage conventions are cooperation discipline for trusted plugins, not an isolation barrier against malicious code.
  - Untrusted third-party UIs and foreign-framework apps MUST run in the **sandboxed `iframe`** tier: framed with least-privilege `sandbox` attributes (opaque origin by default unless explicitly granted), authenticated via per-frame `postMessage` capability channels bound to the frame instance, and isolated from host CSS and landmarks (host theme tokens and locale cross explicitly over the frame bridge; the iframe owns its own document accessibility).

### Zero-codegen types and standard mechanical guardrails

To keep plugin packages and agent authoring skills lightweight and independently distributable:

- **Zero per-plugin CSS type codegen**: plugin development does not require running a per-plugin `.d.ts` generator, maintaining cache directories, or altering TypeScript `rootDirs`. Ambient CSS Module type declarations are emitted directly into the distributed host type bundle for external plugins and inherited cleanly for in-repo plugins — never committed as loose ambient `.d.ts` files inside package source directories.
- **Standard community linters instead of custom parsers**:
  - **CSS linting**: validates CSS custom property references against the host token contract, requires design tokens for colors, transition durations, and `z-index`, detects unused class names and class-name typos against co-located components, and enforces the CSS admission ban (`!important`, `:global()`, manual `@layer`, `@import`, `@property`, bare global selectors, and viewport width/height `@media` queries, while permitting accessibility media queries such as `prefers-reduced-motion` and `forced-colors`).
  - **TSX linting**: enforces semantic HTML and ARIA rules, forbids deprecated UI framework APIs to reduce major-upgrade friction, and enforces import boundaries blocking deep private UI paths, unexposed headless engines, and direct Tailwind CSS entry imports inside plugin code.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Kernel boot and module addressing

- The static frontend composition root assembles all compile-time modules through `@prismshadow/penguin-core/kernel` with a no-op resource registry (the frontend tree owns no server-side live resources) and exposes `WebApp`'s root component before first render.
- Runtime external plugin modules validate and boot against a dedicated runtime `WebAppModule` bridge exposing only published runtime slots (`pages`, `layers`, and module gates) and host-face interfaces; host `ifaces.json` definitions take precedence over package-published definitions on collision.
- Slot keys are addressed by the providing module's name (for example, `"WebAppModule.pages"`), while slot type contracts accompany the provided `@Interface` (mirroring the server's `HttpModule.routes` split).
- Ordering across contributions in a slot is data (`order: number`, ascending), never tree topology.
- `ifaces.json` is generated from source before typecheck, test, dev, and build, and is shipped inside published plugin packages ([PRFC-0003](PRFC-0003-plugin.md)).
- Decorators follow standard ES decorator semantics in source and are lowered in pre-compiled browser ESM artifacts.

### Page merge, conflict, and persistence semantics

- `/login` and `?safe` are reserved by the kernel and skipped if contributed by any plugin.
- All plugin pages (built-in, server-contributed, and runtime external) fold into one page table sorted by `order`.
- Route registration checks both key collisions and **pattern/prefix overlap**; explicit configuration-enabled `replaces` takes ownership from the replaced plugin, while unconfigured overlaps skip the conflicting entry with a structured diagnostic.
- Every non-public route executes inside `WebApp`'s uniform auth/admin wrapper regardless of route origin.
- Builtin server contributions resolve their renderer by name from `WebAppModule.pageRenderers` (missing names are skipped); iframe contributions render through `WebApp`'s sandboxed frame page; Agent-scoped `WebModule.sessionTabs` contributions ([PRFC-0014](PRFC-0014-workflow.md)) project into the active Agent's chat session tab strip.
- Saved dock layouts remain backward-compatible: unknown panel `kind`s without a contributor are ignored in memory without rewriting persisted layout storage.

### Runtime package admission, peer validation, and stylesheet lifecycle

- The host build emits:
  - shared runtime ESM chunks and the browser import map (with a canonical mapping from allowed bare specifiers/subpaths to owning npm package names);
  - a full-SemVer peer manifest recording exact runtime versions of every import-map singleton plus, when utility compilation is enabled, the Tailwind compiler SemVer and host token/variant contract version;
  - a materialized host type bundle containing declarations for `@prismshadow/penguin-core/kernel`, the shared UI library, the UI framework runtime, and the host face (including emitted ambient CSS Module declarations);
  - a self-contained locked theme/variant prelude and the host's complete utility candidate manifest.
- Before admitting any runtime plugin's browser package, the server validates:
  1. all required browser host singletons are present in `peerDependencies` and satisfy the host's full-SemVer peer manifest (ignoring non-host server peers);
  2. `ifaces.json` and bare-import specifiers contain no unmapped bare imports;
  3. optional CSS Modules and Tailwind utility candidates conform to the unified admission policy (no `!important`, no `@property`, no manual `@layer`, no host-token override via arbitrary properties).
  Any failing plugin is isolated individually into `unsatisfied` with a structured diagnostic without affecting its server half or sibling plugins.
- For unified utility styling:
  - Published plugins ship a pre-extracted utility candidate manifest alongside pre-compiled ESM (local/dev source builds emit the same manifest);
  - If the union `candidates(host) ∪ candidates(active plugins)` contains any utility outside `candidates(host)`, the server runs one cached, pure-JS single-pass compilation against the host prelude (emitting `@layer utilities` and candidate-dependent `@keyframes`/`@property`/theme declarations) and advertises the resulting content-hashed immutable stylesheet URL inside the generation snapshot.
- Plugin `*.module.css` artifacts are hashed, wrapped in `@layer plugin` (with the canonical layer-order prelude), and published atomically with the plugin's activation generation; unloading removes the mounted `<link>` stylesheets.

### Naming and boundary rules

- Internal addressing uses the `WebApp` vocabulary uniformly (`WebAppModule`, `WebApp`, `WebAppModule.pages`) with no legacy `ShellModule` aliases kept for in-memory bundle contracts.
- `PageData.frame` (`"shell" | "bare"`) stays unchanged as a published layout discriminant.
- Module definition files are imported only by the composition root; base layers import no feature internals; cross-feature edges are ratcheted monotonically downward by static boundary checks.
- All frontend state and UI code follow strict separation: transport/API, pure state logic, thin framework hooks, and semantic presentational views.

**Pure state logic.** For a given module version, the same initial state and the same ordered inputs must produce equivalent observable business state after each step. State logic may decide when to request data. An adapter performs the I/O and supplies the result as an input. For example, a contribution manifest that arrives after sign-out must not restore the previous user's routes. A module may update private data in place, but later updates must not change previously published snapshots.

## Invariants
[invariants]: #invariants

### Base imports no feature

> No module in the host composition layer imports a feature or plugin's internal implementation; all feature UI enters through declared slots or `@Interface` contracts.

Violating this re-couples the host bundle to concrete features, prevents extracting domains into plugins, and breaks whole-tree validation.

### Rescue surface activates before runtime plugins and stays outside the composition root

> Safe mode (`?safe`) activates before any runtime plugin module imports execute, and the rescue surface mounts outside the router error boundary without depending on module-tree contributions.

If safe mode ran after plugin imports or depended on the module tree, a plugin failing during module evaluation, a broken route, or a focus-trapping overlay could permanently block user recovery.

### Kernel auth routes are untouchable; plugin routes resolve pattern overlaps symmetrically

> No plugin may shadow kernel authentication or rescue routes (`/login`, `?safe`); all plugin pages enforce `WebApp`'s uniform auth guard and resolve overlapping route patterns deterministically rather than by string equality alone.

Relying on string equality allows a literal route to outrank a parameter route and hijack another plugin's subpaths or bypass per-route auth wrappers, while privileging built-in routes by compilation tier violates "everything is a plugin."

### Host singletons are peer dependencies, intercepted before load on missing or mismatched versions

> Every in-tree Web UI plugin declares all required host-provided import-map singleton packages (`react`, `react-dom`, `@prismshadow/penguin-core`, host face, shared UI library) in `peerDependencies`, and the host intercepts missing declarations or semver mismatches against its full-SemVer peer manifest into `unsatisfied` before loading.

Allowing plugins to bundle React, omit required `peerDependencies`, or skip semver validation causes dual-React crashes or silent ABI breakage across major upgrades (`react@19` to `react@20`) instead of cleanly prompting an author update or local rebuild.

### Theme Packs outrank plugin styles and utilities for normal declarations

> The canonical `@layer` order is declared before any import opens a participating layer; plugin CSS Modules execute in `@layer plugin` and unified utilities execute in `@layer utilities`, both strictly below `@layer ui-base..ui-font`, and the CSS/utility admission policy forbids `!important`, unlayered rules, and plugin-authored `@property` or token overrides.

Without declaring layer order first and banning `!important` / arbitrary token overrides across both CSS and utilities, plugins could reverse cascade precedence, pollute global `@property` registrations, or override user themes and accessibility preferences.

### No per-plugin Tailwind stylesheets; Tailwind is optional for plugins

> `@layer utilities` and its candidate-dependent globals are produced by a single unified compilation pass from the union of host and active plugin candidates against the host's locked `@theme`; per-plugin standalone Tailwind stylesheets are forbidden, and plugins may independently author scoped CSS Modules in `@layer plugin` without using Tailwind.

Compiling separate Tailwind stylesheets per plugin breaks Tailwind's global shorthand-before-longhand ordering and causes cross-plugin/host clobbering, load-order races, broken portals, and theme token drift. Keeping Tailwind recommended rather than mandatory preserves zero-Tailwind independence for plugins using CSS Modules or third-party prefixed CSS.

### Runtime code, routes, and stylesheets activate as one generation snapshot

> A runtime plugin generation's routes and components are published only after its stylesheets and merged utility sheet are ready, stale completions from superseded or safe-mode generations are discarded, and browser UI rejection never silently tears down the plugin's server feature.

Publishing code and styles out of step causes unstyled flashes and late stylesheet completions that corrupt state after sign-out, safe mode, or plugin upgrades.

### UI primitives expose closed semantic roles and stable `data-slot` hooks

> Shared UI components expose closed semantic variants, accessibility contracts, and stable `data-slot` theming hooks rather than CSS-as-Props proxies (`weight`, `mono`, `tabular`, `truncate`, `shrink`), thin flex wrappers (`Stack`, `Inline`), or bespoke single-page layouts.

Turning leaf UI components into style-prop proxies or proliferating component-level CSS variables bloats the UI and theming contracts while degrading consistency and AI authoring accuracy.

### Native semantics first; composite ARIA and Esc layers belong to the shared UI library

> Plugins author native Semantic HTML plus state-only ARIA attributes following surface-scoped landmark and heading rules, delegate all composite WAI-ARIA APG widgets, Portals, and Escape-layer stacking to the shared UI library, and stay strictly below the rescue surface on the semantic `z-index` scale.

Hand-rolling `<div role="button">` controls, ad-hoc focus traps, raw `window` Escape listeners, or arbitrary numeric `z-index` values breaks screen-reader navigation, causes cross-plugin overlay collisions, and can obscure or hijack the rescue surface.

### Fault isolation is explicit; untrusted UI runs in a sandboxed iframe

> In-tree runtime plugins isolate render failures via per-plugin error boundaries, isolate load failures per module, and dispose host-managed resources on unload (with full ESM realm reclamation requiring page reload); untrusted third-party UIs execute in least-privilege sandboxed `iframe`s with per-frame validated `postMessage` channels.

Overstating same-realm error boundaries or CSP as a security sandbox creates false safety assumptions, while omitting per-module load attribution and enforceable `iframe` sandboxing lets one broken or untrusted plugin compromise the host.

## Drawbacks
[drawbacks]: #drawbacks

- **Fixed entry-chunk overhead**: bundling `@prismshadow/penguin-core/kernel` and schema validation into the frontend entry adds a fixed, non-tree-shakeable size cost in exchange for whole-tree validation before first render.
- **Publish-time build step for pre-compiled ESM packages**: avoiding server-side TypeScript JIT requires published external plugins to build pre-compiled browser ESM (bundling private deps, externalizing host singletons, and emitting static metadata) before publishing.
- **Host Tailwind version coupling for utility-using plugins**: plugins that opt into recommended Tailwind utilities couple to the host's Tailwind SemVer and locked `@theme` token contract (parallel to sharing `react` via import map). Plugins needing full independence from Tailwind major upgrades can opt into scoped CSS Modules (`@layer plugin`) and semantic design tokens instead.
- **Server-side unified utility rebuild on new plugin candidates**: enabling a runtime plugin that introduces utility classes absent from the host triggers one cached, pure-JS utility compile pass and swaps the active utility stylesheet.
- **No TypeScript CLI typo check on CSS Module keys**: omitting per-plugin CSS `.d.ts` codegen means the TypeScript compiler treats CSS Module imports via an ambient wildcard declaration; class-name typos are caught statically by co-located CSS unused-class linting and tests.
- **Public stability burden on `data-slot` names**: shifting expressive theming from component-level CSS variables to `data-slot` selectors makes `data-slot` attribute names a versioned public contract that must be guarded against accidental renames.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Reusing PRFC-0001 instead of a bespoke frontend DI container**: the frontend faces the exact same cross-compilation interface validation problem as the server once external plugins contribute web halves; reusing `ifaces.json` and kernel booting avoids maintaining two incompatible module systems.
- **APF-inspired pre-compiled browser ESM vs. server-side TypeScript JIT on every plugin load**: running TypeScript JIT on the server for every installed registry plugin consumes significant CPU and memory on constrained hosts. Shipping pre-compiled ESM (lowering JSX/decorators, bundling private deps, externalizing host singletons, and attaching `ifaces.json` + optional utility candidates) gives O(1) static serving and millisecond admission while keeping local/dev source compilation available for development and agent-assisted upgrades.
- **Symmetric "everything is a plugin" routing with pattern-overlap detection vs. host-beats-dynamic string matching**: giving compile-time routes blanket precedence contradicts "everything is a plugin" and breaks `replaces`, while bare string equality fails to catch overlapping patterns (`/a/:id` vs. `/a/literal`). Reserving only kernel auth/rescue endpoints, enforcing auth uniformly in `WebApp`, and checking pattern overlap solves both cleanly.
- **Single host-merged `@layer utilities` + optional `@layer plugin` CSS Modules vs. per-plugin Tailwind compilation**: empirically verified in headless Chromium, compiling a separate Tailwind sheet per plugin (even inside `@layer plugin`) corrupts host/plugin shorthand-longhand pairs (`.p-4` overriding `.px-3`), causes non-deterministic load-order races, breaks Portals when ancestor scoping is added, and drifts theme spacing variables. Merging candidates into one pure-JS single-pass compilation preserves single-idiom Tailwind ergonomics without cascade UB, while keeping `@layer plugin` CSS Modules open for plugins that want zero Tailwind coupling.
- **Mandatory bidirectional `peerDependencies` + full-SemVer manifest vs. best-effort development-dependency loading**: relying only on type-checking or runtime errors during a `react@19` to `react@20` upgrade yields unpredictable partial failures and opaque diagnostics. Enforcing `peerDependencies` mapped cleanly from import-map subpaths to npm package names (while exempting browser host peers from package-manager installation) makes major-version incompatibility explicit, safe, and immediately actionable.
- **Two-layer theming (semantic tokens + `data-slot`) vs. component-level CSS tokens**: enumerating per-component size and padding variables causes combinatorial API bloat and still cannot express structural theme overrides. Keeping a small semantic token set plus stable `data-slot` hooks in `@layer ui-theme` keeps the contract learnable in one rule.
- **Standard community linters vs. custom linter scripts**: hand-written regex/AST scripts drift and duplicate community tooling. Composing standard CSS and TSX linters with runtime and manual accessibility checks enforces token usage, isolation, dead-class detection, accessibility, deprecated-API checks, and import boundaries with zero custom parser maintenance.

## Prior art
[prior-art]: #prior-art

- **[PRFC-0001](PRFC-0001-module.md) "Module"** and **[PRFC-0024](PRFC-0024-cli-modules.md) "CLI Modules"**: establish the same two-half contribution model (static manifest data + bound code), the `@prismshadow/penguin-core/kernel` module runtime, host-precedence `ifaces.json` folding, and process-ownership boundaries on the server and CLI.
- **[PRFC-0014](PRFC-0014-workflow.md) "Workflow"**: defines Agent-scoped `WebModule.sessionTabs` pure-data contributions and cross-document iframe theming boundaries.
- **Angular Package Format (APF)**: demonstrates distributing pre-compiled Flat ES Modules with externalized framework peers and static metadata so consumers link plugins at runtime without running a TypeScript compiler on the hot path.
- **W3C CSS Cascading and Inheritance Level 5 (`@layer`)**, **WAI-ARIA 1.2**, **WAI-ARIA APG**, and **WCAG 2.2**: provide the native cascade isolation and semantic accessibility standards and guidance used here.
- **shadcn/ui** and **AI SDK Elements**: establish widely recognized component anatomies, domain subpaths, and `data-slot` theming conventions that coding agents produce accurately on first attempt.

### Authoritative references

| Source | Category | Scope in this RFC |
| --- | --- | --- |
| [PRFC-0001: Module](PRFC-0001-module.md) (`@prismshadow/penguin-core/kernel`) | Internal PRFC | Kernel module tree, decorators (`@Module`, `@Interface`, `@Component`, `@Bind`, `@Use`), and `ifaces.json` validation |
| [PRFC-0003: Plugin](PRFC-0003-plugin.md) | Internal PRFC | Plugin packaging, distribution, installation, version pins, and runtime lifecycle |
| [PRFC-0014: Workflow](PRFC-0014-workflow.md) | Internal PRFC | Agent-scoped `WebModule.sessionTabs` data slot and cross-document iframe theming |
| [PRFC-0022: RFC Invariant](PRFC-0022-rfc-invariant.md) | Internal PRFC | Architectural invariant specification discipline |
| [PRFC-0024: CLI Modules](PRFC-0024-cli-modules.md) | Internal PRFC | Sibling two-half module architecture and host-precedence table folding |
| [W3C CSS Cascading and Inheritance Level 5](https://www.w3.org/TR/css-cascade-5/) | W3C Standard | `@layer` cascade ordering (`theme..ui-font`), `!important` layer reversal, and normal-declaration precedence |
| [W3C CSS Properties and Values API Level 1](https://www.w3.org/TR/css-properties-values-api-1/) | W3C Standard | Global document scope of `@property` declarations |
| [W3C CSS Containment Module Level 3](https://www.w3.org/TR/css-contain-3/) | W3C Standard | Container queries (`@container`) for slot-adaptive layouts |
| [W3C CSS Logical Properties and Values Level 1](https://www.w3.org/TR/css-logical-1/) | W3C Standard | Direction-agnostic spacing (`padding-inline`, `margin-inline`) |
| [WHATWG HTML Standard: Import Maps](https://html.spec.whatwg.org/multipage/webappapis.html#import-maps) | WHATWG Standard | Native browser module resolution for shared host singletons |
| [W3C Content Security Policy Level 3](https://www.w3.org/TR/CSP3/) | W3C Standard | Script, style, and resource execution constraints in the host document |
| [W3C WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/) | W3C Standard | Normative ARIA roles, states, and properties |
| [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/) | W3C Standard | Baseline accessibility conformance criteria |
| [W3C WAI-ARIA Authoring Practices Guide (APG)](https://www.w3.org/WAI/ARIA/apg/) | W3C Guidance | Informative keyboard interaction and focus patterns for composite widgets |
| [ECMA-402 Internationalization API](https://tc39.es/ecma402/) | ECMA Standard | Locale-aware number and date/time formatting (`Intl`) |
| [Angular Package Format (APF)](https://angular.dev/tools/libraries/angular-package-format) | Ecosystem Spec | Pre-compiled ESM distribution with externalized peers and static metadata |
| [React](https://react.dev/) | Ecosystem Spec | Shared in-tree UI runtime and `peerDependencies` major-version boundary |
| [Tailwind CSS](https://tailwindcss.com/docs) | Ecosystem Spec | Recommended utility-first styling model (`@theme`, unified `@layer utilities`) |
| [CSS Modules](https://github.com/css-modules/css-modules) | Ecosystem Spec | Optional locally scoped stylesheet modules (`@layer plugin`) |
| [Stylelint](https://stylelint.io) | Reference Ecosystem Tool | Authoritative CSS static analysis and token/isolation linting |
| [css-modules-kit](https://github.com/mizdra/css-modules-kit) | Reference Ecosystem Tool | Authoritative CSS Modules static analysis and unused/typo class checking |
| [Oxlint](https://oxc.rs/docs/guide/usage/linter) | Reference Ecosystem Tool | Authoritative JS/TSX static analysis, accessibility, and import-boundary linting |
| [shadcn/ui](https://ui.shadcn.com/docs) | Ecosystem Convention | `data-slot` theming convention and composable component anatomy |
| [AI SDK Elements](https://elements.ai-sdk.dev/) | Ecosystem Convention | Recognized AI/chat domain component patterns |

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Development-server candidate sync and local source compilation**: how a live development server mirrors the production host candidate manifest and compiles local workspace plugins into the canonical pre-compiled ESM format with zero drift.
- **Exact runtime bridge slot expansion**: whether future revisions expand the runtime bridge beyond `pages`, `layers`, and module gates to include runtime dock panels and sidebar sections.
- **Cross-browser command palette shortcut**: `Mod+Shift+P` may be intercepted first by some browsers; user rebinding exists, and whether the default shortcut should change remains open.
- **Kernel boundary linting for `@Use()` surface bloat**: static checks preventing fat interfaces or unused injected dependencies are module-kernel-specific and outside standard CSS/TSX linters.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Richer page-table contributions**: hierarchical nav indentation, per-page file renderers, and server-driven page removal reusing the same merge and pattern-overlap rules.
- **Server data contributions beyond pages**: sidebar sections, badges, and dock panels arriving purely as server data where no custom client code is needed.
- **Shared data-fetching context on the import map**: exposing a single host-managed client query cache alongside the UI framework runtime on the shared import map — covered by the same `peerDependencies` contract — so plugins share cache invalidation and background refresh with host pages.
- **Automated agent-assisted plugin upgrade on major host bumps**: using structured `unsatisfied` peer-mismatch diagnostics to let a local coding agent update `peerDependencies`, migrate deprecated framework or styling usage in local source, and rebuild the canonical pre-compiled ESM artifact in one guided step.

## Changes

### v1.0.0

- Initial version defining the two-phase frontend kernel module tree (`WebAppModule`, slots, symmetric "everything is a plugin" page table with pattern-overlap conflict detection, pre-import `?safe` rescue surface), three-tier plugin UI hosting with APF-inspired pre-compiled browser ESM distribution, bidirectional `peerDependencies` + full-SemVer peer-manifest fail-fast interception for React and other host major upgrades, cascade-isolated styling (recommended single host-merged utility compilation plus optional scoped CSS Modules in `@layer plugin` with unified admission rules), atomic generation snapshot activation, surface-scoped ARIA/accessibility, container responsiveness, i18n, two-layer `tokens` + `data-slot` theming, honest fault isolation and enforceable `iframe` sandboxing, zero-codegen host type distribution, and authoritative references.
- Defines the boundary between state transitions and I/O.
