# Chat and docs-QA interfaces

## Workbench assistants

Study a [comparable AI product](references.md#chat-and-ai-products). Follow one task from
the first request through a revision. Borrow the interaction that makes that revision easy.
Use the host's theme, components and Session controls from the `penguin-plugin` Skill.

- **Start with the request.** Put a visible composer on the first screen. Give an example
  the Skill can handle, such as “Compare cancellation terms in these two proposals.”
  Let people attach the proposals there and see which files will go to the Agent. Keep
  settings and past requests within reach without making either a required first step.
- **Give the result room.** For a question, answer in the thread and let people open the
  passages behind the answer. For a deck, image or report, keep the work beside the
  conversation. On narrow screens let people switch between them without losing the
  selection or draft. Keep direct controls for precise edits and export.
- **Make the next request specific.** Select a slide, show its title by the composer and
  ask “Shorten this heading and keep the chart.” The Agent needs the current selection
  and edits. Show the change on that slide and leave the rest of the deck intact.

Try the first task from an empty Workbench. If it requires opening a chat drawer from a
dashboard or filling a parameter form to unlock a Generate button, redesign the entry.
A generic chatbot that cannot see the work also fails this check.

## Standalone chat and docs-QA

The patterns a conversational or docs-QA app needs, whatever its direction. The values are written in the [house style](penguin-house-style.md)'s tokens (`--gray-*`, `--brand-*`, and the paper theme's `--panel`, `--accent`, `--live`); under another direction, map them to its own: the user bubble is your raised neutral surface, the accent is your accent, `--live` is your success tone.

- **Shell**: a centred column, `max-width: 48rem`, `padding: 0 16px`; a sticky nav on top with the app's name; the message list grows and the composer is pinned at the bottom. A docs-QA app whose index is worth showing may add a left **knowledge panel** (a `310px 1fr` grid under the nav; a panel-toned background, a 1px right border): a title, a one-paragraph description, an index-status block of label and mono-value rows (documents, chunks, last synced, a live mark beside the word "Live"), and a one-line pipeline (`corpus → retrieval → cited answer`); the chat pane keeps its own centred column. On a phone the panel hides behind an ⓘ button in the nav and drops down fixed beneath it.
- **Empty state**: a vertically centred composition: a title with at most one accent word and a one-line subtitle in `--fg-muted` (the paper theme adds its mono kicker above the title), over the direction's one flourish (house style: a dot-grid backdrop, `background-image: radial-gradient(rgb(26 115 232 / .14) 1px, transparent 1px); background-size: 22px 22px;`, faded out with a bottom mask; paper: the orbit medallion). Below it, three or four example questions the app can genuinely answer, as pill chips or as a two-column grid (one column on a phone) of numbered cards: a mono `01` in the accent, the question at 13px, a `↗` corner mark; hover tints the border (paper may also lift 2px). Clicking one fills the composer and submits it.
- **Messages**: user messages right-aligned in a `--gray-100` (dark `#1f1f1f`) rounded bubble (radius 12px, padding 8px 14px, max-width 85%); assistant messages plain on the page background, with no bubble. Stream deltas into the assistant message as they arrive (over SSE or a WebSocket, never polling) with a one-character pulsing cursor. Prefer a plain-text output contract over a Markdown pipeline: when the app controls its model's prompt, instruct plain-text answers and style them directly (escape, split blank-line paragraphs, decorate the `[n]` markers); build a Markdown renderer only when the output format is not yours to set, and then escape HTML in the model's text before your own transforms, never inject it raw. A retrieval-backed answer may open with a small status line above the text (a breathing mark beside "已检索 N 个相关片段" / "N sources matched", 12px in `--live` or `--fg-faint`), so the evidence visibly comes before the prose.
- **Thinking**: reasoning models may stream a chain of thought before the answer. Give it its own collapsible block above the answer: a header row ("思考过程" / "Thinking", a chevron, the elapsed seconds) over 13px `--fg-muted` content behind a hairline left border, expanded while it streams and collapsed the moment the first answer delta arrives (reopenable). Never style thinking as answer prose and never cite from it; when the model emits none, no placeholder space appears.
- **Citations**: inline `[n]` markers render as small raised accent superscripts (mono, 12px). After the answer, either surface works, but it must reveal both the **verbatim original text** and a link to the full source; a citation that is only a label or only a link is not enough: (a) a wrapped row of brand-tinted pill chips `[1] path — heading`, each opening a popover or panel; or (b) an **accordion of source cards** under the answer, each row a tinted numbered circle, the document title, the section and a `+/−` chevron, expanding to the verbatim excerpt as a mono blockquote (max-height about 150px, scrollable) and the source link.
- **Composer**: a bordered card (radius 12px; paper: 4–5px with the warm shadow) holding a borderless textarea and a footer row: key hints on the left (`Enter` send, `Shift+Enter` new line, 12px muted, hidden on a phone), the primary send button on the right (paper: a circular accent icon button). Enter sends, Shift+Enter adds a line; disabled while a reply streams. A short fade from transparent into the page background eases the list into the composer zone; below it, one 12px muted line says what the answers are based on. **Never send while an IME composition is in progress**: on keydown, ignore Enter when `event.isComposing` (or `event.keyCode === 229`); for CJK input methods that Enter only confirms the composed text.
- **Attachments** (when the app accepts images): a paperclip button plus paste and drag-and-drop onto the composer; queued images preview above the textarea as 48px rounded thumbnails with an `×` on hover; sending attaches them and clears the queue. In sent user messages, thumbnails render at a max height of about 160px, radius 8px, and open full size on click.
- **States**: loading is three pulsing dots in `--fg-faint` for the pending answer and skeletons for regions that load; an error is 13px `#b91c1c` text on `#fef2f2` (dark: `#f87171` on `#450a0a`) in a rounded box with a retry; a stop button while a reply streams. Never a silent failure.
