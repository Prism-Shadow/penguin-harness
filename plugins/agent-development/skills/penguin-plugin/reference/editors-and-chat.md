# Document editors and AI conversations

## Workbenches that use a Skill

Open with a composer and a few examples of different tasks the Skill can perform.
For example, a figure assistant can offer a method diagram, a plot from sample data
and a revision of an existing figure. Show a preview when the output is visual.
Selecting an example prepares an editable request with its sample files. Preserve any
draft the user has already started. Let them inspect or replace the inputs before sending.
Keep short answers in the conversation. Give a document, image or report its own working
area beside the thread. On a phone, preserve the draft and selection when switching views.

Keep **New chat** and the conversation list in a persistent left sidebar on desktop.
Selecting a title opens that conversation beside the list. Mark the current row separately
from its status so a selected conversation can still show that it is running. Label running
turns, unread replies and errors in the list. Clear the unread marker when the user opens
that reply. On a narrow screen, a visible button can open the same list in a left drawer.

Check that the target Agent has the Skill. Packaging a Skill with a workbench does not
invoke it. In the handler, name the Skill in the request to `host.run`. For example,
an image assistant can start the text with the block below. Append the user's brief
and any reference image paths the Agent can read.

```text
[use_skills]
skills: multimodal-tools
[/use_skills]
```

Track the turn through [AMSP](follow-the-agent.md). Confirm the result with
`host.sessionResult` and load the actual output before showing success. For a revision,
send the current item and selection with the follow-up in the same Session. Preserve
manual edits when refreshing the result.

## Opening and saving documents

On a document assistant's start page, show the composer even when there are no recent files.
Place recent files beside or below it. Other document apps can open on recent files with
creation beside the list. Each entry shows the title once and opens that document in its editor.

In the editor, give the title and save status room to read as text. Keep the action people need while working within reach, such as **Present** for a slide deck. Put occasional commands such as New, Import, Export and Version history in a **File** menu. Name both the action and the format. A deck might offer **Import Bento HTML (.html)**, **Download Bento HTML (.html)** and **Export to PowerPoint (.pptx)**. Show whether the AI pane is open on the control that toggles it.

Route the Save command and Ctrl+S / Cmd+S through one save operation. Keyboard events in a nested editor frame stay in that frame. Handle the shortcut where focus lives, call `preventDefault()` there, and pass the active editor's latest contents to the workbench. If the editor uses a message bridge, associate the reply with the frame and document that requested it. Keep unsaved edits on failure and offer Retry. Mark a revision saved only after the host confirms it. Edits made during that save still count as unsaved.

## Chat inside a workbench

Begin with the start `chat`: it has the list of conversations, a draft for each, the answer while it is written, stop, a failed question and its retry.

Give each conversation its own Session, drafts, attachments and busy state. Route progress, errors and results by the conversation and turn that started the request. When a background reply arrives, update its list entry without moving focus or replacing the open conversation.

Switching conversations must preserve the running turn and its latest progress. Keep its live reader within the connection limit or poll in the background and reconnect when the user returns. On reload, check every pending job by its saved ID without resending the message.

Keep the Session ID with the document or conversation. Reopen the same Session for follow-ups and history. Use the Project's available chat models and the kit's `ModelSelector` ([kit/model-selector.md](../kit/model-selector.md)), paired with the host's picker when available. Show the current model, starting with the Session's effective default. Carry the pair `{ provider, modelId }` through the selection. Model IDs can repeat across providers. Read choices through the signed-in host and keep credentials on the server.

Apply a choice to this Session. On a running Session, keep the draft and tell the user when switching is available. For an existing Session the page SDK can call `transport.post("/sessions/" + encodeURIComponent(sessionId) + "/switch-model", { provider, modelId })`. A `202` starts the switch. Wait for the Session to become idle and check its actual provider and model before sending the next turn. On refusal or interruption, show the reason and keep the previous selection. A choice in one document leaves another document's Session and the Project default intact.

Stream the main assistant's public text into a single reply as it arrives. While the
Agent works, update one compact line below the request with the current step, such as
“Reading the table” or “Drawing the figure”. Show measured progress when available.
Keep tool details collapsed and omit reasoning events, subagent transcripts and raw
tool output. Leave approvals and recoverable errors visible and actionable.

Use the [AMSP example](follow-the-agent.md) to follow the turn.
When the Agent produces a file or figure, keep incomplete source out of the message.
Confirm the result, replace the live reply in place and collapse the activity row.
Rebuild the answer and final status from the Session on reopen.

## Try it in the app

- Open a new chat and choose an example. Check that it fills the composer without
  sending. Edit the draft and send it. During a slow turn, verify that the first public
  text appears before completion, progress stays compact and the final reply appears once.
- Start with no history. Send a real request and check that the Agent used the intended Skill.
  Inspect the result, then ask for a change without repeating the original brief. For example,
  create a deck from notes, select a slide and ask “Shorten this title and keep the chart.”
  Check the title, the chart and an untouched slide. Reopen the deck and continue the same
  conversation. Open a different deck and verify that its history and selection are separate.
- Try the task you used for comparison with a saved item, then repeat it at phone width. For a presentation app inspired by PowerPoint, preview the slides in a template, create a deck, change a slide and its speaker notes, save and reopen to check both changes. For a reading app, find a book on the shelf, read to a particular paragraph, then reopen it to check the resume position.
- Edit inside the embedded editor, press the platform save shortcut and immediately reopen the file. Check the exact last edit. Interrupt a save and retry. Import a supported file and open each exported format in its intended reader.
- Start another chat from the sidebar while a turn runs. Check that the previous row changes from running to unread when its reply arrives and that opening it clears the marker. Repeat at phone width using the drawer. Check that a failed request remains visible in its own row.
- Send different requests in two conversations before either finishes. Switch between them, check that each still shows its own progress and reload while both are running. Verify that both resume without duplicate requests. Let the second finish first and check that each result appears only in its own conversation. Repeat with one request failing while you edit a draft in the other.
- With two documents and two configured chat models, send a first message, switch models in one document and send a follow-up. Verify the provider and model on the actual request. Reopen both documents and check the first conversation's history and the second document's model.
- Switch the app between English and Chinese with a menu or chat pane open. Check labels, errors and save status in both languages. At phone width, open the file menu, use the picker and expand a tool step with a long path. Check that each action remains reachable by touch and keyboard and the active theme keeps text and focus visible.
