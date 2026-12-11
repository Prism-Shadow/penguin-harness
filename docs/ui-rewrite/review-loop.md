# Review loop

Every phase ends the same way: rendered screenshots are reviewed by agents, findings are fixed by a different agent, and the loop repeats until it converges.

## 1. Screenshots are mandatory

A review that only reads code does not count. Each reviewer:

1. starts the site (or the app) locally and opens it in **real Chromium through Playwright**; desktop-shell surfaces (title bar, window controls, drag regions) are screenshotted in the **Electron dev build**;
2. writes the PNGs under `.review/<round>/<surface>/` (git-ignored);
3. **opens every PNG it reports on** and describes what it sees; a finding without a screenshot path is rejected.

The screenshot script is `packages/kit-site/scripts/shots.mjs`. Its matrix per page:

| Axis | Values |
|---|---|
| Mode | light, dark |
| Language | zh, en |
| Width | 1440 (desktop), 390 (narrow) |
| Data | normal, worst case |
| Theme | the default theme on every round; every theme on the final round of a phase |

States that need interaction (menus open, hover, focus ring, dialog open, validation error) are captured by the script's per-page `interactions` hooks.

## 1a. The first review of every page is against its counterpart

Before any other review, every page gets a benchmark pass. The reviewer finds the counterpart page, the same page in the system we follow for it, opens both, screenshots both at 1440, and compares them section by section and sentence by sentence:

| Our page | Counterpart |
|---|---|
| Component docs | The same component on ui.shadcn.com (and AI Elements / LobeHub UI for AI parts) |
| Blocks, charts, colors, home | The same page on ui.shadcn.com |
| Patterns | The same pattern in Carbon, Atlassian, Primer or Apple HIG |
| Design guidelines, motion, tokens | Material 3 (m3.material.io, m3e.kyralabs.dev), Carbon, Primer foundations |
| Docs (installation, skills, i18n) | ui.shadcn.com/docs and LobeHub UI docs |

The pass reports, with both screenshots side by side:

1. **Structure:** what the counterpart shows first, what it leaves out, how long it is. A page that is longer than its counterpart owes a reason for every extra section.
2. **Language, above all.** Read our prose as a person who has never seen the code. Each sentence is held to the counterpart's: plainer words, shorter sentences, the reader's task first, no account of the mechanism the reader did not ask for, no "it does X, so Y, which means Z" chains, no hedges, no internal names (rule IDs, finding IDs, file paths) in text for people. Where the counterpart says it in one sentence, we say it in one.
3. **A rewrite**, not only findings: the reviewer proposes the replacement text, and the fixer applies it.

Only after this pass do the role reviews in section 2 run. A page with no counterpart (an AI part nobody else has) is compared to the closest one and to the best-written page of our own.

## 2. Reviewer roles

Each role is a separate subagent with its own skills. A role reports only on its own dimension.

| Role | Looks at | Skills |
|---|---|---|
| Visual and content | Screenshots: hierarchy, spacing, alignment, density, color, typography, CJK rendering, dark mode; the copy on screen, by the rubric below | `impeccable` (critique, clarify, distill), `frontend-design`, `emil-design-eng`, `baseline-ui` |
| API | Source against [api-spec.md](api-spec.md) and the shadcn/ui source of the same component | `shadcn`, `vercel-composition-patterns` |
| Accessibility | Screenshots of focus states, the axe report, keyboard walk-through | `fixing-accessibility`, `web-design-guidelines` |
| Motion | Short recordings or frame strips of open/close, hover, press | `review-animations`, `animation-performance`, `fixing-motion-performance` |
| Edge cases | Worst-case screenshots, overflow, truncation, empty and error states | `break-ui`, `impeccable` (harden) |

### Rule: nothing on screen may conflict with our own norms

Every reviewer, whatever its role, holds the screen against the whole of our written norms, not only its own dimension's: `packages/kit/DESIGN.md` (every section: color, shape, type, layout, focus, motion, Voice R1–R13 (every R rule) and its length budgets, "Things that are wrong here"), `docs/ui-rewrite/glossary.md` (terms and zh typography), `docs/ui-rewrite/api-spec.md`, and the Patterns pages once they hold a rule. The site that documents the norms is held to them first: a docs page, a pattern page, a sidebar, a nav label or an index is product UI.

1. Before looking, list the rules that apply to the screen (by section and number).
2. Any conflict is a finding of at least P1, citing the rule. A norm that is wrong or missing is a finding too (P2, `rule: "norm"`): fix the norm in DESIGN.md first, then the screen.
3. Judge as a reader, not as a checklist: a page that obeys every rule but nobody would want to read (a wall of numbered rules, a spec table dumped on a human page, a preview stage that shows nothing until clicked, a do and a don't that look the same, a title too long for its sidebar) is a P1 against DESIGN.md's quality bar (shadcn/ui).

### Rubric: secondary text earns its place

The visual and content reviewer scores every screen it reports on (every R rule, R1–R13, in `packages/kit/DESIGN.md` §Voice):

1. List each line of secondary text on the screenshot: subtitle, description, lead, hint, info popover, tooltip, empty-state body.
2. Cover each line and ask what fact was lost that the reader needs to act and that the title, label, value or control does not already give.
3. It passes only if what was lost is a scope, a state, a unit, a constraint, a consequence or a decision, in one sentence. Nothing lost, a definition of the title, a narration of the screen, or how it works fails.
4. Report the score as passing lines over all lines, in en and in zh, with each failing line as a finding (rule `DESIGN.md §Voice R<n>`). **Below 80% blocks the change**, whatever the severity of the single findings.

`check-copy.mjs` (section 6) catches the mechanical part first: a tooltip that repeats its text, a "This page…" opener, an echoed title. The rubric is for what it can't judge.

## 3. Findings format

```json
{
  "id": "R3-visual-012",
  "role": "visual",
  "severity": "P1",
  "surface": "/docs/components/dialog",
  "screenshot": ".review/r3/dialog/dark-zh-1440-worst.png",
  "rule": "api-spec 2.1 | DESIGN.md §Elevation | WIG forms",
  "what": "The footer buttons wrap onto two lines in Chinese at 390px.",
  "fix": "Let the footer stack vertically below sm and keep labels on one line."
}
```

| Severity | Meaning |
|---|---|
| P0 | Broken: crashes, unusable, unreadable, inaccessible to keyboard |
| P1 | Wrong: violates api-spec, DESIGN.md or WCAG 2.2 AA |
| P2 | Off: visibly inconsistent, misaligned, awkward in one mode/language |
| P3 | Polish: taste, nice-to-have |

## 4. Fixing

A **fixer** subagent, never the reviewer that found it, fixes a batch of findings, one commit per finding or per tightly related group, and pushes. The fixer re-takes the affected screenshots and attaches them to the commit message's body as paths.

## 5. Stop rule

"No problems" is defined as: **two review rounds in a row report no P0, P1 or P2 finding** across all roles. P3 findings are logged in `docs/ui-rewrite/polish.md` and do not block.

Without this rule the loop cannot end: a model asked to find problems always finds some.

## 6. Deterministic gates

These run in CI and before every review round; a reviewer does not spend time on what they catch:

- TypeScript, unit tests, Playwright behavior tests
- Lint: no palette utilities, no hex or `rgb()` in components, no raw `<button>` outside the kit, no `asChild`
- axe on every page
- Impeccable's deterministic detector (`impeccable` skill scripts)
- Copy: `packages/kit-site/scripts/check-copy.mjs` (redundant secondary text; blocks on a tooltip equal to its text, on "This page…"/"Manage your…" openers, on a page that reads as a spec and on a straight quote in an English UI string (baseline in `copy-baseline.json`, only shrinks), warns on the rest)
- Bundle and `.d.ts` size budgets
