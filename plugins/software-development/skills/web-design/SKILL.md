---
name: web-design
description: 'Design, build and improve web pages and browser apps, including existing UI, narrow panels, dashboards, forms, chat and marketing sites. Use when a user wants a working interface, a redesign or a fix for an awkward workflow. Ground the design in the task, learn from a comparable product and verify the result in the space people use. Excludes backend-only, CLI and non-visual work, and apps inside PenguinHarness itself, which the penguin-plugin Skill builds.'
version: 2026.12.25.2
---

# Web design

**Is the page for PenguinHarness itself, an app on the App Center, a tab or a tool beside the chat? Then stop here and use the `penguin-plugin` Skill.** Its pages are built from the app's own component library, and nothing in this Skill about fonts, colors, tokens or controls applies to them.

**Is it an answer in the chat (a choice, a short form, steps, a few readings, a chart)? Then build no page: write a card with the `a2ui` Skill.**

**A web app in the user's own project** is what the rest is about. That library can't be installed there yet. How a flow behaves is the same everywhere, though: when `penguin-plugin` is among your Skills, find the line of what you build in `../penguin-plugin/kit/index.md` and read its `flows/<flow>.md`: a form, a delete, a search, loading, an empty list, a failure.

Make the first delivery something the user can put to work. Imagine sitting next to a person who has just opened your page. What can they understand from the first screen? What will they do with it? Stay with them until they can tell that the action worked, return to what they were doing and repeat it with different data.

## Before you start

If the user only invoked the Skill, ask what to build and stop. Otherwise, take responsibility for ordinary design choices.

Read the request, existing app, routes, components, data and vocabulary. For a redesign, capture the current workflow before editing. Find where a person loses time or context and preserve what works. Use the language of the request for the interface and English for code and comments.

## Open the right reference before designing

**For a landing page**, open a comparable product's real site. What does a visitor need to believe before trying it? Follow the path from the claim to the evidence and on to a safe demo. For a release tool, a real build waiting on approval can tell that story in one screen. An inflated headline over three generic icon cards cannot.

**For a product or a dashboard**, start with the user's current version or a working product that supports the same task. Try it. “Is production healthy?” calls for a time range and evidence of change. “Which failed build do I rerun?” calls for recognisable runs, failure reasons and a safe action on the right one. The vendor's marketing page cannot tell you how someone gets back to the next failure.

[Use Playwright](reference/review.md#measure-a-reference) to capture the real reference before coding. Measure the text, spacing and surfaces in the actual container. Open the result of one action. Keep the captures for comparison. [See how a homepage and its live dashboard differ](reference/references.md#one-product-two-different-jobs). If access fails, try a public demo or the working local project. Say what you could inspect and keep supplied constraints distinct from measurements. Never invent a screenshot, measurement or product behaviour.

## Choose a direction the product can sustain

When the destination, a new visual identity or essential content is genuinely open, use [the single question round](reference/brief.md) after looking at the references. Respect the Workspace, prior answers and saved preference. If the brief is settled, build. A follow-up to the same work gets no new round. Resolve any remaining details yourself and mention consequential assumptions at handoff.

In an existing product, start with a sibling that users already know. Extend its components and tokens.

Give a new page a visual idea drawn from the product. A type specimen can sell a font. A before-and-after diff can explain a migration. If changing the logo makes the design fit an unrelated product, replace the interchangeable part with something only this product can show. Purple-blue gradients, glowing glass, rows of pills and a decorative dashboard full of made-up numbers often hide that gap. If a visitor clicks “Try the editor”, let them edit something. Give later sections a reason to exist by answering the questions that trial raises. Never invent endorsements, logos or performance figures.

Express the direction briefly in the project's normal design vocabulary. Name the reference decision, visual hierarchy and the space reserved for actual work. Pick the type, colour, spacing, shape, motion, voice and imagery from that direction. [Craft](reference/craft.md) covers implementation details. Keep a reusable decision near the styles it governs. Avoid making the user approve routine measurements or a design document.

## Make the first useful view fit

Open the smallest real container as well as the usual one. A wide desktop may leave only a narrow pane beside a map. Measure the usable **width and height inside that pane** with its actual controls and neighbouring views present. Decide which information must be visible together. Then choose the layout, line heights and spacing.

Compare an ordinary row in a sibling view at the same zoom and theme. Try its text scale first. Compare the room occupied by the header, controls and repeated gaps with the space left for the work. If a large title simply repeats the tab, delete the repetition. If every row has its own padded card, try aligned text on one surface. If an action crowds the label, move incidental detail before making anything smaller. At the other extreme, do not turn a large canvas into a stretched phone layout. Use the extra width to put related information in view together. A 12px caption is no basis for sizing the whole interface. Use weight and alignment to distinguish a row title before increasing its size. Never defeat user scaling or reduce hit areas to win another row.

[Working in a narrow pane](reference/layout.md) follows a design through a difficult split, a short height and an expanded view. For a [routing dashboard](reference/layout.md#a-routing-dashboard-beside-chat), see how one pending question can matter more than every total combined. For forms, keep related inputs, their labels and any recovery instructions together. For [chat and docs Q&A](reference/chat-interface.md), reserve enough room to read the exchange while composing and preserve the reader's place as answers arrive.

## Build one complete path early

Use the existing stack. In a new standalone document set the language, viewport and a meaningful title. Set up shared design tokens, build with semantic HTML and add motion last. For tools people use for long stretches, design both colour modes, follow the system and remember an explicit choice. Embedded views inherit these decisions. For an unspecified one-page standalone request, a self-contained HTML file is usually enough. For a full-stack request, build the frontend first on representative data, then connect the real backend. Prefer the simplest persistence that meets the need, such as local storage or SQLite.

Keep assets local, including fonts, images and scripts. Do not add trackers or external runtime dependencies. Use real services only as the task requires. Treat these as implementation constraints. Leave unsolicited assurances about third-party scripts, tracking or local demo generation out of the [page copy](reference/craft.md#copy), including badges, captions and footers. Delete the line entirely. Keep requested disclosures and verified details that affect a visitor's decision.

Use real content or representative fixtures with realistic lengths, relationships and missing values. Open the most awkward record, change something and see the result back in context. If assigning it removes it from the “Unassigned” filter, show who owns it now, offer a route to that record and keep the queue ready for the next one. Carry filter, focus, selection and unsaved input through the transition. Give every apparent control its real effect. Distinguish a request that has not finished from a real zero or an empty result. When one request fails, keep the usable information and give the person a way to recover at the point of failure. Build the remaining states and visual details around this working path.

Use semantic structure, labels and a visible keyboard path. Respect multiline entry and configured shortcuts. **Never submit while an input method is composing.** On keydown, leave Enter to the IME when `event.isComposing` or `event.keyCode === 229`. Confirm this on the input that actually sends.

## Review it as a user would

[Render the result](reference/review.md) and inspect the first viewport at native size. Put it beside the closest useful example. Try it without the design rationale in front of you. For an app that asks an Agent, start a request on the first screen, inspect the result and refine it in place without re-entering context. Can a newcomer find the first action? Can a regular finish it repeatedly without hunting, losing their place or asking what happened?

Turn specific feedback into a reproducible case and a Playwright assertion where practical. If the last action disappears, test its bounds with the long label that made the toolbar wrap. After each change rerun the assertions and compare fresh screenshots with the same task in the nearest sibling. Do a second pass after corrections. Resize the actual pane without changing the window, enlarge the text, use the keyboard, interrupt a request and try again. Test relevant states on a phone and desktop, in each supported mode. Fix the cause of any failure and repeat the same action with the same data. Verify persistence where expected. Stop when the workflow is usable and the visual hierarchy still makes sense under pressure.

Deliver the working result with just enough to use it. State what you verified and any material assumptions or limitations. If a browser, real integration or state was unavailable, distinguish that from what you actually saw. Keep fixtures and review captures out of the deliverable.
