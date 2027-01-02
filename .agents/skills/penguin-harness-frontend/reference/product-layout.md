# Product decisions in tight spaces

## Finding an app beside a conversation

A person reading a reply wants to open an app it mentions. They may recognise the icon
immediately or remember only part of its name. Try both routes with a full catalogue.
A page with three demo tiles makes almost any layout look generous.

An earlier [App Center change](https://github.com/Prism-Shadow/penguin-harness/pull/2074)
passed its tests with an oversized search field and a recent section that ran into the rest
of the grid. The two problems reinforce each other. Search gets the strongest visual emphasis
while the fastest way back to a familiar app is hard to see. Compare the title row with
[Agents](../../../../library/agent/src/web/agents/agents-page.tsx) and watch where the first
column of results starts in each.

[App Center](../../../../library/workbench/src/web/app-center/app-center-page.tsx) now uses
the same [PageSearch](../../../../packages/ui/src/components/forms/page-search/page-search.tsx).
Dock it beside a chat and drag the divider. Its height stays level with the `sm` actions.
The catalogue container controls the inset (`p-3 @md/catalog:p-6`) and search width
(`w-36 @md/catalog:w-56`). Less frequent header actions move into a menu. The field can
afford to be quiet because typing on the grid already starts a search.

The more interesting choice is [Recently used](../../../../library/workbench/src/web/app-center/recent-row.tsx).
It reads the rendered grid columns and shows the newest apps that fit one row. A ruled heading
separates the groups and the columns line up across it. A second row of recents would push
the catalogue down, repeating items that still exist below. Once a query is active, the
results take the space. Try a name with no matches, clear it and open a recent app. Check
that the restored grid still lines up, then look at the sidebar.

Colour helps people recognise a tile in the catalogue. Repeat the full tile down a narrow
column and it competes with the names. In the [sidebar](https://github.com/Prism-Shadow/penguin-harness/pull/2076),
[AppRow](../../../../packages/ui/src/components/shell/app-row/app-row.tsx) aligns a
[compact disc](../../../../library/workbench/src/web/app-marks.ts) with the conversation avatars.
Hover a long name and move into the menu with the keyboard. The name stays put because the
row reserved the button's space. Keep that gap even in a tight layout. It protects the
reader's place.

Leaving older recents out works because those tiles are duplicates. In a run comparison, hiding
the second run would destroy the task. Keep the deciding values side by side or line them
up under a shared label. Move secondary detail into the selection, as
[Figma does with its inspector](https://help.figma.com/hc/en-us/articles/360039832014-Design-prototype-and-explore-layer-properties-in-the-right-sidebar).
Test the smallest usable split. The [n8n sidebar component](https://github.com/n8n-io/n8n/blob/96fd3a67900e69554d127b4d3780fc9613e255a4/packages/frontend/@n8n/design-system/src/components/N8nSidebar/Sidebar.vue#L11-L37)
defaults to 240px with a configurable 160px minimum. Measure the space your actual host leaves.

### Inside a Workbench frame

Open the tool and measure the space inside its [frame](../../../../library/workbench/src/web/workbench-theme.ts).
In plain HTML, [the injected stylesheet](../../../../packages/web/public/workbench-ui.css)
already gives the body 16px of padding. An inner card with the same inset doubles the
space lost before a label or action appears. Try one gutter and
`ul.wb-rows` first. The document's 1.375rem `h1` can give a tiny inspector a second title
as prominent as the window's. Use the selected object's name at body size where that is
what the reader needs.

A TSX page gets the shared component stylesheet. Import from `@prismshadow/penguin-ui` at
the root and use props. Style your own layout with scoped classes and `--ui-*` tokens.
Tailwind only builds the components' utilities here. Keep utility classes off custom elements
and bare element selectors out of your CSS. The TSX frame omits `--wb-*` and `wb-*` classes.
Linking `workbench-ui.css` yourself would override the shared controls.

Follow [the TSX runtime](../../../../plugins/agent-development/skills/penguin-plugin/SKILL.md#pages-in-tsx).
Read the installed declarations under `.harness/ui/` for exact props. Link custom CSS
in the HTML. The first TSX file changes which stylesheet is injected across that Workbench.

A failed save inside the frame should leave the edited values and a way to try again.
Web App helpers such as `toastApiError` are unavailable here. For reportable failures,
check the installed root exports for [reportFor](../../../../packages/ui/src/components/report/failure.ts)
and [FailureText](../../../../packages/ui/src/components/report/failure-text.tsx).
An action that opens a report needs [ReportHost](../../../../packages/ui/src/components/report/report-host.tsx)
mounted once in that document. Test the action. A validation message belongs with the field.

## Replying while the answer is still arriving

Leave the tool open. Scroll back a few lines to quote a result and start a reply while
output continues. This is where an otherwise tidy chat can feel broken. A new line pulls
the quote out of view, a growing draft covers the reply or Enter sends half a sentence.

Give the draft enough room to read. [The editor](../../../../packages/ui/src/components/chat/composer/composer-text.tsx)
uses `text-base leading-6`. [The composer](../../../../packages/ui/src/components/chat/composer/composer.tsx)
lets the tools scroll in their own strip and keeps Send available. Try an attachment and
a multiline draft in Frost with XL text. If the tool strip crowds Send, look for a
secondary caption that can disappear at that width. Shrinking the prose would make the
longest part of the task harder.

Changing the theme is a useful way to uncover assumptions. At the default 16px root,
`text-xs` is 12/16px in [Primer](../../../../packages/ui/src/themes/github/tokens.css) and
13/19.5px in [Frost](../../../../packages/ui/src/themes/modern/tokens.css). The
[spacing unit](../../../../packages/ui/src/theme.css) changes too, from 0.25rem to 0.28rem. A fixed row height
tuned to the first pair can clip the second. Distinguish an overly tall wrapper from a
line doing useful work. [GitHub Primer](https://primer.style/product/primitives/typography/)
even gives captions and small body copy different leading at the same size.

Now watch the line being quoted as the next chunk arrives. [Penguin's follow logic](../../../../library/session/src/web/chat/stream-follow.ts)
respects an upward gesture immediately, even in a short stream where almost no scrolling is
possible. [The message stream](../../../../library/session/src/web/chat/message-stream.tsx)
offers a way back to the latest reply. Compare [assistant-ui's thread](https://www.assistant-ui.com/docs/primitives/thread)
when a reader opens a disclosure. Both designs give the reader control over when to catch up.

Finish the reply using a Chinese input method. Accept a candidate, insert a newline and send
with the selected shortcut. The hint, [key handling](../../../../library/session/src/web/chat/chat-input.tsx)
and [shortcut matcher](../../../../packages/web/src/lib/shortcuts/match.ts) should agree.
Interrupt the send and check that the person can recover the words they wrote. A screenshot
can show a perfectly aligned Send button while every one of these interactions is broken.

## Deciding what needs you in a routing dashboard

A user checking their routing dashboard beside a chat wants to know whether anyone
is waiting for an answer. A large count at the top would still leave them hunting for
the question. Put **Needs you** first, followed by the main work, then counts. Secondary
details and instructions come last. The usual state should fit in one column without
scrolling.

The user specified a pane 380–390px wide and 850–900px tall, 32px controls, 40px rows,
fixed 60px cards for ordinary content, targets at least 32 × 32px and type at 11, 12, 14 and 18px. These constraints
belong to this dashboard alone. Use shared tokens for the repeated roles. Keep Penguin's type scale and touch defaults elsewhere.
Measure the result with long answers and at higher zoom. Let text wrap and the pane
scroll so the last action stays reachable.

Save space by pairing a small status dot with the state word, reserving colour for status.
Drop repeated pills, left-edge stripes, chevrons and nested cards.

Open a question, choose an answer and start adding a note. Refresh the data
mid-sentence. Update changed values in place so the same DOM nodes keep focus, choices
and the draft. Reserve a skeleton for a slow first load. In dark mode, check the first
frame for a white flash. Follow the host's [pre-paint theme](../../../../packages/ui/src/boot.ts)
or, inside a Workbench, let the [frame inherit it](../../../../library/workbench/src/web/workbench-theme.ts).

Offer one-click copying for a review prompt, a claim-link prompt or the assembled answers. Show
[copy feedback](../../../../packages/ui/src/components/actions/copy-button/copy-button.tsx)
only after the clipboard write succeeds. The user decides where to paste the text and
when to send it. The dashboard never sends automatically. Assert that copying leaves the answer unsent and never opens a claim link.

A quota can reset hours after the last reading. Label “Resets at” and “Collected at”
separately in English and Chinese, both in Beijing time. Keep the internal collection
schedule out of the UI. Distinguish a missing reading from an invalid one and preserve
a genuine zero.
