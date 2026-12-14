# Progress

Updated as each step lands. Newest notes at the top of each phase.

## P0 Inventory and API contract — done

- inventory.md: 69 tier-1, 48 tier-2, 7 tier-3 components (review round f1 split ClampedText and MetaLine into rows of their own, as the kit ships them, and moved Launcher to *Stays in the app*).
- api-spec.md: shadcn/ui on Base UI is the reference; structure in TSX, look in per-style CSS (`pk-*` hook classes, as shadcn/ui's `cn-*`).
- site.md, review-loop.md.

## P1 Design language — done, revised in v1

- packages/kit/DESIGN.md: "shadcn/ui craft, our brand". The quality bar is ui.shadcn.com, measured side by side; the brand is the logo plus at most one accent per view. Neutrals at chroma 0, a white light canvas, hairline inputs, a flat primary, shadcn's radius scale, no decorative colored lines, status colors mixed in oklab. (The first language, "Emperor", with ice neutrals and a gold marker, was dropped after the v1 benchmark.)
- Tokens in packages/kit/src/styles/tokens.css use shadcn/ui's names plus brand, success, warning, info, the code colors and the shadow scale.

## P2 Component kit and site — built

- packages/kit: 126 component files (the shadcn/ui Base UI families ported by scripts/port-shadcn.mjs, plus the LobeHub-only and PenguinHarness-only rows of inventory.md), exported flat from src/index.ts, which scripts/gen-index.mjs writes (`check:index` fails when it is stale). `KitProvider` holds every default string in en and zh. AGENTS.md and the agent skill (skills/penguin-kit, generated from the docs) ship with it.
- packages/kit-site: Vite + MDX site organized like ui.shadcn.com: 125 component pages, the Get Started pages (installation, i18n, coming from Radix, skills, llms.txt), about 700 demos, 9 blocks, 37 chart recipes, colors and tokens pages, 13 stress pages. Machine-readable docs: llms.txt, llms-full.txt, a `.md` variant of every docs page and of /charts, /blocks and /colors, and the skill at /skills.md. `?mode=`, `?lang=`, `?worst=1` and `/view/<demo>` exist for review.
- Gates, each a pnpm script: kit `test` (vitest, then `check:index`); kit-site `test` (`check:snippets` with fragments typechecked in a lenient harness, `check:links` with the served Markdown, `check:skill`, `check:served`).
- f1 coverage: PasswordInput, PaginationPageField, BreadcrumbTrail, AlertBanner, `toast.progress`, UsageBar, LoadingDots, GlideHighlight; the session list, sub-page bar, settings page, filter sidebar, dock start page and four landing blocks; the existing blocks use the real components.
- Not started: the tier-3 `a2ui` subpath.

## P3 Review loop on the kit — complete

- Rounds r1 to r5, then f1: visual, API, a11y and edge, and motion reviewers on the rendered site, fixed by file area between rounds. The fixes landed with f1.
- r1: 77 findings from four reviewers on 496 screenshots. P0s: home overflow at 390px (fixed), sidebar demo escaping its preview.
- f1: fixed and merged.
- v1 (visual benchmark against ui.shadcn.com): three reviewers (chrome, components, app), 78 findings; the design foundation was rewritten, then layout, components and blocks fixed; all demos and blocks follow `?lang=zh` (`check:demo-zh`). Merged.
- v2 revisited the visual benchmark against ui.shadcn.com.
- v3 closed after 17 rounds. The site, components A–C, patterns and design each passed two consecutive clean reviews. The Web App has its own count under P4.

## P3.2 Motion system — built

- Spec: Material 3's motion physics as the benchmark. Spring tokens in two families, spatial (position, size) and effects (opacity, color), each fast, default and slow. Carbon's productive vs expressive split: product UI is productive, landing pages may be expressive. Emil Kowalski's rules in DESIGN.md stay (exit faster than enter, no motion on frequent keyboard actions, transform and opacity only).
- Implementation: CSS for most of it, with the spring tokens expressed as CSS `linear()` easings. `motion` (motion.dev) only where CSS cannot: presence (exit), `layout`/`layoutId`, drag and gestures, streamed messages; loaded through `LazyMotion` and kept out of the primitives. The kit exports the presets (`spring.spatial.default` and so on) so agents use tokens, and a lint rule rejects literal durations and curves. View Transitions API for route changes and the theme switch on the site.
- Site: the Motion page in the Design section shows the tokens and patterns.
- Review: motion is judged from recordings (Playwright video and frame sampling), not screenshots, with the review-animations and animation-performance skills; dropped frames and interrupted transitions are findings.

## P3.3 Patterns layer — built

Guidance between components and blocks: when to use which component, and how a flow behaves. Research and sources: [research-patterns.md](research-patterns.md).

- Site: its own top-level section, /patterns, next to Components and Blocks, en and zh, with a `.md` variant of every page for agents.
- Every page is built from the kit's own components. Where a pattern needs a part the kit lacks, the part is added to the kit (with its docs page, demo and tests), not drawn ad hoc on the page.
- Page template (HAX format plus Carbon's rule tables): when to use and when not; the components it uses; a states table keyed to AG-UI events (agent pages); behaviour rules; copy in en and zh; do and don't, each a live example; references.
- Benchmarks. General patterns: Carbon Patterns as primary, GitHub Primer UI patterns as co-primary, then GOV.UK (forms), Atlassian (messages), Material 3 (loading thresholds), NN/g. Agent patterns: behaviour from the Claude Code permissions, VS Code agent approvals and Cursor run modes docs; structure from the AG-UI event list; components from AI Elements; then shapeof.ai (cite only, CC BY-NC-SA), Smashing's agentic UX patterns, SetProduct, HAX, Apple HIG Generative AI.
- Pages. Basics (2): how to use patterns; choosing a surface (inline, popover, sheet, dialog, page). General (12): forms and validation, empty states, loading, errors and degraded service, disabled and read-only, confirming destructive actions, notification hierarchy, status indicators, search and filter, keyboard shortcuts, onboarding, overflow and truncation. Agent (18): presence and provenance, streaming output, tool calls, tool approval and permission scopes, permission modes and the autonomy dial, plan preview, long-running and background tasks, interruption, failure and retry, review and undo, cost and usage, context-window pressure, multi-agent and sub-agents, reasoning display, citations and sources, confidence and verification, asking the user, generative UI in the transcript, feedback on responses.
- Original ground, where no reference is good enough: approval scopes; approvals made by a classifier; sub-agent presentation; context pressure; background tasks across desktop and web; live cost budgets; the agent keyboard system; interruption semantics; streaming developer output.
- Review: every page goes through the loop like a component page (rendered screenshots, en and zh, light and dark, 1440 and 390).

## P3.4 Content and terminology — built

Research: [research-content.md](research-content.md) (benchmarks, the term table) and [research-redundant-text.md](research-redundant-text.md) (over-explaining UI text).

- Benchmarks: Google developer documentation style (CC BY 4.0) plus GitHub Primer content for English; AWS Cloudscape's generative-AI patterns for agent copy (paraphrased); Semi Design's 文案规范 plus 中文文案排版指北 for Chinese.
- Terminology: the recommended term table, cross-checked against what the original PenguinHarness app, docs and penguin.ooo already use; established terms win unless inconsistent. Source of truth: docs/ui-rewrite/glossary.md plus a machine-readable glossary; a checker compares en/zh pairs by key, bans forbidden variants and checks CJK–Latin spacing. A codemod applies it to existing copy after the v2 fixers merge.
- Redundant text: every line of secondary text must carry a fact the title, label, value or control does not (scope, state, unit, constraint, consequence or decision). Rules R1–R12 go into DESIGN.md §Voice and the ai-slop reference: no description that defines its title, no page subtitle without state, hints only for constraints and consequences, tooltips never repeat visible text, empty states are one line plus an action, how-it-works belongs in docs. Demos follow the same rules, since agents copy them. Checks: a tooltip equal to visible text and "This page…/Manage your…" openers fail the gate; title-echo, length budgets and description-on-every-card warn. A review-loop rubric item covers the rest.
- Cleanup: the kit site's 271 CardDescription uses, the home cards, the 31 chart descriptions, block leads and shadcn's placeholder copy in demos. The original app's ~240 explanation points are P4 work.

## P3.5 Fit PRFC-0010 "UI modules" (Prism-Shadow/penguin-harness#1245) — in progress

PRFC-0010 settles how UI enters the Web App: the kernel module tree and slots, plugin hosting through an import map, and the cascade `@layer theme, base, components, utilities, plugin, ui-base, ui-theme, ui-accent, ui-font`. The kit is the component layer inside that structure; P4 happens inside the module tree, not beside it. Our proposal is posted on #1245 (one styling dialect for host, plugins and kit; shared components chosen by recurring pattern, not by consumer count; a theme contract of semantic tokens plus `data-slot`; no Stack/Inline wrappers).

Changes on the kit side:

- [ ] Kit CSS in `@layer components`, below `ui-base…ui-font`, so theme packs and user preferences always win.
- [ ] Theme packs restyle the kit: the kit's tokens resolve from the pack's tokens, and the four shipped packs (geek, doodle, github, modern) are checked on the kit's pages and blocks.
- [ ] A prebuilt stylesheet: the layout utilities left in component TSX move into the kit's CSS, so neither apps nor plugins need Tailwind to scan the kit. API unchanged; `className` still merges.
- [ ] oxlint (jsx-a11y, `no-restricted-imports` for Base UI and deep imports) and stylelint (tokens only) as gates.
- [ ] The agent skill teaches the plugin case: which layer a plugin's styles land in and which imports are allowed.

Kept on purpose (argued on #1245): the shadcn/ui API, chat and app parts in the shared kit (under a subpath), utilities rather than per-plugin CSS Modules, no Stack/Inline components.

## P4 Rewrite the PenguinHarness UI — in progress

Plan, slices and rules: [p4.md](p4.md).

- Foundation and kit gaps landed (InfoPopover, Fold, TitleBar controls, SidebarResizeHandle reset); `check-kit-native.mjs` is the mechanical gate for "native, not fitted".
- Every slice is merged into `ui-rewrite`: shell (app-shell, sidebar-07, login blocks), composer, transcript, sessions and dock, company mode, Agents, models and machines, plugins and App Center, settings and projects, workspace/terminal/Traces/usage/Task Manager/messaging/sandbox. 306 kit files, 0 gate problems; web typecheck clean; web suite 5250 passed.
- The Gallery (`/gallery`) compares every surface with the original: "after" stills from the integrated app, "before" from `b4fde291a` (company surfaces from the baseline plus the demo organization).
- Parity pass done: 28 lost capabilities found (1 P0: phone composer could not send or stop), all fixed or logged to [polish.md](polish.md).
- Round 1 fixes landed through the Forms pass at `e194b1b31`. The Web suite passed 5,266 cases with two skips. The kit-native check covered 452 files.
- Round 2 covered 32 Gallery surfaces in English and Chinese, light and dark, at 1440 and 390 px. Reviewers also checked narrow layouts, keyboard navigation, long names and hover states. The motion check sampled the sidebar and scrim. Desktop results cover the Gallery window fixture only.
- The round found a keyboard focus leak into the composer, clipped controls and table content, conflicting tooltips and inconsistent labels. The external Self-Evolution Workbench still needs its own mobile layout, copy and landmark fixes. No clean round yet.

Round 2 follow-up at `fc8621822`:

- All 22 focused browser cases passed against the built Gallery. This includes the first control on a lazy Storage page, switching to a phone width, keyboard navigation and invalid goal budgets. A separate delayed response check confirmed that moving focus manually during loading keeps it on the chosen control.
- The Web suite passed 5,266 cases with two skips during the round. After the last focus and desk-label changes, the targeted suites passed 66 cases. The UI suite passed 1,881 cases. The Web and Gallery typechecks and the 452-file kit-native gate passed.
- The Gallery now shows 256 new captures and 128 thumbnails from this revision. The original comparison set is unchanged. See [p4.md](p4.md) for kit gaps and [polish.md](polish.md) for remaining work.

## P5 CI on the fork — started

- `.github/workflows/kit-site-preview.yml`: every push to `ui-rewrite` builds the docs site, deploys it to Cloudflare Pages (https://penguin-kit.kfcv50.today) and refreshes one preview comment on the draft PR Prism-Shadow/penguin-harness#2088.
- `.github/workflows/kit-checks.yml` runs on the fork for `ui-rewrite` and `kit/**`. It checks the kit and site, the kit-native rules, Web and Gallery types, Web tests and two Playwright suites against a Gallery build.
- Automated axe checks and visual snapshots remain open.
