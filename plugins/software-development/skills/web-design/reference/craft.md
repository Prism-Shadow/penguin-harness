# Implementation notes

Start with the [task and space budget](layout.md). For an embedded view, apply the host's controls, theme, spacing and type scale first. The type and palette recipes below apply where you own those choices.

## Typography

- **At most two families**: one versatile family across its weights, or a display face with a text face. A monospace third only for code, terminals or docs; prices, timers and table figures take `font-variant-numeric: tabular-nums` on the text face instead.
- **Choose for character, from the direction**: a neo-grotesk for a precise tool, a humanist sans for a friendly product, a geometric sans for a confident brand, a serif for editorial or premium, a mono for a technical identity. Inter at every size is a default, not a choice. Open-licence (SIL OFL) families to start from: Inter, Geist, IBM Plex Sans / Serif / Mono, Source Sans 3, Source Serif 4, Manrope, DM Sans, Space Grotesk, Hanken Grotesk, Bricolage Grotesque, Instrument Sans / Serif, Fraunces, Newsreader, Literata, JetBrains Mono.
- **Self-host fonts**: download the woff2 files into the project (or install `@fontsource/<family>`) and declare them with `@font-face` and `font-display: swap`. Preload only the one or two files the first screen uses.
- **A single-file page** embeds its one or two woff2 files as `data:` URLs in the `@font-face` rules, or uses a system stack.
- **System stacks** when nothing can be downloaded; chosen well, they still have character. A stack falls back to whatever the machine has (DejaVu on many Linux systems), so look at the capture: if it shows a face you would not have chosen, embed the font instead.
  - neo-grotesk: `Inter, Roboto, "Helvetica Neue", "Arial Nova", "Nimbus Sans", Arial, sans-serif`
  - humanist: `Seravek, "Gill Sans Nova", Ubuntu, Calibri, "DejaVu Sans", sans-serif`
  - geometric: `Avenir, "Avenir Next", Montserrat, Corbel, "URW Gothic", sans-serif`
  - transitional serif: `Charter, "Bitstream Charter", "Sitka Text", Cambria, serif`
  - old-style serif: `"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, serif`
  - mono: `ui-monospace, "SF Mono", "Cascadia Code", "JetBrains Mono", Menlo, Consolas, monospace`
- **CJK**: never ship a CJK web font to a page (a full one is megabytes). Put the Latin face first and the system CJK faces after it: sans `"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`, serif `"Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", SimSun, serif`. CJK paragraphs take line-height 1.7–1.8, no negative letter-spacing and no italics.
- **Choose type by role.** Use a small set of sizes, usually up to three in a working section, with weight and contrast for hierarchy. Measure the label, its line box and the row separately. A modular scale can suit an editorial page. Multiplying up from a 12px caption in a short inspector can push the action off screen. Keep user scaling and the [reading hierarchy](layout.md) intact.
- **Reading and display.** Start Latin paragraphs around 1.45–1.6 with 45–75 characters per line where space allows (`max-width: 65ch`). Aim for about 30–40 characters in CJK. Keep these as upper bounds in narrow tools. Set headings to fit their actual glyphs and check multiline wraps at increased text size.
- **Display type**: tighten large Latin type (about −0.01em at 32px to −0.04em at 80px and above); `text-wrap: balance` on headings and `text-wrap: pretty` on paragraphs; write a headline to fit instead of breaking it with `<br>`.
- **Case and weight**: sentence case for headings, buttons, labels and table headers; no letter-spaced all-caps labels unless the direction is editorial and uses them deliberately. Two or three weights. Hierarchy comes from size, weight and space first, colour last.
- **Numbers**: tabular figures in tables, totals, timers and counters; numeric columns right-aligned with their decimals lined up; values formatted for the locale with `Intl.NumberFormat` and `Intl.DateTimeFormat`; a unit smaller or quieter than its number; a true minus sign (−); recent times relative ("3 min ago") with the exact time on focus or in details.
- **No shift while fonts load**: give the fallback matching metrics (`size-adjust`, `ascent-override`) or pick a fallback of similar width, and never hide text until the font arrives.

## Colour

- **One neutral ramp, one accent, status tones**: a ramp of eight to ten steps, pure grey or tinted a few degrees toward the accent's hue; one accent for the primary action, the selection and links; success, warning, danger and info used only for state. Most of the screen is neutral.
- **Semantic tokens** (`--bg`, `--surface`, `--surface-raised`, `--border`, `--text`, `--text-muted`, `--accent`, `--accent-text`, `--danger`, ...) over the ramp, and components use only tokens. With Tailwind, put the tokens in its theme (`@theme`); a stock palette class in markup (`bg-indigo-600`, `text-gray-500`) is a default that slipped through.
- **Contrast is measured, not eyeballed**: text at least 4.5:1; large text (24px, or 19px bold) at least 3:1; control edges, focus rings and meaningful icons at least 3:1 against what is behind them. Muted text is where it fails most often:

  ```js
  // WCAG 2 contrast ratio of two #rrggbb colours.
  const lum = (hex) => {
    const [r, g, b] = hex.match(/\w\w/g).map((c) => {
      const v = parseInt(c, 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  contrast("#9ca3af", "#ffffff"); // About 2.54, too faint for text
  ```

- **Colour never carries a meaning alone**: a state is a word, or an icon whose shape says it, with its colour on top.
- **Dark mode is designed, not inverted**: surfaces lighten as they rise (shadows barely show), accents lose some saturation, long reading text is off-white rather than `#fff`, and every pair is measured again. Pure black is a choice (an OLED product, a house style), not a default.
- **A gradient needs a job**: the shape of data, a state in transition, or one deliberate brand signature. Never atmosphere: no glows, blurred blobs, gradient text on every heading, or glass over nothing.
- **Take the palette from the subject**: its materials (paper, steel, soil, ink, sea), its place and its audience. The reflexes to avoid unless the brief asks for them: indigo or violet on white, purple-to-pink gradients, neon on dark slate for anything "tech", cream and terracotta for anything "warm" or "craft", paper neutrals with a forest-green accent and a serif display for anything "calm".

## Space and layout

- **Use a spacing scale.** Reuse existing tokens. For a new site start with a 4px step and smaller adjustments for close pairs. Use the tight end for repeated rows and reserve large section intervals for a landing page.
- **Proximity shows structure**: the space inside a group is clearly smaller than the space between groups, about half or less.
- **Align, then check the alignment**: text left edges line up down the page, numbers line up on their decimals, a form's labels and fields share columns.
- **Optical over geometric**: an icon beside text centres on the text's cap height, not on its line box; a play triangle sits slightly right of centre; round and pointed shapes overshoot flat ones; a row's leading icon hangs so its text lines up with the text above.
- **Set density using [the first task](layout.md).** Compare complete visible rows and the distance to the first decision at the same container size. Group controls by proximity and let a long label change the layout.
- **Widths are caps.** A form can use a 480–640px reading column where available. Let it fill a smaller container. Wide working surfaces can use the space for comparison.
- **Space and rules before boxes**: a card is an object the user acts on, not a frame for every section, and never sits inside another card.
- **The opening fits the format**: news, docs, dashboards, indexes and tools open with their content; a hero belongs to pages that sell or tell. A hero is not a two-column template of headline, paragraph, two buttons and a stat strip beside a picture: let the headline or the product take the width.
- **Responsive from the content out.** Use container queries inside a shared window and viewport queries for the whole page. Check 360, 390, 768, 1024, 1280, 1440 and 1920, plus the [actual pane](review.md). A wide table scrolls inside its own box with a sticky first column when useful or becomes stacked rows when comparisons still work.

## Shape and depth

- **One radius scale** (such as 4, 8, 12, 16 and full), chosen by the direction: tight radii read precise or editorial, larger ones friendly. Full pills only for things that are pills: tags, toggles, avatars.
- **Nested corners are concentric**: the inner radius is the outer radius minus the padding between them (16 outside, 8 of padding, 8 inside). A rounded box that clips its content does the clipping on the element that draws the radius.
- **A control's fill, border, hover and selected states live on one element**, so its radius paints all of them.
- **One depth language**: a card is a quiet fill or a hairline, never an edge with a small shadow. Under the pointer its ground changes; it doesn't lift. Only what floats has a shadow, and a soft, wide one: a menu, a dialog, a thing being dragged. Shadows come in layers (a tight contact shadow and a soft ambient one), take their tint from the surface below, and mean elevation: dialogs and popovers above the page.

## Icons and imagery

- **One icon family at one stroke weight** (Lucide, Phosphor, Heroicons, Tabler), inlined as SVG with `stroke="currentColor"`, sized by role: 16px in dense rows, 20px in buttons, 24px in navigation. No emoji as interface icons, and no icons in tinted circles as decoration.
- **Real imagery**: captures of the actual product (at 2×, framed the same way), the user's own photos, images from the Project's image tool (`penguin tools t2i '<brief>' --aspect-ratio 16:9 --out images --json` when `penguin tools list` shows one), made in one consistent style at the aspect ratio of their container, or drawing of your own in SVG and CSS. Never a hot-linked stock URL, a grey placeholder box in a delivery, or a path on your own machine.
- **Text over an image** sits in a clear area of the image, or over the least scrim that brings it to 4.5:1, measured on the actual pixels.
- **Images keep their space**: `width` and `height` or `aspect-ratio` on every image so nothing moves when it loads; `loading="lazy"` below the first screen.

## Charts and data

- Choose the chart by the question: bars to compare, lines for change over time, a table when the reader needs exact values; pies only for two or three parts of a whole, never 3D.
- A chart's title states what it shows or finds; label lines and bars directly instead of a legend where they fit; a bar axis starts at zero, and the bars of one list are equally long when full, whatever stands beside them.
- One highlight colour against greys says what matters; a categorical palette only when the categories are the point.
- Hover or focus shows the exact value and its date; an empty chart says why it is empty; a sparkline in a table row is often worth more than a chart of its own.

## Motion

- **Motion explains**: where something came from, what changed, that work is happening. Motion that explains nothing comes out.
- **Durations**: 100–150ms for hover and press, 150–250ms for menus, popovers and toasts, 250–400ms for panels and large moves; exits about a third faster than entrances.
- **Easing**: ease-out for entering (`cubic-bezier(0.2, 0.8, 0.2, 1)`), ease-in for leaving, ease-in-out for moving across the screen, a spring for what the pointer drags. Never linear for interface motion and never `transition: all`: name the properties.
- **Only cheap properties**: animate `transform`, `opacity` and `clip-path`, never width, height, top or left. The one layout exception is a fold, which animates `grid-template-rows` from `0fr` to `1fr` so its content is laid out once.
- **Feedback within 100ms** of every input; local changes apply optimistically; skeletons only for waits longer than about 300ms; a progress bar with a real value for anything longer than a few seconds.
- **No idle loops, parallax for its own sake or hijacked scrolling**; scroll-linked storytelling only on a page that tells a story, never in a tool.
- **Reduced motion**: under `prefers-reduced-motion: reduce`, movement becomes a fade or nothing, and the resting state is fully visible without JavaScript (never stuck at `opacity: 0`).
- **Check motion in motion**: slow it down (DevTools' Animations panel at 10%, or CDP `Animation.setPlaybackRate`) and look at the frames in between.

## Copy

Read the page as someone who never saw the build instructions. If a demo ends with “No tracking. Generated locally.”, remove that note and the space it occupied. A working preview can end at the preview. If the visitor genuinely needs to know what happens next, be specific at the point of action. For example, “Closing this tab discards your edits” belongs beside an unsaved draft when that is how the editor works.

- Say what the product does, for whom and with what. A headline states the benefit in the reader's words; supporting copy is one or two short lines.
- A button is a verb and its object ("Create invoice", "Export CSV"), never "Submit" or "Click here"; one primary action per view, and an action repeated in rows or cards is quiet.
- An error says what happened and what to do, in plain words, beside where it happened ("Card declined. Try another card, or ask your bank."), never a code or a stack trace.
- An empty state says what will appear here and offers the first action ("No orders yet. They appear here when a customer checks out.").
- A placeholder says what to type or what leaving it blank does; it never repeats the label and never replaces it.
- No filler ("seamless", "elevate", "unlock", "supercharge", "revolutionize", "cutting-edge", "built for the modern team"), no stacks of adjectives, no invented testimonials, customer logos or statistics. Numbers in a demo are plausible and agree with each other across the page.
- Sample data looks real: names of varied length (one very long, one in Chinese), amounts of different magnitudes, an item with no image, dates from last week and last year.
- Read each sentence that names a condition or a place against the code and the page: “below 6” is wrong when 6 counts too, and “the list below” when it stands beside.
- Write in the user's language. Chinese copy uses full-width punctuation and a space between Chinese and Latin words or numbers.

## When a result goes missing

Open a new account. The blank space can explain what will appear and offer the first useful action. Now search for a name with no matches. The same blank space should keep the query and offer to clear it. Returning a single match should leave an intentional row, with the same alignment as a long list. For a large collection consider a sticky header, search, filters, pagination or virtualisation and bulk actions where useful.

Slow down one request. Keep the last good values visible while refreshing. A delayed skeleton can reserve the shape of a region on first load. Show progress in the control that started the action. If only one section fails, leave the rest usable. Explain what failed and put a retry beside it. Preserve input and explain any disabled action. When offline, show what is pending and resume only operations that are safe to replay.

Try deleting the wrong item. Name the object in a confirmation or offer an undo when removal is reversible. Let success be visible in the changed row itself. A purchase deserves a lasting receipt. A toast alone cannot tell a person which field to fix or whether they were charged.

## Interaction

- **Keyboard**: the tab order follows the visual order; honour the configured submit key, multiline input, IME and menu selection. Esc closes the topmost layer and returns focus to its trigger; arrow keys move inside menus, tabs and lists; a tool used daily has shortcuts for its frequent actions, shown in its menus and tooltips.
- **Pointer**: every interactive element has a hover and a pressed state; hit areas reach at least 24px on desktop and 44px on touch through padding beyond the glyph; nothing is reachable only by hovering on a touch screen.
- **Forms**: a label above each field (or beside it in a dense settings list), never a placeholder in its place; validate on submit, then live while the user fixes; the message under the field says how to fix it, and a long form adds a summary at the top that links to each field; everything typed survives an error and a dismissal, and nothing typed is changed or cut without a word (take `-5` or a text too long as it is, and refuse it under the field); the right `type`, `inputmode` and `autocomplete`; one primary button, disabled while its request is in flight so nothing is sent twice.
- **Settings**: a switch applies at once; typed fields save with a Save button that is enabled only once something changed; leaving with unsaved changes asks once.
- **Overlays**: menus and popovers are positioned against the viewport (`position: fixed` in a top layer, or the `popover` attribute), so no scrolling ancestor clips them, and they flip at the screen's edge. A dialog traps focus while open, returns it on close, and closes with Esc, a visible ×, and a click on the backdrop that starts and ends outside it (dragging a text selection out of the dialog must not close it); the page behind it does not scroll. Stacking comes from a named scale (sticky, dropdown, modal, popover, toast, tooltip), never from ad-hoc numbers.
- **Rows and buttons**: a button's label stays on one line (`white-space: nowrap`) and the row makes room for it, by wrapping or by truncating the text beside it; in a row the text gives way and the actions never do. Truncated text shows whole on hover or focus; no ellipsis hides text for good. A number stays with its unit, and a date in one piece (`white-space: nowrap`).
- **Tooltips** only where the words are not on screen: an icon-only control, truncated text, the exact time behind "3 min ago". Never the only home of essential information.
- **Status** is a labelled badge or an icon whose shape says the state, never a bare coloured dot.
- **No layout shift**: reserve the space of images, async content and scrollbars (`scrollbar-gutter: stable` on the part that scrolls, not on the page's root: there it stays as a bright strip beside a dialog's dimmed ground); hover never changes size or weight; content arriving above the reader never pushes what they are reading.
- **Choose the scroll owner.** A bounded workspace usually has one shrinking, scrollable body with a sticky header. Keep an independent scroll area only for a separate task or a genuinely two-dimensional view. Articles and landing pages can use document flow.

## Accessibility

- Semantic elements first: `button` for actions, `a href` for navigation, `header`, `nav`, `main` and `footer`, one `h1` and headings in order, lists as lists, tabular data as a `table` with `th` and `scope`.
- Every control has an accessible name: its visible label, or `aria-label` on an icon-only button; every image has `alt` (`alt=""` when decorative).
- A `:focus-visible` ring with 3:1 contrast and an offset, never removed.
- Async results are announced: status lines and toasts carry `role="status"`, a blocking error `role="alert"`.
- Zoom to 200% and larger text settings lose nothing; never `user-scalable=no`.

## Performance

- The first screen paints fast: no blocking scripts, the main image sized and preloaded, fonts limited to the files the first screen uses.
- Below the first screen, images load lazily and heavy media waits for interaction.
- JavaScript only where the page is interactive: a static page's content renders without it.

## When the page could belong to anyone

Hide the logo. A visitor looking at a page of gradients, tinted icons and identical feature cards may have no idea what the product does. Replace the weakest section with proof. For a font editor, put the same sentence in two weights and let people edit it. For a migration tool, show the change on an actual file. Continue that story down the page. End with links that lead somewhere.

In a working app the same problem often looks like four summary tiles, green percentages and a smooth chart. Try asking which account caused the change. A ranked list with the current and previous values on one shared baseline may explain more. Use the accent for the change that matters. Remove the decorative badge, heavy shadow or extra border and see if the relationship becomes clearer.

Several rules here (the opening that fits the format, the few-sizes discipline, the eyebrow and stat-strip tells) were prompted by Google's gemini-frontend-design skill (google-gemini/demolab, Apache-2.0); the text on this page is our own.
