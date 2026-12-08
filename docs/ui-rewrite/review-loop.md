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

## 2. Reviewer roles

Each role is a separate subagent with its own skills. A role reports only on its own dimension.

| Role | Looks at | Skills |
|---|---|---|
| Visual | Screenshots: hierarchy, spacing, alignment, density, color, typography, CJK rendering, dark mode | `impeccable` (critique), `frontend-design`, `emil-design-eng`, `baseline-ui` |
| API | Source against [api-spec.md](api-spec.md) and the shadcn/ui source of the same component | `shadcn`, `vercel-composition-patterns` |
| Accessibility | Screenshots of focus states, the axe report, keyboard walk-through | `fixing-accessibility`, `web-design-guidelines` |
| Motion | Short recordings or frame strips of open/close, hover, press | `review-animations`, `animation-performance`, `fixing-motion-performance` |
| Edge cases | Worst-case screenshots, overflow, truncation, empty and error states | `break-ui`, `impeccable` (harden) |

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
- Bundle and `.d.ts` size budgets
