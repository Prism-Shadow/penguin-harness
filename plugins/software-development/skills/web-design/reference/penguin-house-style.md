# The PenguinHarness house style

PenguinHarness's own visual language, distilled from its landing page and Web App. Choose it as the direction when the user asks for the PenguinHarness look, or for a page that sits beside its site or docs. It is one complete direction among many, not the default: everything else in the workflow (study, flow, states, critique, the checklist) still applies.

Inside the app, a Workbench page does not copy these values: it takes the live theme from the host (the `penguin-plugin` Skill's *Theme* section), which follows the user's theme pack, accent and light or dark choice.

The idea is **GitHub-style simplicity**: solid backgrounds, 1px borders instead of shadows, system fonts, one blue accent used sparingly. Depth comes from hairline borders, not shadows or gradients; dark mode is pure black, not navy. One packaged alternative exists, the **paper editorial** theme below, for a warm, print-like feel; pick one per product and never mix them.

## Design tokens

```css
:root {
  color-scheme: light;
  /* Brand blue: the only accent family. Use sparingly: links, small marks, tints. */
  --brand-50: #e8f0fe; --brand-100: #d2e3fc; --brand-300: #8ab4f8; --brand-500: #4285f4;
  --brand-600: #1a73e8; /* accent text/icons in light mode */ --brand-700: #0b57d0; /* links on white */
  /* Neutrals (Tailwind gray) */
  --gray-50: #f9fafb; --gray-100: #f3f4f6; --gray-200: #e5e7eb; --gray-300: #d1d5db;
  --gray-400: #9ca3af; --gray-500: #6b7280; --gray-600: #4b5563; --gray-900: #111827;
  --bg: #ffffff; --surface: #ffffff; --border: var(--gray-200); --control-border: var(--gray-300);
  --fg: var(--gray-900); --fg-muted: var(--gray-600); --fg-faint: var(--gray-500);
  --accent-bg: #111827; --accent-fg: #ffffff; /* primary buttons are near-black, not blue */
  --radius-control: 6px; /* buttons, inputs, chips */ --radius-card: 12px; /* cards, panels */
  --ease: cubic-bezier(0.2, 0.7, 0.3, 1);
}
.dark {
  color-scheme: dark; /* pure black, no blue tint */
  --bg: #000000; --surface: #0d0d0d; --border: #1f1f1f; --control-border: #303030;
  --fg: #f3f4f6; --fg-muted: #9ca3af; --fg-faint: #6b7280;
  --accent-bg: #f3f4f6; --accent-fg: #111827; /* primary button inverts to light */
  --brand-600: #8ab4f8; --brand-700: #8ab4f8; /* brand text flips to the 300 tone */
}
```

- Toggle dark mode with a `dark` class on `<html>` (persist the choice; default to `prefers-color-scheme`).
- Primary buttons are **neutral black/white**, never blue fills. Brand blue is reserved for accents: links, small status marks beside their words, `--brand-50` tinted chips.
- Pills, badges and dots use `border-radius: 9999px`; everything else uses the two radii above. No gradients or elevation shadows on content (modals excepted; flat focus rings drawn with `box-shadow` are fine).

## Typography

System fonts only, no font files. The CJK entries matter (a bilingual product):

```css
body { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto,
       "PingFang SC", "Microsoft YaHei", sans-serif; -webkit-font-smoothing: antialiased; }
code, pre, kbd { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
```

Headings are always `font-weight: 600` with `letter-spacing: -0.025em`: nothing heavier, no thin weights. Scale: page or hero title 30–36px; section title 24–30px; card title 16–18px; body 14px / line-height 1.5; captions 12px in `--fg-faint`; code 13px / line-height 1.85. Hierarchy comes from weight, size, spacing and hairlines, never from coloured blocks. Labels are sentence case: no uppercase or letter-spaced labels, and no eyebrow above a section title.

## Components

- **Primary button**: `background: var(--accent-bg); color: var(--accent-fg); border-radius: 6px; padding: 6px 12px; font-size: 14px; font-weight: 500;` hover `opacity: .9`. Large call-to-action variant: height 44px, radius 8px, padding 0 20px.
- **Secondary button**: white or `--surface` background, `1px solid var(--control-border)`, the same paddings; hover swaps the background to `--gray-100` (dark `#1f1f1f`).
- **Card**: `border: 1px solid var(--border); border-radius: 12px; background: var(--surface); padding: 24px;` hover changes **only the border colour** (one step darker): no lift, shadow or scale. Cards in one grid share the same padding and stretch to equal height.
- **Input / textarea**: `border: 1px solid var(--control-border); border-radius: 6px; padding: 8px 12px;` focus darkens the border one step and adds `box-shadow: 0 0 0 2px rgb(156 163 175 / .3)`; no default outline stacked on top.
- **Pill chip**: `border-radius: 9999px; border: 1px solid var(--border); padding: 4px 10px; font-size: 12px; color: var(--fg-muted);` hover background `--gray-50`. Brand-tinted variant: `--brand-50` background, `--brand-700` text.
- **Sticky nav**: `height: 56px; border-bottom: 1px solid var(--border); background: color-mix(in srgb, var(--bg) 85%, transparent); backdrop-filter: blur(8px);` logo 28px and product name 15px semibold.
- **Code block**: a `--gray-50` (dark `--surface`) card with a bordered header row (a mono 12px label and a copy button) over a mono 13px body.
- **Long list**: any list, log or table that can grow lives in a bounded box (`max-height: 24rem; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--control-border) transparent;`), so the page never scrolls because of it.
- **Skeleton**: a region that is loading shows grey blocks in the shape of its content (`--gray-100`, dark `#1f1f1f`, radius 6px, a soft opacity pulse); dots and spinners are for actions, skeletons for regions.
- **Toast**: confirms a user action (saved, copied, deleted): fixed bottom-right (bottom-centre on a phone), `--surface` background, `1px solid var(--border)`, radius 8px, padding 10px 14px, 13px, `role="status" aria-live="polite"`; rises in, dismisses itself after 3–4 s, newest at the bottom. Never a browser `alert()`.
- **Focus**: `:focus-visible { outline: 3px solid rgb(107 114 128 / .4); outline-offset: 2px; }`.

## Motion

One easing everywhere, `var(--ease)`, at 120–280ms. Entrances rise in (`translateY(10px)` with a fade, 280ms, siblings staggered by 40ms); overlays fade (120ms); every clickable element has a hover state; hover feedback is **colour only** (`transition: color, background-color, border-color 150ms`), never a transform. Always include:

```css
@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
```

## Page layout (marketing and landing)

Content width `max-width: 72rem`, gutters 16–24px; section rhythm `padding: 64–96px 0`. A section header is a centred title (30–36px, weight 600) and one line of subtitle in `--fg-muted`, with no eyebrow; then a card grid (`gap: 20px`, two or three columns, one on a phone). Hero: centred logo and name, a headline with at most one brand-coloured word, and a primary and a secondary button. The single column is the base and a `min-width: 640px` query adds the grid.

## Opt-in theme: paper editorial

A second complete language (warm paper tones, serif display headings, mono micro-labels) for a warm, editorial, print- or magazine-like feel. Light only: if the product needs dark mode, use the default language instead.

```css
:root {
  color-scheme: light;
  --paper: #f7f4ee; /* page bg */ --panel: #eeebe4; /* side panels */ --card: #fffdf9;
  --ink: #262421; --muted: #716d67; --line: #ded9d0; /* warm hairlines */
  --accent: #d6663f; --accent-deep: #9e462b; /* the only accent; deep tone for text/links */
  --live: #547567; /* status green: live marks and retrieval notes only */
}
```

- **Serif display over sans body**: hero and panel titles use system serifs (`Georgia, "Times New Roman", "Songti SC", "Noto Serif SC", serif`), weight 400–500, `letter-spacing: -.04em`, hero `clamp(38px, 5vw, 62px)`, with exactly one word wrapped in an accent-coloured `<em>`. Body text stays on the default sans stack, 13–14px / line-height 1.7.
- **Mono micro-labels**: kickers, example numbering (`01`), status values and citation numbers in 12px uppercase monospace, `letter-spacing: .1–.18em`, in `--accent-deep` or `--muted`. The serif-against-mono contrast is this theme's hierarchy tool, in place of the default theme's ladder of weights and sizes, and the one place this house style uses uppercase labels.
- **Tighter radii, warm shadows**: cards, buttons and source rows take 4–5px radii (pills stay 9999px). Unlike the default language, soft warm-tinted shadows belong here: the composer `box-shadow: 0 14px 40px rgb(65 50 39 / .09)`; an example card may lift `translateY(-2px)` on hover and gain `0 10px 28px rgb(62 49 40 / .07)`.
- **Signature shapes**: the brand mark is an `--accent` square with one tight corner (`border-radius: 11px 11px 11px 4px`) holding a white serif initial; user chat bubbles echo it with `border-radius: 3px 14px 14px 14px`. The empty-state flourish is that mark in a circular medallion ringed by one or two offset half-circle hairlines (`clip-path: inset(0 50% 0 0)`), this theme's counterpart of the default dot grid.
- **Buttons**: primary is an `--accent` fill (hover `--accent-deep`; icon-only send buttons go circular); secondary stays a hairline border on `--card` or white. Links use `--accent-deep`.
