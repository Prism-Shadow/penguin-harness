# Product patterns to inspect

Start with the kind of page you are building. For a **landing page**, visit a comparable product's official site and follow its primary call to action. For an **app, dashboard or Workbench**, open the user's existing version or a working product where you can perform the same task. A screenshot on the vendor's homepage leaves out what happens when you filter the list or open a record.

Use [Playwright](review.md#measure-a-reference) to open the real page and take a screenshot at the size you need. Record the URL, viewport, pane width and state. For a group such as a run and its status, read font size, line height, padding, corner radius, borders, colours and shadows from computed styles. Measure the gap inside the group and the distance to the next run from the rendered boxes. Repeat the action in your version at the same size and put the captures side by side.

If access requires an account, try a public demo. Offline, inspect the local product. When `penguin tools list` offers `fetch`, you can also read public documentation. Keep source defaults separate from browser measurements and say what you could verify. Adapt the decision and use your own content, assets and visual identity.

The observations below were checked on 2026-12-18. Source links pin the relevant implementation where possible.

## One product, two different jobs

Open the [Plausible homepage](https://plausible.io/) and [live analytics dashboard](https://plausible.io/plausible.io) together. In our Playwright Chromium captures at 1440 × 900, the homepage introduced the product with a 48px heading on a 48px line and showed the dashboard just below the actions. The white demo link measured 58px high with 18/24px text, 16px vertical padding and a transparent 1px border. At 390px wide the actions stacked, the heading changed to 30/40px and the demo link became 50px high.

Inside the live dashboard, Filter stayed 32px high at both widths. It used 14/20px text, 10px horizontal padding, a 6px icon gap, a transparent background, zero border width and no shadow. Both this control and the homepage demo link had 6px corners. The metric labels used 12/16px text. The metrics went from one row to two columns on the phone. Opening Filter revealed dimensions such as source and screen size without keeping a filter form above the chart.

A visitor needs a reason to try the product. An analyst needs room to see the results of narrowing a query. Carry the same visual language across that boundary, then change how much space the action occupies. Recheck the decision on the page you are building. These are observations of one product in light mode at default zoom.

## Choosing GitHub Actions and using it

The [landing page](https://github.com/features/actions) shows tests passing on several operating systems while publication waits for approval. Its getting-started link leads to [the docs](https://docs.github.com/en/actions). If approval is your selling point, show a release paused at that step and let visitors try the review in a demo. On a phone, can they still see why the release is waiting and who can approve it?

Now open [Playwright's workflow runs](https://github.com/microsoft/playwright/actions). The same commit title can appear on several rows. On commit `41a99d7`, [one workflow passed](https://github.com/microsoft/playwright/actions/runs/50234759058) and [another failed](https://github.com/microsoft/playwright/actions/runs/50234759030). The list pairs each outcome with a workflow name and run number. In a [narrow inspector](layout.md), give that combination priority over the repeated title. If every field is a pill on a glowing glass card, the failure has to compete for attention. Try plain aligned rows and reserve emphasis for the failure. Can you open the right run on the first try and confirm its identity in the log?

## Panels, workflows and selection

[Linear's redesign](https://linear.app/now/how-we-redesigned-the-linear-ui) describes aligning the hierarchy across panels and testing real workflows. [Linear Workbench](https://linear.app/docs/workbench) lets the rail contract to icons and the divider move between conversation and work area. Try using your tool through that change with the window width held steady. Can someone still recognise the selected object and act on it?

In [Figma properties](https://help.figma.com/hc/en-us/articles/360039832014-Design-prototype-and-explore-layer-properties-in-the-right-sidebar), a blank selection offers page settings and an object exposes its own properties. Carry this into your editor by changing what occupies the panel when selection changes. Consider how to present mixed values and read-only objects.

[n8n Sidebar](https://github.com/n8n-io/n8n/blob/96fd3a67900e69554d127b4d3780fc9613e255a4/packages/frontend/@n8n/design-system/src/components/N8nSidebar/Sidebar.vue#L11-L37) and [scroll region](https://github.com/n8n-io/n8n/blob/96fd3a67900e69554d127b4d3780fc9613e255a4/packages/frontend/@n8n/design-system/src/components/N8nSidebar/Sidebar.vue#L150-L175). The reusable component defaults to 240px with configurable 160–480 limits. Its flexible middle can shrink in both axes. The [editor sidebar](https://github.com/n8n-io/n8n/blob/96fd3a67900e69554d127b4d3780fc9613e255a4/packages/frontend/editor-ui/src/app/composables/useSidebarLayout.ts#L4-L21) has its own limits. Pick widths from the actual host. Populate enough records to scroll and check that only the middle scrolls when controls are pinned.

[React Flow nodes](https://github.com/xyflow/xyflow/blob/a50bf035631cc993177a5d93745363433bba71ab/packages/system/src/styles/style.css#L45-L57), [controls](https://github.com/xyflow/xyflow/blob/a50bf035631cc993177a5d93745363433bba71ab/packages/system/src/styles/init.css#L434-L457) and [gestures](https://reactflow.dev/learn/customization/utility-classes). A default node declares 150px width, 10px padding and 12px type. A control declares 26px dimensions with an SVG capped at 12px. Size the canvas label, glyph, hit target and readable inspector separately. Test typing, wheel and drag inside a node using the applicable `nodrag`, `nowheel` and `nopan` boundaries.

[Raycast List detail](https://developers.raycast.com/api-reference/user-interface/list#list.item.detail) and [ActionPanel](https://developers.raycast.com/api-reference/user-interface/action-panel). The guide moves accessories out of list items when detail opens. Action order gives the first two actions distinct keyboard roles. Avoid repeating metadata across panes. Change selection with the keyboard. Verify the visible primary action and the shortcut now affect that object.

## Tables, dashboards and forms

- **[GitHub Primer DataTable](https://primer.style/product/components/data-table/)**. Compare the repository example and its density variants. [Table cell CSS](https://github.com/primer/react/blob/812664d2de7be7423523f15c5a1cfa4e13ee56a7/packages/react/src/DataTable/Table.module.css#L73-L104) sets block and inline padding to `.25rem .5rem`, `.5rem .75rem` or `.75rem 1rem`. Try reducing the repeated padding while keeping type readable. Verify one-line and wrapped rows. [Primer typography](https://primer.style/product/primitives/typography/) pairs both small body and caption with `.75rem`, but assigns different line heights (1.625 and 1.25).
- **[Grafana Play](https://play.grafana.org/d/000000109/)**. In the [dashboard model](https://play.grafana.org/api/dashboards/uid/000000109) inspect `time`, the panel titles and `gridPos`. Latency and traffic share a period and occupy half-width panels. On a narrow surface stack them while retaining comparable times and units. Test a missing series. [Theme defaults](https://github.com/grafana/grafana/blob/baf51e7706375a7806353929d5dac7b57f9221ad/packages/grafana-data/src/themes/createTypography.ts#L85-L141) pair small 12/18 and base 14/22 before rem conversion. [Radii](https://github.com/grafana/grafana/blob/baf51e7706375a7806353929d5dac7b57f9221ad/packages/grafana-data/src/themes/createShape.ts#L3-L32) include 4, 6 and 10px. A grid coordinate says nothing about the font.
- **[Stripe Elements](https://docs.stripe.com/elements/appearance-api)**. Compare spaced fields with condensed related inputs. Automatic labels move from above to floating. Stripe recommends at least 16px for mobile input. Try autofill, long values and an invalid field on a phone. The API's theme examples describe payment elements only.
- **[Primer forms](https://primer.style/product/ui-patterns/forms/)** and **[GOV.UK error summary](https://design-system.service.gov.uk/components/error-summary/)**. Preserve reading order. Submit with an error below the fold. A linked summary or first invalid field must receive focus, the label and recovery instructions remain available, and correction should preserve other values.

## What survives a narrow landing page?

- **[Vercel home](https://vercel.com/)**. In the public HTML and CSS snapshot rendered in Chromium, the first feature section's `h2` changed from 32/40 at 390px to 48/56 at 768px and 56/56 at 1024px. Its `@sm:text-heading-48` and `@lg:text-heading-56` rules used container widths of 401 and 961px. The main headline used 48/56 then 64/64. Carry over the decision to enlarge only when the composition has space. Keep these marketing sizes out of inspectors.
- **[Linear home](https://linear.app/)**. The trip summary example gives a team a specific problem to solve. Riders need to understand why their fare changed. For a fares product, show the disputed charge and its explanation together. That pair can do more than a sweeping headline and three generic icon cards. Keep both legible on a phone.

## Type and actions inside a tool

- **[Vercel Geist typography](https://vercel.com/geist/typography)**. Compare Label 14 for menus, Label 13 for secondary lines, Label 12 for tertiary information in busy views and Copy 13 for compact reading. Button 12 is a special case inside an input. Inspect an actual row before deciding that every role needs the same size.
- **[AI SDK chat example](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot)**. The example distinguishes submitted from streaming and exposes Stop during both. Test a delayed first token, cancellation, failure after partial output and a retry. The [chat recipe](chat-interface.md) also covers citations and keyboard input.

## Chat and AI products

- [ChatGPT deep research](https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt) lets people adjust the plan, follow progress and check the report against its sources. Study where a person can steer a long task.
- [Claude Artifacts](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) keeps the work beside the conversation. Study how selecting a passage lets someone ask for a precise change without describing its location.

## Review methods and standards

- [Anthropic frontend-design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) grounds visual choices in the subject and its real content. For an inspector that might mean a useful preview of a selected node, with no decorative hero.
- [Vercel web-design-guidelines](https://github.com/vercel-labs/agent-skills/blob/main/skills/web-design-guidelines/SKILL.md) reviews specified files against [concrete checks](https://github.com/vercel-labs/web-interface-guidelines/blob/434b7f91364665f2f733b310ec54809bf8f37937/command.md). Pair each finding with its component, reproduction, effect and a second measurement. Static review alone cannot establish fit.
- [CSS container queries](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Containment/Container_queries) define which ancestor supplies the size. Check descendants on either side of a breakpoint.
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/) covers [text](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html), [resize](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html), [reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) and [focus obstruction](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html). [Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) specifies 24 CSS px with exceptions. This Skill aims for 44px on touch, a stronger design choice.

## Other directions to explore

For editorial hierarchy inspect a newspaper front page and a long article at the same width. For commerce compare a Shopify order view with a product detail page. For developer docs inspect Stripe's language selector and code examples. For brand work compare product photography at Aesop with the product demonstrations at Apple. For onboarding try an empty Notion page. In each case name the interaction or grouping you actually saw before recommending it.
