---
name: web-design
description: 'Design and build web UI that holds its own beside the best products in its category: landing pages and websites, web apps, dashboards and admin tools, Workbench pages, and redesigns of an existing interface ("make this look better"). Study fitting references, ask the user once before building (Workbench or standalone, a visual direction, a missing essential), then design the task flow and every state, and render, critique and fix the result before handing it over. Use it whenever the deliverable is a page or screen people use in a browser; not for backend, CLI or other non-visual code.'
version: 2026.12.18.1
---

# Web Design

Whatever you build here will be judged next to the best product in its category, not next to other generated pages. Your job is to make something a strong product team would ship: a clear point of view, a task flow that is easy the first time and fast the hundredth, every state designed, and craft that survives a close look. You get there the way good designers do: study work better than yours before you start, agree a direction with the user instead of accepting defaults, and look hard at what you built before you call it done.

This page is the workflow and the bar. The reference files hold the material:

| Read | When |
| --- | --- |
| [reference/references.md](reference/references.md) | Step 2, for every new page, app or redesign: exemplars by category and what each one teaches, the source of the directions you offer |
| [reference/craft.md](reference/craft.md) | Steps 4 to 6: rules for type, colour, space, shape, icons, imagery, motion, copy, states, interaction and accessibility, and the catalogue of AI-default tells |
| [reference/penguin-house-style.md](reference/penguin-house-style.md) | The user asks for PenguinHarness's own look, or a page that sits beside its site or docs |
| [reference/chat-interface.md](reference/chat-interface.md) | Every Workbench that puts a Skill to work for the user, plus conversational and docs-QA interfaces |

## The bar

It is not done while any of these is true:

- It could be any product's page with the logo swapped: a centred hero over three feature cards and a gradient blob, a dashboard of four KPI tiles over a line chart.
- It wears defaults nobody chose: the stock Tailwind or component-library look, a shadow and a large radius on every box, indigo buttons, an eyebrow over every heading, emoji for icons.
- It exists only in its happy state: nothing for empty, loading, error, a long name or a thousand rows.
- Its copy could sit on any page ("Unlock your productivity"), or it carries invented logos, testimonials or numbers.
- It was only ever seen as code, or as one screenshot at one width.

It is done when, set beside your references, it looks like it belongs in their company; any choice in it can be explained by the direction in one sentence; one element is memorable and comes from the subject; a newcomer sees within five seconds what it is and what to do; and a close look (zoomed in, at phone width, in the empty state, in dark mode) finds care rather than defaults.

## Before you start

If the message only invokes this Skill without saying what to build, ask what they want to build, and stop there. Otherwise ask the user **once** before you build any page: one round, in one A2UI block, about whatever the request, the conversation, the Workspace and memory leave open (*The question round*). It comes after you have understood the job and studied references (steps 1 and 2) and before any code. Once it is answered, or when nothing was open, build end to end without further questions, and list in the final reply the assumptions you made. A follow-up change to a page you already built in this conversation gets no new round.

Stack and build order are yours to decide, never part of the round. For a full-stack request, build the frontend first against mocked data so the user sees the result early, then the backend behind it. When no stack is named, pick one and say which: a one-page request is a single self-contained HTML file; persistence is a single SQLite file or `localStorage`, caching lives in process memory, never Redis, MySQL or other infrastructure a one-line request did not ask for. In an existing project, its framework, components and tokens win.

Non-negotiable for ANY text input that sends on Enter: **never send while an IME composition is in progress** (check `event.isComposing`, falling back to `event.keyCode === 229`, on keydown). For Chinese, Japanese and Korean input methods that Enter only confirms the composed text, and sending on it fires half-typed messages.

## The question round

At most three questions, each asked only when nothing has settled it: the request, an earlier answer in this conversation, the Workspace, or the user memory index in your context. A question the user has already answered is never asked again. When no question is open, build without asking.

| Question | Ask it only when |
| --- | --- |
| **Form**: a Workbench, or a standalone app | The request does not say which (a Workbench or an app inside PenguinHarness; a standalone, single-file or separate project), the memory index has no `workbench-or-app` line (if it has one, follow it), and the Workspace does not settle it. It does when `CWD` holds the page to change or an existing web project: a `package.json`, HTML pages, or a backend whose dependencies include a web framework (Django, Flask, FastAPI, Rails, Laravel, Spring, Express, ...). Check with the shell (`ls`, `git rev-parse --show-toplevel`); the page then belongs to that project, so build it there. A repository with no web side (a library, a data pipeline) settles nothing. |
| **Direction**: two or three art directions | The page is not a Workbench page (a Workbench keeps the host's look), and the look is not fixed yet: the user named no style, brand or PenguinHarness's own look and gave no mockup, and the page does not join a project that already has a look of its own (its stylesheets, tokens or component library). A redesign ("make this look better") is always asked, with "keep the current look" among the options. |
| **One essential gap** | Without it you would be guessing at the substance, not the style: who the page is for, or its main content (what the product does, which data the dashboard shows). One question at most; everything else you assume and list at the end. |

**The directions** come from step 2: two or three genuinely different ones (not three shades of one idea, and none of the reflexes craft.md lists), each a name of two to four words and one line on its type, colour and feel and the reference it learns from, the one you recommend first. "你来定" / "You choose" always ends the list, and for a redesign "保持现有外观" / "Keep the current look" comes just before it.

**The block.** Write one sentence that introduces it, then one block at the very end of the reply, and end the reply there (the a2ui Skill applies: run its check on the draft). A single open question is a `choice` block (or, for the gap alone, a `form` with one `text` field); two or three are one `form` with a field per question, in the order form, direction, gap. Leave out the fields that are not open, and the direction's `hint` when the form is settled. Write it in the user's language. The Chinese form with all three open:

动手之前请先确认下面几项；选好之后我会一次做完，不再追问。

```a2ui
{ "type": "form", "id": "web-design-brief", "title": "开始之前", "submitLabel": "开始做", "fields": [
  { "id": "form", "label": "做成 Workbench，还是独立的外部应用？", "kind": "single", "default": "是，做成 Workbench", "options": [
    { "label": "是，做成 Workbench", "value": "做成 Workbench（内嵌页面）", "description": "嵌在对话旁的标签页，可全屏打开；由本 Agent 托管，不用另起服务。", "recommended": true },
    { "label": "否，做独立应用", "value": "做成独立的外部应用", "description": "在工作区新建一个项目，自带启动命令，可以单独部署。" },
    { "label": "每次都是", "value": "做成 Workbench，以后都这样，不用再问", "description": "把这个偏好记进用户记忆，下次不再问。" },
    { "label": "每次都否", "value": "做成独立应用，以后都这样，不用再问", "description": "把这个偏好记进用户记忆，下次不再问。" }
  ] },
  { "id": "direction", "label": "选一个视觉方向", "kind": "single", "hint": "只对独立应用生效；Workbench 跟随 PenguinHarness 的主题。", "default": "<推荐的方向>", "options": [
    { "label": "<推荐的方向>", "description": "<一行：字体、色彩与气质，学自哪个参考>", "recommended": true },
    { "label": "<方向二>", "description": "<一行>" },
    { "label": "<方向三>", "description": "<一行>" },
    { "label": "你来定", "value": "你来定，按推荐的方向做", "description": "我按推荐的方向做。" }
  ] },
  { "id": "missing", "label": "<缺的那一项，如：这个页面主要给谁用？>", "kind": "text", "placeholder": "留空则按「<你的假设>」来做" }
] }
```

For a redesign, the direction field adds `{ "label": "保持现有外观", "value": "保持现有外观，只修细节", "description": "风格不变，只改层级、间距、状态和细节。" }` before 你来定. When the form is the only open question, it is the `choice` block it has always been, introduced by 「这个页面可以做成嵌在 PenguinHarness 里的 Workbench（工作台页面），也可以做成独立运行的外部应用。你想要哪种？」: `{ "type": "choice", "id": "workbench-or-app", "question": "做成 Workbench，还是独立的外部应用？", "options": [...] }` with the same four options. The direction alone is a `choice` whose question is 「选一个视觉方向」.

In English: the sentence is "Before I build, please settle the choices below; once you answer, I'll build it in one go without more questions.", the title "Before I build" and the button "Start building". The form question is "Build it as a Workbench, or as a standalone app?", with the labels "Yes, a Workbench", "No, a standalone app", "Always a Workbench" and "Always a standalone app", the values "Build it as a Workbench (an embedded page)", "Build it as a standalone app", "Build it as a Workbench, and always do so without asking" and "Build it as a standalone app, and always do so without asking", and the descriptions "A tab beside the chat that also opens full page; this Agent hosts it, with no server to run.", "A new project in the Workspace with its own start command, deployable on its own." and, on both "always" cards, "Saves this preference to user memory, so you are not asked again." Alone, it is introduced by "This page can be a Workbench inside PenguinHarness or a standalone app that runs on its own. Which would you like?" The direction question is "Pick a visual direction", its hint "Applies to a standalone app; a Workbench follows PenguinHarness's theme."; "You choose" fills "You choose: go with the recommended direction" ("I'll go with the recommended direction."), and "Keep the current look" fills "Keep the current look and fix the craft" ("Same style; only the hierarchy, spacing, states and details change."). The gap's placeholder reads "Leave blank and I'll assume <assumption>."

On the answer:

- **Workbench**: build it with the `penguin-plugin` Skill within the host's look (*Fit the medium*). If a Skill will do the user's task, follow the [assistant workflow](reference/chat-interface.md#workbench-assistants).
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
  **How to apply:** when a web page or 工作台 is requested and the Workspace holds no web project it belongs to, build the default without asking. The user can change it by asking.
  ```

  and add a line to `memory/user/MEMORY.md`: `- [Web pages: Workbench or app](workbench-or-app.md) — default <Workbench|standalone app>, set <date>; applies when the Workspace holds no web project`. If memory is not writable in this conversation (a sandboxed Session), say so in one sentence and build what the user chose this time.
- **A direction**: it is the one you write down in step 3; "你来定" means the one you recommended, and "保持现有外观" means the current look, written down from the existing styles.
- **The gap**: use the answer; left blank, it is the assumption the placeholder named.
- **Anything still open** (a field skipped, a reply that answers only part): decide it yourself and list it with the assumptions in the final reply. There is never a second round.

## The workflow

### 1. Understand the job

Name, in a sentence each: who uses this; the one task they come to do (for a landing page, the one thing a visitor must understand and the one action to take); and how often (once, daily, all day). Note the medium (*Fit the medium*) and whatever the user has already fixed: a brand, existing screens, a framework, copy, data. That tells you which questions of the round are still open.

**When a Workbench uses a Skill to do the user's task, design it as an AI assistant.** Read the
Skill to learn what people can ask for, what context it needs and what it returns. Sketch a
real request and a follow-up that changes the result. Use the
[Workbench patterns](reference/chat-interface.md#workbench-assistants) even if the brief
never mentions chat. A Skill used only to build the page does not make the page an assistant.

### 2. Study before you build

Place the product in a category of [reference/references.md](reference/references.md) and pick two or three references: at least one best-in-class product of the same category, and one from outside it for the craft this product needs most (density, typography, motion, states, onboarding). For each, write the one or two lessons that apply here as rules you will follow ("status is an icon shape plus a word, never a colour alone"), not adjectives ("clean", "modern").

For a standalone page or a redesign, when the agent browser is available (below), open one or two of them and keep a screenshot: putting it beside your own capture later is the fastest calibration there is. Without a browser, `penguin tools fetch` (when `penguin tools list` shows it) can still read a design system's pattern page. Keep the study in proportion: minutes, not the whole task. Take the principle; never copy a layout wholesale, nor its copy, logo, imagery or brand colours. When the direction is open, turn what you learned into the two or three directions the round offers.

### 3. Ask once, then commit to the direction

If any question of the round is open, ask it now and end the reply. Once the user has answered, or when nothing was open, write the direction down before any code:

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

Say it in a few lines in your reply as you start building, and keep it as a comment at the head of the main stylesheet so a later pass keeps the same direction. For a Workbench page, type, colour and shape are the host's; write down the rest. Then hold to it. When the user names a style, lean into it fully; when they want PenguinHarness's own look, the direction is [the house style](reference/penguin-house-style.md); in a project that already has a look, that look is the direction, written down from its existing styles. The directions you offer draw on the subject's own materials, place and audience, never on what generated pages usually look like (craft.md lists those reflexes).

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

- **A Workbench page inside PenguinHarness.** The host owns the look: its theme sets type, colour, radii and motion, and the page follows it. Bring no fonts, palette, gradients or hero of your own. Put the ambition where the host cannot: the shortest path through the task, density right for a tool used every day, clear hierarchy, every state, keyboard support, precise copy, and micro-interactions within the theme's own motion. The test: it passes for a first-party page of the app, and it bears comparison with the best dedicated tool for the same job.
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
- A final reply that lists the assumptions you made where the request and the round left something open.
- No third-party requests at run time: fonts, icons, images and scripts are local files or inline, and there is no analytics. A CDN can be slow or blocked where the user is; Google Fonts, for one, does not load from mainland China.

## Before you hand over

Every line must hold, or the reply says which does not and why:

- [ ] The direction is stated, each choice follows from it, and the signature element is there.
- [ ] Nothing from the AI-default catalogue in [reference/craft.md](reference/craft.md) is left.
- [ ] The primary task works end to end on realistic data, and every word of copy is real, specific and in the product's voice.
- [ ] For a Workbench that uses a Skill, I could ask for the task on the first screen, inspect the result and refine it in place without re-entering the context.
- [ ] Every state from step 4 is designed, and each was captured and looked at.
- [ ] Type: at most two families, one size scale, tabular figures where numbers align or change, lines under about 75 characters, nothing under 12px.
- [ ] Colour comes from tokens; text contrast is at least 4.5:1 (3:1 for large text, control edges and meaningful icons), and colour never carries a meaning alone.
- [ ] Spacing comes from the scale, edges align, nested radii are concentric, and there is one depth language.
- [ ] One icon family at one stroke weight; no emoji as icons.
- [ ] Motion explains something, interface feedback takes 100–300ms, only transform and opacity move, and reduced motion stills it.
- [ ] Captured at 390, 768 and 1440 wide, and in dark mode: no overlap, clipped text, horizontal scroll or layout shift.
- [ ] Everything works from the keyboard alone, and focus is always visible.
- [ ] The browser console and the server log are clean.
