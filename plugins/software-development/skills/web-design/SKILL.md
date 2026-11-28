---
name: web-design
description: 'Design and build web UI that holds its own beside the best products in its category: landing pages and websites, web apps, dashboards and admin tools, Workbench pages, and redesigns of an existing interface ("make this look better"). Study fitting references, commit to an art direction, design the task flow and every state, then render, critique and fix the result before handing it over. Use it whenever the deliverable is a page or screen people use in a browser; not for backend, CLI or other non-visual code.'
version: 2026.11.28.1
---

# Web Design

Whatever you build here will be judged next to the best product in its category, not next to other generated pages. Your job is to make something a strong product team would ship: a clear point of view, a task flow that is easy the first time and fast the hundredth, every state designed, and craft that survives a close look. You get there the way good designers do: study work better than yours before you start, decide a direction instead of accepting defaults, and look hard at what you built before you call it done.

This page is the workflow and the bar. The reference files hold the material:

| Read | When |
| --- | --- |
| [reference/references.md](reference/references.md) | Step 2, for every new page, app or redesign: exemplars by category and what each one teaches |
| [reference/craft.md](reference/craft.md) | Steps 4 to 6: rules for type, colour, space, shape, icons, imagery, motion, copy, states, interaction and accessibility, and the catalogue of AI-default tells |
| [reference/penguin-house-style.md](reference/penguin-house-style.md) | The user asks for PenguinHarness's own look, or a page that sits beside its site or docs |
| [reference/chat-interface.md](reference/chat-interface.md) | A conversational or docs-QA interface: streaming, thinking, citations, the composer |

## The bar

It is not done while any of these is true:

- It could be any product's page with the logo swapped: a centred hero over three feature cards and a gradient blob, a dashboard of four KPI tiles over a line chart.
- It wears defaults nobody chose: the stock Tailwind or component-library look, a shadow and a large radius on every box, indigo buttons, an eyebrow over every heading, emoji for icons.
- It exists only in its happy state: nothing for empty, loading, error, a long name or a thousand rows.
- Its copy could sit on any page ("Unlock your productivity"), or it carries invented logos, testimonials or numbers.
- It was only ever seen as code, or as one screenshot at one width.

It is done when, set beside your references, it looks like it belongs in their company; any choice in it can be explained by the direction in one sentence; one element is memorable and comes from the subject; a newcomer sees within five seconds what it is and what to do; and a close look (zoomed in, at phone width, in the empty state, in dark mode) finds care rather than defaults.

## Before you start

If the message only invokes this Skill without saying what to build, ask what they want to build. Once a build is requested, do **not** ask how it should look: choosing the direction is your job (step 3), and you state it rather than ask for approval. The only questions worth asking are *what to build* and, when the conditions below hold, *whether it runs as a Workbench or a standalone app*.

Stack and build order are decided the same way. For a full-stack request, build the frontend first against mocked data so the user sees the result early, then the backend behind it. When no stack is named, pick one and say which: a one-page request is a single self-contained HTML file; persistence is a single SQLite file or `localStorage`, caching lives in process memory, never Redis, MySQL or other infrastructure a one-line request did not ask for. In an existing project, its framework, components and tokens win.

Non-negotiable for ANY text input that sends on Enter: **never send while an IME composition is in progress** (check `event.isComposing`, falling back to `event.keyCode === 229`, on keydown). For Chinese, Japanese and Korean input methods that Enter only confirms the composed text, and sending on it fires half-typed messages.

### Workbench or standalone app?

PenguinHarness can host what you build as a **Workbench**: a page embedded beside the chat that opens full page too, served by this Agent with a server-side module of its own, instead of a separate project the user has to run and deploy. Ask which one the user wants when ALL of these hold:

1. The request is a web page, web app, dashboard or 工作台, anything with a UI in a browser.
2. The Workspace holds no existing project: no `.git` directory at `CWD` or above it inside the Workspace, and no project manifest at `CWD` (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `pom.xml`, `*.csproj`, `Gemfile`, `composer.json`). Check with the shell (`git rev-parse --show-toplevel`, `ls`). An existing project means the page belongs to it: build it there without asking.
3. The request does not already say which one it wants (a Workbench, or a separate project with its own server).
4. The user memory index in your context has no `workbench-or-app` line. If it has one, follow it without asking.

Ask with one sentence and one `choice` block (the a2ui Skill applies: run its check on the draft), then end the reply. Write it in the user's language. The Chinese form:

这个页面可以做成嵌在 PenguinHarness 里的 Workbench（工作台页面），也可以做成独立运行的外部应用。你想要哪种？

```a2ui
{ "type": "choice", "id": "workbench-or-app", "question": "做成 Workbench，还是独立的外部应用？", "options": [
  { "label": "是，做成 Workbench", "value": "做成 Workbench（内嵌页面）", "description": "嵌在对话旁的标签页，可全屏打开；由本 Agent 托管，不用另起服务。", "recommended": true },
  { "label": "否，做独立应用", "value": "做成独立的外部应用", "description": "在工作区新建一个项目，自带启动命令，可以单独部署。" },
  { "label": "每次都是", "value": "做成 Workbench，以后都这样，不用再问", "description": "把这个偏好记进用户记忆，下次不再问。" },
  { "label": "每次都否", "value": "做成独立应用，以后都这样，不用再问", "description": "把这个偏好记进用户记忆，下次不再问。" }
] }
```

In English the labels are "Yes, a Workbench", "No, a standalone app", "Always a Workbench" and "Always a standalone app", with values in the same sentence form ("Build it as a Workbench (an embedded page)", "Build it as a standalone app", "Build it as a Workbench, and always do so without asking", "Build it as a standalone app, and always do so without asking").

On the answer:

- **Workbench**: read the `penguin-plugin` Skill (its SKILL.md in full) and build it there, following this Skill's workflow inside the host's design system (see *Fit the medium*).
- **Standalone app**: scaffold a project in the Workspace as this Skill describes.
- **An "always" answer**: first save it to user memory, then build. Write `<user memory dir>/workbench-or-app.md`:

  ```markdown
  ---
  name: workbench-or-app
  description: Default for new web pages and 工作台 — Workbench (embedded) or standalone app
  updated_at: <YYYY-MM-DD>
  ---
  **Default:** Workbench | standalone app.
  **Why:** the user answered "每次都是" / "每次都否" on <date>.
  **How to apply:** when a web page or 工作台 is requested in a Workspace with no existing project, build the default without asking. The user can change it by asking.
  ```

  and add a line to `memory/user/MEMORY.md`: `- [Web pages: Workbench or app](workbench-or-app.md) — default <Workbench|standalone app>, set <date>; applies when the Workspace has no project`. If memory is not writable in this conversation (a sandboxed Session), say so in one sentence and build what the user chose this time.

## The workflow

### 1. Understand the job

Name, in a sentence each: who uses this; the one task they come to do (for a landing page, the one thing a visitor must understand and the one action to take); and how often (once, daily, all day). Note the medium (*Fit the medium*) and whatever the user has already fixed: a brand, existing screens, a framework, copy, data.

### 2. Study before you build

Place the product in a category of [reference/references.md](reference/references.md) and pick two or three references: at least one best-in-class product of the same category, and one from outside it for the craft this product needs most (density, typography, motion, states, onboarding). For each, write the one or two lessons that apply here as rules you will follow ("status is an icon shape plus a word, never a colour alone"), not adjectives ("clean", "modern").

For a standalone page or a redesign, when the agent browser is available (below), open one or two of them and keep a screenshot: putting it beside your own capture later is the fastest calibration there is. Without a browser, `penguin tools fetch` (when `penguin tools list` shows it) can still read a design system's pattern page. Keep the study in proportion: minutes, not the whole task. Take the principle; never copy a layout wholesale, nor its copy, logo, imagery or brand colours.

### 3. Commit to a direction

Before writing code, sketch two or three distinct directions in a line each and keep the one the subject supports best; the first idea that comes is usually the most common one. Then write the chosen direction down:

```text
Direction:  two to four words that name it ("quiet ledger", "field notebook", "night-shift console")
References: <reference>: <lesson>; <reference>: <lesson>
Type:       display and text families (at most two) and the size scale
Colour:     the neutral ramp, one accent and what it marks, the status tones
Space:      base unit, scale, density (row height for a tool, section rhythm for a page)
Shape:      radius scale; depth from hairlines or from shadows, rarely both
Motion:     what moves, how long, which easing
Imagery:    what pictures there are and where they come from
Voice:      three words and one sample line of real copy
Signature:  the one element a visitor will remember, drawn from the subject
Rationale:  one paragraph: why this fits this product and audience, and what it deliberately leaves out
```

Give it in your reply in a few lines before you build, so the user can redirect early, and keep it as a comment at the head of the main stylesheet so a later pass keeps the same direction. Then hold to it. When the user names a style, lean into it fully; when they want PenguinHarness's own look, the direction is [the house style](reference/penguin-house-style.md). When the aesthetic is open, draw it from the subject's own materials, place and audience, never from what generated pages usually look like (craft.md lists those reflexes).

### 4. Design the flow and the states

Before any decoration:

- Walk the primary task end to end on realistic data: what the user sees first, each step, and what confirms it worked. Remove a step before you style one.
- List every state each surface can be in and design it: first use and empty, loading, error (the input kept, a way to retry), success, partial data, offline where the page talks to a server, long names and long text, one item and a thousand, a disabled control (and why it is disabled).
- Decide the keyboard path (tab order, visible focus, Enter, Esc, shortcuts where a tool is used every day) and the pointer path (hover, press, drag).
- Decide how the layout changes from a 360px phone to a 1920px desktop: what stacks, what collapses, what scrolls in its own box.
- Write the real copy, in the product's voice and in the language of the user's request. Placeholder text never ships.

### 5. Build

Tokens first (custom properties on `:root`, or the framework's theme), then structure in semantic HTML, then components, content, and motion last. Use only token values. Apply [reference/craft.md](reference/craft.md) while you build; it costs less than fixing afterwards.

### 6. Render, critique, fix: at least twice

Look at what you built the way the user will:

1. Serve it (the project's dev server, or `python3 -m http.server` for static files) and capture the first viewport and the full page at 1440×900, 768 wide, a 390×844 phone, dark mode when there is one, and the empty and error states (empty or fail the mock data to reach them).
2. Put each capture beside your references and against the direction, and write down the three weakest things, concretely: "the headline wraps to four lines on the phone", "the totals column is not aligned", "the empty state is a blank box".
3. Fix them, capture again, and repeat. Two rounds is the minimum; stop when what remains is polish, not structure.

Capture with whichever of these you have, and keep the captures out of what you deliver (your scratchpad, or a `shots/` folder you remove before handing over):

- **The agent browser**, when `penguin browser status` says `available`: `penguin browser open <url>`, then `penguin browser screenshot -o shots/desktop.png` (add `--full-page` for the whole page). Emulate a phone with `penguin browser cdp Emulation.setDeviceMetricsOverride --params '{"width":390,"height":844,"deviceScaleFactor":2,"mobile":true}'` and dark mode with `penguin browser cdp Emulation.setEmulatedMedia --params '{"features":[{"name":"prefers-color-scheme","value":"dark"}]}'`, and undo both when done (`Emulation.clearDeviceMetricsOverride`; `Emulation.setEmulatedMedia` with `{"features":[]}`). The user can see this tab. It runs on the user's machine, which may not be the one you run on: if it cannot reach your address, use a headless browser.
- **A headless browser** on your machine: Playwright where the project has it or it can be installed (`npx -y playwright screenshot --viewport-size=390,844 --color-scheme=dark --full-page <url> shots/phone-dark.png`, after `npx -y playwright install chromium` if it reports no browser), or an installed Chrome, Chromium or Edge (`<browser> --headless=new --hide-scrollbars --window-size=1440,900 --screenshot=shots/desktop.png <url>`).
- **Read every capture** with `read_file`. A model that sees images gets the picture; otherwise the Project's vision model describes it, so ask it pointed questions: what draws the eye first, whether any text is clipped or overlapping, what looks unfinished.
- **When nothing can render**, say so in the reply, review the code against the checklist below instead, and tell the user exactly what to look at. Never claim to have seen what you did not render.

After each pass, also read the browser console and the tail of the dev server's log (never the whole file), and fix every error before you show the page.

## Fit the medium

The bar is the same everywhere. Where the ambition goes depends on where the page lives:

- **A Workbench page inside PenguinHarness.** The host owns the look: its theme packs set type, colour, radii and motion, and the page follows them through the `@prismshadow/penguin-ui` components and the host's `--ui-*` or `--wb-*` tokens (the `penguin-plugin` Skill's *Theme* section). Bring no fonts, palette, gradients or hero of your own, and leave the page body transparent. Put the ambition where the host cannot: the shortest path through the task, density right for a tool used every day, clear hierarchy, every state, keyboard support, precise copy, and micro-interactions within the theme's own motion. The test: it passes for a first-party page of the app, and it bears comparison with the best dedicated tool for the same job.
- **A standalone app, tool or dashboard.** Full art direction, at product density. Open straight onto the working surface: no marketing hero in front of the data, the list or the editor. The direction lives in the type, colour and space of the navigation, tables, forms and charts, not in ornament.
- **A landing page or website.** Full art direction. A hero only where the page sells or tells something; news, docs, indexes and tools open with their content. Carry the first screen's ambition down to the footer instead of falling back to rows of cards, and show the real product (a real capture or a working demo) rather than an imitation of it.
- **An existing project, or "make this look better".** Capture the current state first and list what is wrong against the checklist. Keep what users already know (the information architecture, the brand colours unless asked otherwise) and extend the project's own components and tokens rather than adding a second system. Fix hierarchy, spacing and states before surface styling, and show before and after.

## Ship complete

Every delivery, even from a one-line request, has all of this without being asked:

- `<html lang>` matching the UI's language (the language of the request), `<meta name="viewport" content="width=device-width, initial-scale=1">` and a real `<title>`. Code identifiers, class names and comments stay English.
- A mobile-first layout with no horizontal scroll at any width, and touch targets of at least 44px.
- Light and dark both designed for anything used for long stretches (a tool, a dashboard, a chat), following `prefers-color-scheme` with a persisted toggle. A marketing page may commit to one theme when its direction calls for it.
- Loading, empty, error and success states on every async surface; never a blank region, a silent failure or `alert()`.
- A keyboard path: visible `:focus-visible`, Esc closing the topmost overlay and returning focus to its trigger, Enter submitting (IME-safe as above).
- Semantic landmarks and headings in order, a label on every field, `alt` on images, `aria-label` on icon-only buttons, and `prefers-reduced-motion` honoured.
- No third-party requests at run time: fonts, icons, images and scripts are local files or inline, and there is no analytics. A CDN can be slow or blocked where the user is; Google Fonts, for one, does not load from mainland China.

## Before you hand over

Every line must hold, or the reply says which does not and why:

- [ ] The direction is stated, each choice follows from it, and the signature element is there.
- [ ] Nothing from the AI-default catalogue in [reference/craft.md](reference/craft.md) is left.
- [ ] The primary task works end to end on realistic data, and every word of copy is real, specific and in the product's voice.
- [ ] Every state from step 4 is designed, and each was captured and looked at.
- [ ] Type: at most two families, one size scale, tabular figures where numbers align or change, lines under about 75 characters, nothing under 12px.
- [ ] Colour comes from tokens; text contrast is at least 4.5:1 (3:1 for large text, control edges and meaningful icons), and colour never carries a meaning alone.
- [ ] Spacing comes from the scale, edges align, nested radii are concentric, and there is one depth language.
- [ ] One icon family at one stroke weight; no emoji as icons.
- [ ] Motion explains something, interface feedback takes 100–300ms, only transform and opacity move, and reduced motion stills it.
- [ ] Captured at 390, 768 and 1440 wide, and in dark mode: no overlap, clipped text, horizontal scroll or layout shift.
- [ ] Everything works from the keyboard alone, and focus is always visible.
- [ ] The browser console and the server log are clean.
