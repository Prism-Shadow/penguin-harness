# PRFC-0010 UI Modules

[中文版](PRFC-0010-ui-modules.zh.md)

- Feature Name: `ui-modules`
- Start Date: 2026-10-13
- Category: PRFC-0001
- Related: [PRFC-0001](PRFC-0001-module.md), [PRFC-0003](PRFC-0003-plugin.md), [PRFC-0014](PRFC-0014-workflow.md), [PRFC-0022](PRFC-0022-rfc-invariant.md)

## Summary
[summary]: #summary

The Web App frontend is a **kernel module tree** built on the same module mechanism as the server ([PRFC-0001](PRFC-0001-module.md)): the same `@Interface`, `@Component`, and `@Module` decorators, the same generated `ifaces.json` signature table, and the same boot discipline that validates the entire tree before the first component renders. Built-in domains, shipped plugins, and dynamically loaded runtime plugins all contribute UI through named slots and a narrow host face rather than importing host internals or coupling to the host's CSS utility build.

This PRFC settles eight durable architectural boundaries:

1. **Boot before first render.** A single composition root imports module definitions and boots the tree once before mounting React; boot performs no network I/O and fails fast if contracts do not match.
2. **The composition module is named `WebApp`.** `WebAppModule` owns layout framing, routing, and the unified page table (`WebAppModule.pages`), eliminating naming collisions with terminal shells, host shells, and the UI library's `AppShell` primitive.
3. **Feature UI arrives through named slots; the base imports no feature.** Session providers, global layers, builtin page renderers, user-event handlers, sidebar sections/modes/badges, dock panels, and chat session tabs are all slot contributions; cross-feature dependencies cross interfaces only.
4. **Unified page table across compile-time, server data, and runtime plugin origins.** One reader folds server contributions (`GET /api/contributions`) and runtime plugin contributions into the same page table, with compile-time host routes taking precedence and conflicts skipped.
5. **The rescue surface lives permanently outside the composition root.** The command palette, safe mode (`?safe`), and boot-failure fallback mount outside the router error boundary so a broken page or failed module tree can never remove the recovery path.
6. **Three-tier plugin UI hosting via a narrow host face and browser import map.** Shipped plugins compile in through a stable host face package; runtime external plugins compile via server-side JIT, load natively through `<script type="importmap">`, and boot through the real kernel with per-plugin fault isolation.
7. **CSS cascade isolation via W3C `@layer` and zero-codegen CSS Modules.** Plugins never depend on the host's Tailwind CSS compiler or `@source` scans; plugin stylesheets live in scoped CSS Modules automatically wrapped into `@layer plugin`, strictly below `@layer ui-base..ui-font` so Theme Packs and user preferences always win, with ambient module types emitted into distributed host types rather than per-plugin codegen.
8. **Semantic-First HTML, closed-role UI primitives, and standard mechanical guardrails.** Plugin UIs compose native Semantic HTML with closed-role primitives (never CSS-as-Props style soup), enforced by standard community linters (`stylelint` and `oxlint`) rather than custom parsers.

## Motivation
[motivation]: #motivation

Before modularizing the frontend, the Web App accumulated five structural failures:

- **Adding a page or feature required editing the host base.** The router imported every feature page directly; sidebar navigation looked up titles and icons in host tables; global providers, overlays, and SSE event dispatchers named features directly, making it impossible to extract features into plugins.
- **Cross-feature coupling via internal imports.** Features imported one another's internal files directly, turning core views into multi-thousand-line tangles with cyclic dependencies.
- **Vocabulary collision.** Naming the composition module "shell" collided with the terminal page, desktop/server host shells, and the UI library's `AppShell` component.
- **Monolithic CSS build coupling.** Even after plugin JavaScript became dynamically loadable via import maps, styling remained coupled to a single host Tailwind CSS build scanning static `@source` globs. Third-party or runtime plugins could not ship independent styles reliably, and host utility updates risked breaking plugin appearance or letting plugin styles override user Theme Packs.
- **High friction and poor AI/skill ergonomics.** Hand-rolling custom style linters, per-plugin `.d.ts` code generators, or JSX style-prop proxies bloated plugin scaffolding and made plugin authoring skills difficult to distribute.

Extending [PRFC-0001](PRFC-0001-module.md) across both the module graph and the styling/UI contract lets a plugin contribute server behavior and frontend UI as one coherent, independently verifiable unit.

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

Plugin web UIs run in one of two hosting modes behind the same narrow host face (`@prismshadow/penguin-web-plugin`):

1. **Shipped plugins** export a `./web` entry compiled alongside the host and registered as children of the composition root. They import only the host face, `@prismshadow/penguin-ui`, React, and `@prismshadow/penguin-core/kernel`.
2. **Runtime external plugins** are compiled on demand by the server's JIT compiler and advertised in the plugin manifest. The browser resolves shared host modules (`react`, `@prismshadow/penguin-ui`, `@prismshadow/penguin-core/kernel`, `@prismshadow/penguin-web-plugin`) natively through `<script type="importmap">` and boots each plugin's modules through the real kernel against a host `WebAppModule` bridge. Any plugin that fails kernel validation is isolated into an `unsatisfied` list without disrupting valid plugins or the host app.

Headless interactive UI engines (such as Base UI or ARIA widget primitives) remain encapsulated inside `@prismshadow/penguin-ui` and are never exposed directly on the shared import map, allowing the host to upgrade or swap underlying widget engines without breaking plugins.

### CSS Cascade isolation without Tailwind lock-in

Plugin UIs do not depend on Tailwind CSS or host `@source` scanning. Instead, styling ownership is enforced by the browser's W3C CSS Cascade Layers specification in one canonical order:

```css
@layer theme, base, components, utilities, plugin, ui-base, ui-theme, ui-accent, ui-font;
```

- **`components`**: `@prismshadow/penguin-ui` component stylesheets, written strictly with `--ui-*` design tokens and zero Tailwind directives.
- **`utilities`**: legacy host Tailwind utilities during incremental migration.
- **`plugin`**: plugin-authored CSS Modules (`*.module.css`), automatically wrapped into `@layer plugin` with the canonical layer-order prelude by the host bundler (for shipped plugins) and the server JIT compiler (for runtime plugins). Prepending the layer-order prelude guarantees that ESM development injection order or dynamic runtime stylesheet insertion can never place `@layer plugin` ahead of `@layer base` preflight rules.
- **`ui-base < ui-theme < ui-accent < ui-font`**: Theme Packs and user appearance preferences always outrank plugin styles.

### Semantic-First HTML and closed-role primitives

Plugin UIs follow a **Semantic-First HTML** model with strict separation of concerns:

- **Native HTML carries document and interaction semantics**: `<table>`, `<thead>`, `<th scope="col" aria-sort>`, `<tbody>`, `<tfoot>`, `<dl>`/`<dt>`/`<dd>`, `<code>`, `<strong>`, and native `<button>` elements.
- **Shared UI components expose closed semantic roles, not CSS-as-Props**: components such as `PageFrame`, `PageHeader`, `Card`, `Table` (with sortable headers and `<tfoot>`), `Text` (closed type roles and semantic ink tone only), and minimal `Stack`/`Inline`/`VisuallyHidden` encapsulate design-system grammar. Layout properties (`flex-shrink`, single-line truncation, custom column gaps) and arbitrary styling knobs (`weight`, `mono`, `tabular`, `truncate`, `shrink`) are **not** bolted onto leaf text components as React props.
- **Scoped CSS Modules own component-local layout**: truncation, non-shrinking flex slots, indentation, and domain-specific proportions live in co-located `*.module.css` files consuming `--ui-*` tokens.
- **No single-consumer abstractions in the shared UI library**: bespoke layouts stay in their owning plugin; shared primitives enter `@prismshadow/penguin-ui` only when reusable across multiple domains.

### Zero-codegen types and standard mechanical guardrails

To keep plugin packages and agent authoring skills lightweight and independently distributable:

- **Zero per-plugin CSS codegen**: plugin development does not require running a `.d.ts` generator (`cmk`), maintaining `.cache/` directories, or configuring `tsconfig` `rootDirs`. Ambient `declare module "*.module.css"` declarations are emitted directly into the distributed host type bundle (`dist/types/`) for external plugins, and inherited cleanly for in-repo plugins — never committed as loose `.d.ts` files inside source directories.
- **Standard community linters instead of custom parsers**:
  - **CSS Modules (`stylelint`)**: validates every `var(--*)` against the UI package's token stylesheets, requires design tokens for colors, transition durations, and `z-index`, detects unused class names and class-name typos against co-located components, and disallows `!important`, `:global()`, manual `@layer`, `@import`, bare global type/universal/ID selectors, and viewport width/height `@media` queries (while permitting accessibility media queries such as `prefers-reduced-motion` and `forced-colors`).
  - **TSX (`oxlint`)**: enforces built-in `jsx-a11y` semantic and ARIA rules alongside `no-restricted-imports` blocking direct Tailwind imports, deep private UI imports, and unexposed headless engines.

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

### Runtime plugin compilation and styling contract

- The host build emits shared runtime ESM chunks, an import map, and a materialized `dist/types/` tree containing declarations for `@prismshadow/penguin-core/kernel`, `@prismshadow/penguin-ui`, React, and `@prismshadow/penguin-web-plugin` (including emitted `css-modules.d.ts` referenced from the distributed `index.d.ts`).
- Both the host Vite build and the server JIT compiler transform plugin `*.module.css` files by scoping local class names, prepending the canonical `@layer` order prelude, and wrapping rules inside `@layer plugin { ... }`.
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

### Theme Packs always outrank plugin styles

> Every plugin stylesheet executes inside `@layer plugin`, strictly below `@layer ui-base`, `@layer ui-theme`, `@layer ui-accent`, and `@layer ui-font`, with the canonical layer order declared before any plugin rule opens.

If a plugin loaded unlayered CSS or opened `@layer plugin` before the base layer order was declared, plugin rules would either be wiped by preflight resets or override user themes and accessibility preferences.

### Plugin UIs are decoupled from the host CSS utility compiler

> Plugins never require host Tailwind CSS scanning or per-plugin CSS type codegen to build, typecheck, or load at runtime.

Coupling plugins to host Tailwind `@source` scanning breaks independently distributed runtime plugins, while requiring per-plugin CSS codegen breaks standalone plugin ergonomics and agent skills.

### UI primitives expose closed semantic roles, not CSS-as-Props

> Shared `@prismshadow/penguin-ui` primitives expose closed semantic variants and accessibility contracts rather than arbitrary CSS property proxies (`weight`, `mono`, `tabular`, `truncate`, `shrink`) or single-consumer page layouts.

Turning leaf UI components into verbose style-prop proxies destroys typographic consistency, mixes layout concerns into content components, and bloats the shared UI contract.

## Drawbacks
[drawbacks]: #drawbacks

- **Fixed entry-chunk overhead**: bundling the kernel and schema validator into the frontend entry adds a non-tree-shakeable fixed cost (~55 kB gzipped) in exchange for whole-tree validation before first render.
- **No `tsc` CLI typo check on CSS Module keys**: omitting per-plugin `.d.css.ts` codegen means `tsc --noEmit` treats CSS Module imports via the ambient wildcard declaration; class-name typos are instead caught statically by `stylelint`'s co-located unused-class check (`css-modules-kit/no-unused-class-names`) and at runtime/test time.
- **Co-located CSS Module naming convention**: static unused-class detection works best when each `foo.module.css` pairs 1:1 with `foo.tsx`; shared multi-component styles should live in `@prismshadow/penguin-ui` rather than orphan shared `.module.css` files.
- **Visual divergence when migrating `<div>` layouts to native `<table>`**: replacing flex-simulated tables with native HTML `<table>` trades custom per-row height animations for authentic table accessibility, automatic column alignment, and zero column-width CSS hacks.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Reusing PRFC-0001 instead of a bespoke frontend DI container**: the frontend faces the exact same cross-compilation interface validation problem as the server once external plugins contribute web halves; reusing `ifaces.json` and `bootModules` avoids maintaining two incompatible module systems.
- **CSS Modules + W3C `@layer plugin` vs. plugin Tailwind JIT**: running Tailwind JIT per plugin would lock every third-party plugin to Tailwind v4 and require shipping a Tailwind compiler in the server JIT pipeline. Standard CSS Modules compiled via `lightningcss`/Vite + `@layer plugin` work with plain CSS, need zero utility compiler in plugins, and guarantee deterministic cascade order.
- **Ambient `dist/types` CSS Module declarations vs. `cmk` codegen**: `cmk` codegen (`@css-modules-kit/codegen`) provides exact `tsc` key checking, but requires a root codegen config, `.cache` output directory, `rootDirs` plumbing, and an extra `gen:css-types` build step — excessive ceremony for external plugins and AI authoring skills. Shipping a 4-line ambient `css-modules.d.ts` inside `dist/types/` combined with `@css-modules-kit/stylelint-plugin` achieves zero-codegen DX while still catching typos and dead classes.
- **Semantic HTML + scoped CSS vs. CSS-as-Props (`<Text weight mono truncate shrink>`)**: style-prop primitives merely rewrite Tailwind utilities as verbose JSX attributes and leak parent flex-layout concerns into text components. Native HTML (`<table>`, `<th aria-sort>`, `<dl>`, `<code>`, `<strong>`, `<button>`) paired with closed-role UI components and small scoped CSS Modules produces better accessibility, cleaner diffs, and a smaller UI library surface.
- **Standard linters (`stylelint`, `oxlint`) vs. custom linter scripts**: hand-written regex/AST scripts drift and duplicate community tooling. Composing `stylelint` (`stylelint-value-no-unknown-custom-properties`, `stylelint-declaration-strict-value`, `@css-modules-kit/stylelint-plugin`) with `oxlint` (`jsx-a11y`, `no-restricted-imports`) enforces all styling, token, a11y, and boundary rules with zero custom parser maintenance.

## Prior art
[prior-art]: #prior-art

- **[PRFC-0001](PRFC-0001-module.md) "Module"** and **[PRFC-0024](PRFC-0024-cli-modules.md) "CLI Modules"**: establish the same two-half contribution model (static manifest data + bound code) and process-ownership boundaries on the server and CLI.
- **[PRFC-0014](PRFC-0014-workflow.md) "Workflow"**: introduced the first server-to-web slot (`WebModule.sessionTabs`) folded via `/api/contributions`.
- **W3C CSS Cascading and Inheritance Level 5 (`@layer`)** and **WAI-ARIA Authoring Practices Guide (APG)**: provide the native cascade isolation and semantic table/disclosure/landmark accessibility contracts used here.
- **CUBE CSS** and **Adobe Spectrum / Shopify Polaris**: demonstrate separating semantic HTML and closed design-system tokens from small, locally scoped layout CSS rather than unbounded style-prop APIs.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Runtime plugin CSS JIT implementation**: completing server-side `.module.css` compilation (scoping + `@layer plugin` wrapping + `<style>` mount/unmount lifecycle on plugin unload) in the runtime plugin compiler.
- **Cross-browser command palette shortcut**: `Mod+Shift+P` may be intercepted first by Firefox; user rebinding exists, and whether the default shortcut should change remains open.
- **Kernel boundary linting for `@Use()` surface bloat**: static checks preventing fat interfaces or unused injected dependencies are PenguinHarness-specific and outside standard CSS/TSX linters.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Richer page-table contributions**: hierarchical nav indentation, per-page file renderers, and server-driven page removal reusing the same merge and precedence rules.
- **Server data contributions beyond pages**: sidebar sections, badges, and dock panels arriving purely as server data where no custom client code is needed.
- **Shared data-fetching context on the import map**: exposing a single host-managed query cache (such as TanStack Query's client context) alongside React on the shared import map so plugins share cache invalidation and background refresh with host pages.
- **Incremental migration of legacy host domains off Tailwind**: moving existing built-in domains and plugins onto the same `@layer plugin` / CSS Module + Semantic-First HTML contract one domain at a time without disrupting untouched pages.

## Changes

### v1.0.0

- Initial version defining the frontend kernel module tree (`WebAppModule`, slots, unified page table, rescue surface), three-tier plugin UI hosting (shipped and runtime import-map plugins), W3C `@layer plugin` CSS Modules isolation, Semantic-First HTML with closed-role UI primitives, zero-codegen host type distribution, and standard `stylelint` / `oxlint` mechanical guardrails.
