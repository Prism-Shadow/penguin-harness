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

## Reading a source while the answer is still arriving

Someone asks a question about a contract. Halfway through the reply they open the source, start a follow-up and spot an error in the answer. Design for that moment. The app needs to keep the passage, the new draft and the way to stop generation available at once. Preserve the host's real transport, output format, permissions and shortcuts.

## Make a place to read

In a full page try a centred transcript up to 48rem wide with 16px gutters. In a [split](layout.md) count existing insets once. A knowledge index earns its own column only while both it and the transcript remain useful. Move it into a labelled disclosure when they compete. Keep source scope, freshness and counts discoverable there.

A new conversation should accept typing immediately. An example question can help someone get started. Make it an editable draft unless it is clearly labelled as sending a request. In a short pane, a wall of prompts can leave no space for the person's own question.

Distinguish the speakers by layout and accessible labels. A compact user bubble and unboxed assistant prose leave room for documents. Wrap links, keep code and table overflow local and make copying and scrolling keyboard accessible. Render plain text safely or sanitise Markdown. Treat model output as untrusted.

## Let the next draft survive the first answer

Start with a labelled textarea and a visible Send button. Let the message list shrink as the draft grows, then scroll the draft before it consumes the transcript. Focus the last line with the phone keyboard open. The caret and controls should stay in view.

Show the active shortcut where it fits. In a new chat, Enter can send and Shift+Enter add a line. If the user chose Ctrl+Enter or ⌘+Enter, plain Enter adds a line. Leave Enter to an IME while `event.isComposing` or `event.keyCode === 229`, then let an open picker handle selection before considering submission. Try composing a name with a CJK input method.

If attachments are supported, offer file selection, paste and drop. Let the user inspect and remove a queued file above the input. A small thumbnail can open a larger preview. Preserve text and attachments through failure. Clear only the accepted draft, even if the next one is already being typed.

## Give control back to the reader

The [AI SDK example](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot) distinguishes a submitted request from a stream. Show immediate feedback and keep Stop available through a delayed first token. Guard against duplicate submissions. Maintain any supported queue or steering behaviour. Announce changes of state without reading every token aloud.

Append deltas through the supported channel. Follow the tail while the reader is there. As in [assistant-ui's thread](https://www.assistant-ui.com/docs/primitives/thread), allow someone reading earlier text to stay put. Offer Jump to latest. Respect reduced motion. A retrieval status or a public progress summary can sit in a separate disclosure. For a Penguin SDK app, keep the progress events intended for display separate from the final text and collapse the progress when the answer starts. Never request or expose hidden reasoning.

Open the citation while text is arriving. It should lead to the matching excerpt with its title and section, a link to the original when permitted and a way back to the same passage. For the Penguin SDK plain-text contract, escape the prose, turn numbered markers into links to the matching source and keep the original source link available. Label missing or inaccessible evidence. In tight space a disclosure can serve better than stacking a card per source.

Now stop generation, then [try a connection loss](review.md) on another turn. Preserve partial text, the failed turn and unsent edits. Distinguish cancellation from an empty answer or a failure. Put a specific recovery action where the failure occurred. Retry once and confirm that a double click cannot send a second chargeable request.
