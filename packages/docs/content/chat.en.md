---
title: Chat
description: Start a conversation with an agent, follow its work as it runs, and steer it while a Task is in progress.
---

The chat page is where you work with an agent. You start a conversation, follow the agent's work as it streams in, and steer it while a Task runs. Side panels beside the conversation show its files, its Trace, its scheduled tasks and more.

- New here? Start with [Start a conversation](#start-a-conversation) and [Send a message](#send-a-message).
- While the agent works, see [While a Task runs](#while-a-task-runs).
- To change how a conversation runs, see [Change the thinking level](#change-the-thinking-level), [Switch the model](#switch-the-model), [Hand off to another agent](#hand-off-to-another-agent) and [Fork a conversation](#fork-a-conversation).
- To keep an eye on the agent, see [Follow the agent's work](#follow-the-agents-work), [Check Session stats](#check-session-stats) and [Manage the context](#manage-the-context).
- To find your way around, see [Use side panels](#use-side-panels) and [Organize the conversation list](#organize-the-conversation-list).
- For quick reference, see [Keyboard shortcuts](#keyboard-shortcuts) and [Limits](#limits).

## Start a conversation

A new conversation starts as a draft. The Session is created when you send the first message.

1. In the sidebar, select **New chat**. The draft opens on the agent in the Project's **New chat defaults**, as long as that agent still exists in the Project; otherwise on `default_agent`, and otherwise on the first agent.
2. Above the composer, pick the **Agent**, the **Workspace** (a directory on the server, chosen in a directory browser; to use none, select **Start in a temporary workspace** at its bottom left), the **Approval mode**, the **Model** and the **Thinking level**.
3. Type your message and press Enter.

Once the Session exists, its Workspace is locked; its model can still change, see [Switch the model](#switch-the-model).

Good to know:

- The Project's **New chat defaults** (in **Project settings**, see [Web App](/web-app#projects-and-members)) prefill a new draft's agent, Workspace and approval mode, and the model starts as the Project's default model. A message sent before those defaults are read waits for them; if they cannot be read, the page says so and offers **Retry**. The thinking level shows the agent's own level, else the Project default, as it applies on the draft's model; the conversation stores that level when it is created.
- Switching the thinking level or the model in a draft makes it the new default: the level is written back to the selected agent's `model.thinking_level` immediately, and the model carries over to your next conversation.
- A draft keeps its selections, text and Skills per user and Project. If you select **New chat** while a draft holds typed text, that draft moves to a **Drafts** group in the sidebar.

There are four approval modes. See [Tools and Approvals](/tools).

| In the picker | Mode | Tool calls |
| --- | --- | --- |
| **Allow all** | `allow-all` | Every call runs without asking |
| **Deny all** | `deny-all` | Every call is denied |
| **Allow reads** | `read-only` | Read-only tools run; every other call waits for your approval |
| **Always ask** | `always-ask` | Every call waits for your approval |

While the server's sandbox is on, the picker lists the admin's [presets](/settings#sandbox) instead, such as **Workspace write**: each sets an approval mode and what commands may write and reach.

### Start from an example prompt

Below the composer, the draft page files example prompts into folders, with one folder open at a time. Select a row to fill the composer with that prompt. Nothing is sent, so you can read and edit it before you send it. A built-in example also selects the Skills it needs.

### Save your own shortcuts

The last folder, **My shortcuts**, holds up to 3 prompts of your own.

1. Type the prompt into the composer.
2. In **My shortcuts**, select **New shortcut**. The editor opens with the composer's text, and suggests its first line as the **Name**.
3. Save.

A shortcut is a name (at most 40 characters) and a prompt (at most 4000 characters). It pins no Skills. Shortcuts are stored per user on the server, so they follow you to another browser or machine. Each row has edit and delete actions, and deleting asks first. The folder header counts them, such as `2/3`, and the **New shortcut** row disappears once 3 are saved; the cap keeps this folder the same height as a built-in one.

## Send a message

Press Enter to send, and Shift+Enter for a new line. In an empty composer, the up and down arrows recall the messages you typed earlier in this Session.

### Attach images, audio and files

- Paste images, audio clips or any other files into the composer. A model with audio input can hear WAV and MP3 clips.
- Paste a very long text (more than 20,000 characters or 400 lines, such as a whole log) and it is attached as a text file named `pasted-<date>-<time>.txt` instead of filling the text box, so typing stays responsive; the model still reads all of it. In goal mode, which takes no file attachments, it is pasted as text.
- In the + menu (**More input options**), select **Upload image** or **Upload file**.
- In the + menu, select **Upload recording** just below **Upload file**. You can listen to the clip before sending it. While recording, the toolbar shows a cancel control and a level meter. Select the checkmark beside Send to finish or press Esc to cancel. The clip is a 16 kHz mono WAV named `recording-<hhmmss>.wav`, and recording stops by itself after 10 minutes. On a model without audio input the entry is disabled and says so.

An attachment can be any type. Selected images and files show as removable tiles at the top of the composer, in the order you picked them: the images first, each at its own shape, then audio clips with a play button, name, format, size and length, then the files with their name, type and size. A message with attachments and no text can be sent.

A WAV or MP3 file up to 20MB becomes an audio clip only on a model with [audio input](/models); the model then hears it. Otherwise an audio file is an ordinary file attachment, and a line above the tiles says so.

Images are compressed in the browser before they upload: at most 2000 pixels on the long edge and 1.5MB, and a photo taken upright is turned upright. To keep full size and quality, turn on **Upload original images** under [Settings › Chat & notifications](/settings#chat-notifications) (kept with your account, for the images you pick from then on): photos then keep their full size and quality, and one over 3.75MB or 8000 pixels is still compressed so the model accepts it.

Limits apply at two moments:

- When you pick or drop a file: a file over the per-file size (100MB by default) or an image over 20MB is refused before anything is read, and the message names the limit in force.
- When you send: a message carries at most 20 files and 120MB in total by default. Over that, the send fails with "Too many files attached to one message." or "The request is too large."

An admin can change both sizes under [Settings › Server › Advanced › Upload limits](/settings#upload-limits). The 20MB cap per image or audio clip does not follow them: the model is sent the picture or sound itself, and providers refuse media far smaller than a file attachment may be. Images and audio clips do count toward the per-message total.

On send, attached files are written into the Session's scratchpad, which is deleted with the Session. The sent message shows the same tiles above its text, and clicking an image opens it large; the file contents never enter the conversation, and the model opens each file by path with its file tools. Images are saved to the scratchpad the same way and named by path in the message, so the Agent can open one again later; a model with image input also sees the picture, and a model without it reads the file by path, with a hint above the composer saying so. Audio clips are saved and named by path the same way. In the sent message, a file tile for an audio file (wav, mp3, m4a, aac, ogg, oga, flac or webm) has a play button.

### Drag files onto the chat

Drag files onto the conversation or the composer, on the chat page or the draft page.

- While the drag is over that area, a "Drop files to attach" overlay covers it. Dragging text, or anything that is not a file, is ignored.
- Release to attach the whole batch. Images go the same way as pasted images, WAV and MP3 files become audio clips on a model with audio input, and everything else becomes an attachment, with the same checks and messages as the + menu.
- Dropping works while a Task runs; the attachments then follow the [mid-run send mode](#steer-queue-or-interrupt).
- In goal mode, dropped images and audio clips are attached and files are refused with a notice.

Only the chat area attaches. Dropping a file on the sidebar, the top bar, another panel or a page without a composer does nothing, and the browser does not navigate away to the file. The Files panel is the other drop target, and it uploads into the Workspace instead; see [Files panel](/files). The Files panel can also add a file, a directory or a selected passage to your message as a chip.

### Use slash commands

Type `/` to open the slash menu. Press Enter or Tab to run the highlighted entry. The menu does not open while a Task runs or compacts.

| Command | What it does |
| --- | --- |
| `/compact` | Compacts the context |
| `/agent` | Hands the conversation to another agent; see [Hand off to another agent](#hand-off-to-another-agent) |
| `/model` | Opens a new conversation on another model; see [Switch the model](#switch-the-model) |
| `/goal` | Turns on goal mode; see [Set a goal](#set-a-goal) |
| A Skill's name | Selects or clears an installed Skill; selected Skills are sent with the message |

`/compact`, `/agent` and `/model` appear only in a started conversation: a draft has no context to compact, and it picks its agent and model up front.

### Set a goal

**Goal mode**, in the + menu or through `/goal`, turns your message into an objective. The harness then keeps running Tasks until the goal is complete, blocked or out of its **Token budget**, which you can set on the goal chip.

- The agent needs the `goal` plugin.
- The objective must be text. Images and audio clips can come along, and file attachments are refused.
- Goal mode cannot be turned on while a Task runs.

See [Goal mode](/goal-mode).

## While a Task runs

While a Task runs, the composer stays live and the toolbar keeps a single action button. With an empty composer it is **Stop**, which ends the Task; it also stops a running compaction.

### Steer, queue or interrupt

When you type while a Task runs, the button sends according to the **Mid-run send mode** under [Settings › Chat & notifications](/settings#chat-notifications). The choice is kept with your account.

- **Steer** (the default): the button reads **Send to the running agent**. Your text, images and files reach the agent with its next turn. Until then the message waits in a tray on the top edge of the composer, one row each, marked "Queued"; once delivered, it appears as your bubble, like any message you send, where the agent received it.
- **Queue**: the button reads **Queue as the next message**. The server holds the message and sends it as an ordinary new message when the run finishes. Until then, a line above the composer shows each queued message ("Follow-up queued — sent when this run finishes: …"). The queue survives a page reload.
- **Interrupt**: the button reads **Interrupt and send**. The run stops at once and the message goes out right after the turn it cut, carrying whatever the agent had done and written so far. Steering that had not been delivered yet comes back to the composer, as it does on **Stop**. While the run winds down, a line above the composer reads "Interrupting — sent next: …".

Some drafts cannot be steered:

- Selected Skills with no text, image or file go to the queue.
- With a staged `/agent` pick, sending opens the new conversation right away.
- With a staged `/model` pick, sending waits until the turn finishes. The button stays **Stop**, and a line above the composer explains the wait.

### Recall a message or send it now

A steering message that has not reached the agent yet (a "Queued" row in the tray) and each queued follow-up end in a **Recall** button, a curved arrow. It puts the message back into the composer, in front of what you have typed, attachments included, so you can edit and send it again.

Before the Recall button sits an **Interrupt** text link. It works like sending in Interrupt mode: the run stops and the message goes out right away.

- A steering message that already reached the agent cannot be recalled, and neither can a follow-up that has started.
- When the run ends before a steering message is delivered, for example because you pressed **Stop** while a tool was running, the message returns to the composer by itself, attachments and all.
- When the server stops before the agent has received your messages, for example because you quit the desktop app, the run they were for is over and none of them is sent. They return to the composer the next time you open the conversation: in the order you sent them, as one text, with their attachments. Send them before you reload the page: a reload drops attachments that were not sent. A message the agent had already received stays in the conversation and does not come back.

### Approve tool calls

When a tool call needs your approval, it shows allow and deny buttons in the conversation, and its step group opens. Above the buttons stands the call itself, with every argument whole:

- A command keeps its lines and blanks. A long one scrolls inside its box, which says how many more lines there are, and **Show all** opens it to its full length.
- Characters you would not see, or that change the reading direction, appear as marks such as `U+202E`, and the card says how many there are.
- A path that leads outside the Workspace is pointed out next to the buttons, with where it leads. It is checked again when you allow the call: if it has come to lead outside since, you are asked again. For a command, only its working directory is checked.
- An argument the call gives more than once is pointed out there, too: only the last value counts, and the card shows that one.
- When the start of a tall card is out of sight, **Starts above** next to the buttons brings it into view.
- The agent's own description of the call stands under it, marked as the agent's.

A subagent's pending approval shows as an hourglass on its row. You can change the approval mode during a Session. See [Tools and Approvals](/tools).

### Send a tool call to the background

When an `exec_command` or `run_subagent` call, or an `input_command` / `input_subagent` call waiting on that work, has been running for 10 seconds, its row offers **Send to background**. The call returns at once with a handle to the work, nothing is stopped, and the turn continues instead of waiting. The result arrives later as a background-task notice. The row then shows **[Background]**, and a moved command appears under [Processes](#processes).

### Retry or give up

When a model request fails and the harness waits at least 2s before retrying, the retry line counts down to the next attempt. Select **Retry now** to skip the wait, or **Give up** to stop the Task.

A request the model provider rejects, for example because of an invalid API key, ends the run with an error line ("[Error]: llm request error: …"). Fix the problem, such as updating the key on the [Models](/models) page, and send again.

While the error line, or the "[Aborted]" line left when you press **Stop**, is the last thing in the conversation, it offers **Retry**. Retry sends that turn again without a new message, and the model picks up from what it had already written.

## Change the thinking level

The composer's thinking level picker offers the levels the conversation's model tells apart (see [Thinking levels](/models#thinking-levels)): `none` only where the model can turn thinking off, and **Off** / **On** for a model that can only do that.

In a started conversation, the picker shows the agent's configured level (or "—" when the agent sets none) and follows it until you pick one yourself. Until then, your sends carry no level, so changes to the agent's settings keep taking effect. A level you pick is stored on the Session:

- It survives a page reload.
- It applies to every later run of the conversation, whatever you later change in the agent's settings.
- It is never written back to the agent's settings.

Changing the level mid-conversation lowers the prompt-cache hit rate and raises cost, so a dialog asks first:

- **Compact, then switch** (recommended): compacts the context like `/compact`, then applies the level. If the compaction fails, is aborted or cannot start, the level is still applied, and a notice or error says so.
- **Switch anyway**: applies the level at once.
- **Cancel**: keeps the current level.

A compaction can only start on an idle conversation, so while a Task runs the first choice is disabled with a note, and the other two stay available. The dialog is skipped when the conversation has no messages yet, when you pick the level already shown, and right after a successful compaction.

## Switch the model

There are two ways to change the model, and they do different things.

### In this conversation

Select the model name in the composer's toolbar and pick another model. The picker is disabled while a Task runs or a compaction is under way, and picking the current model does nothing. A dialog asks first, because the switch compacts the context on the current model before moving on:

- **Compact and switch**: the context is compacted on the current model (always a summary, even when the agent is configured to discard), and the conversation then continues on the new model. If the compaction fails, the conversation still moves: the new model gets the path of this conversation's Trace file instead of a summary, and reads the earlier history from it when it needs to. If you stop the compaction, the conversation stays on the current model.
- **Cancel**: keeps the current model.

Right after a compaction or another switch there is nothing to compact, so the dialog says nothing is compacted again and the button reads **Switch**; a conversation with no messages yet switches at once. When the current model is unavailable (removed from the model configuration, or without a key), the dialog says nothing is summarized and the new model gets the Trace file path; the button reads **Switch**, and no request is sent to the unavailable model.

The switch shows in the conversation as a compaction row followed by a "Model switched · A → B" marker (the marker alone when there was nothing to compact: right after a compaction or another switch, or when the last request never completed). A switch that handed over the Trace file path reads "Model switched · A → B · handed over by Trace", after the failed compaction row when there was one; hover it to see the file. A stopped compaction shows as a stopped compaction row with no marker. Once switched, the model badge, the context window and the cost estimate follow the new model.

### In a new conversation

`/model` opens a new Session that continues the conversation on another model and leaves this one as it is.

1. In the composer, type `/model` and pick a model. It appears as a chip above the text, and nothing is sent yet.
2. Type a message if you want. With an empty composer, "Continue this conversation on the new model" is sent.
3. Press Enter.

The new Session keeps the agent, the Workspace and the approval mode. It opens with a "New conversation on another model (was …) — continues the original" banner that links back, and the model reads the earlier conversation's Trace file when it needs the history.

- The handoff waits until the Session is idle, because it continues from the Session's Trace, which a running turn or a compaction is still writing. A line above the composer says so while it waits.
- To cancel, select × on the chip, or press Backspace at the start of the text.
- The chip is saved with the draft, so it survives a reload or a visit to another conversation.

## Hand off to another agent

1. In the composer, type `/agent` and pick an agent. It appears as a chip above the text, and nothing is sent yet.
2. Type the message to carry over.
3. Press Enter.

A new conversation opens with that agent and your text, showing where it was handed off from. With an empty composer, only the handoff itself is sent. As with `/model`, × or Backspace cancels, and the chip is saved with the draft.

## Fork a conversation

Under each finished reply, a stats line shows input and output Tokens, TPS, elapsed time and cost, then the reply time, copy and **Fork**. On a wide window the line appears when you point at the reply; on a phone it is always shown, without TPS. Fork is offered on replies that contain text.

1. Select **Fork** (**Fork chat from here**).
2. Confirm. The conversation up to this reply is copied into a new chat; the original stays unchanged.

The fork is a new Session with the same agent, model, Workspace and approval mode. Its Trace and scratchpad are independent copies, so images and files keep rendering even after the source chat is deleted. Forks of one chat are titled `Source title (1)`, `Source title (2)` and so on, in any interface language, and a number is never reused.

## Follow the agent's work

- **Text** renders as it streams, and thinking blocks can be collapsed.
- **Steps**, meaning thinking and tool calls, are grouped under a **Running** or **Done** header with the step count and time. The group is open while it runs, closes when it is done, and opens again when a call in it needs approval.
- **Tool cards** expand to show arguments and output, with a live timer while running. A card is headed by the description the model wrote or a shortened file path. Built-in tools go by short names (`read_file` reads as "read", with the full name in the tooltip); turn this off with **Tool short names** under [Settings › Chat & notifications](/settings#chat-notifications). Other tools, MCP tools included, always use their own names.
- **Compaction** leaves a row whose title is its status: **Compacting** while it runs and **Compacted** when it ends (**Clearing** and **Cleared** for a context clear), with its time. While it runs, the row opens a thinking section once the request's thinking arrives, and a result section when the summary starts; both are collapsed by default, each with its own time. The row folds back to one line when the compaction ends. A failed compaction keeps the title **Compaction** (or **Clear**) over a one-line reason.
- **MCP connect**, the first connection to the agent's MCP servers, leaves a row with the number of tools found and the names of unavailable servers. It expands into one group per server, with its status, tool count and connect time, and each group opens to its tool list or the error.
- **Subagents** each leave a row with their avatar, name, short Session id, a spinner while running, and an hourglass while one of their tool calls awaits approval. Selecting the row opens the **Agents panel**: a call graph of that Task at the top, with each node's elapsed time, and the selected subagent's live conversation below. In a low panel a line with a list of the subagents takes the graph's place. A subagent that waits for approval wears the hourglass there too. Nested tool cards and approvals work as in the main chat, the subagent has a composer of its own, and **Jump to this session** opens it as a full conversation. Subagent Sessions are not listed in the sidebar or under archived chats, so this panel is the way to reach one. When the current Task starts a subagent, the Agents panel opens by itself, once per Task.

### Rich output blocks

A reply can hold blocks that the chat draws as components instead of plain text:

- **Choice**: a question with options. Select an option to put it in the composer. When several picks are allowed, tick them and select **Fill in**. **Other…** clears the composer and moves you there to write your own answer. The option the agent recommends is marked **Recommended**.
- **Form**: several questions at once, each with the control its answer needs: a line or a box of text, a number with − and + buttons, a slider, option buttons or checkboxes, a dropdown, an on/off switch, or a date and time picker. The form's button stays unavailable until every required question is answered and every answer is valid. While an answer breaks its question's rule (out of range, too long, in the wrong format), its control is marked and the line under it says what is expected. Select the button and the answers go into the composer one per line, a switch as Yes or No.
- **Steps**: a numbered procedure. A warning or caution appears above the step it applies to.
- **Callout**: a short note, tip, caution or warning on one line, its icon saying which (point at the icon to see the name). A step's warnings, cautions and notes look the same.
- **Diagram**: a Mermaid diagram, such as a flowchart or a sequence diagram. **Show source** shows the text it is drawn from.
- **Weather**: the conditions and forecast at a place, with an illustration that moves (rain falls, clouds drift). It stays still when your system is set to reduce motion.
- **Clock**: the time now in one to four time zones. It ticks live.
- **Countdown**: the time left until a deadline or an event. It counts down live.
- **Metrics**: tiles with gauges for a snapshot, such as a quota or budget left, or the progress of a job. A tile takes the warning or danger colour when its value crosses the thresholds the agent set.
- **System resources**: a snapshot of one machine, with CPU, memory and swap as gauges, the disks as bars and the network as a line. A reading takes the warning or danger colour past fixed thresholds: 80 % and 95 % for CPU, memory and swap, 85 % and 95 % for a disk, one and two per core for the load.
- **Chart**: a line, area, bar, pie, scatter or histogram chart, or a single gauge, drawn from the data in the reply, with units on its axes and a legend when it has several series. Point at a bar, line, area or histogram chart to see the values at that point.

Weather, metrics and system resources are snapshots the agent took at the time shown on the block; they do not update. Only the clock and the countdown change while you watch.

Picking sends nothing. The composer gets ordinary text that you can edit, and you still select **Send**. If the composer holds text you typed, you are asked before it is replaced or cleared. A form's answers and a multi-select's picks are kept in this browser, so a reload or a visit to another conversation does not lose them; they expire after 7 days. Only the latest reply takes answers, and only until a message follows it; earlier replies, subagent conversations and the Trace show the same blocks read-only. A block that cannot be drawn shows its source under a one-line reason.

Outside the Web App the blocks arrive as plain text. In `penguin chat`, `penguin run` and [remote control](/remote-control) chats, a choice reads as numbered options that you answer with a number or in your own words.

### Older messages

A conversation opens on its latest 20 turns. Scroll near the top to load 20 more; your reading position stays in place. A turn with a very large output can make one load hold fewer turns. Pictures load as they scroll into view. If loading fails, select "Failed to load earlier messages — click to retry". Once nothing older remains, "Beginning of conversation" marks the start. Turn numbers and header statistics count from the start of the conversation, so they match a full load.

To return to the newest message, select **Jump to latest**. In a longer conversation, ticks in the left margin mark each exchange: point at a tick to preview it, and select it to jump there. Where the margin has no room, such as on a phone, an **Outline** button in the toolbar lists the same exchanges.

### Find in the conversation

Ctrl+F (⌘F on a Mac) opens a find bar in the conversation's header. It searches the area that holds the focus: the conversation, a subagent's conversation in the Agents panel, the conversation list, or the Files panel. With the focus anywhere else, it searches the conversation. Ctrl+Shift+F (⇧⌘F) searches every area on screen at once and lists each match with its area and the text around it; select a row to go there. The layers button in the bar switches between one area and all of them.

Typing updates the count without moving the page. Press Enter to show the selected match and again to go to the next one; Shift+Enter goes back. **Aa** matches case, and Esc closes the bar. While you search, collapsed step groups in the searched area open so that the steps listed in them can be found, and they fold again when you close the bar; a step's own output stays folded and is not searched. Earlier messages that are not loaded cannot be found: the bar then shows **Load and keep searching**, which loads them and continues upward from the match you were on.

Both keys are defaults: change them under [Settings › Keyboard](/settings#keyboard). In a browser they replace the browser's own find wherever a conversation is on screen or the focus is in one of these areas; everywhere else the browser keeps them.

## Use side panels

The chat page has two docks for panels: the right sidebar and the bottom panel. The **Right sidebar** and **Bottom panel** buttons at the top right of the chat toolbar show and hide them. An empty dock offers a list of panels to open; **Add panel** adds another, and a panel can move to the other dock. Panels become available once the conversation has started, except **Files**: on the new-chat page it browses the folder picked for the new conversation, from the **Files** button right of the Workspace pill (see [Files panel](/files#open-the-files-panel)).

| Panel | What it shows |
| --- | --- |
| **Agents panel** | The Task's subagents: the call graph and each subagent's live conversation |
| **Terminal** | The conversation's terminals, one tab each; see [Use a terminal](#use-a-terminal) |
| **Files** | The Workspace's files, with preview, editing and upload; see [Files panel](/files) |
| **Memory** | The agent's memory |
| **Trajectories** | The conversation's Trace files: a summary, per-turn statistics, an execution timeline and each event, with **Export** |
| **Remote control** | Binding the conversation to a messaging app; see [Remote control](/remote-control) |
| **Scheduled tasks** | Tasks that send prompts to this conversation on a schedule; see [Scheduled tasks](/schedules) |

Each conversation remembers its own panel layout in this browser, and switching conversations restores it. Hiding a dock keeps its panels as they were, including unsaved edits. While a subagent waits for approval, an hourglass marks the button of the dock that holds the Agents panel, or the **Right sidebar** button when the panel is closed. A press on the marked button of a closed panel goes to the request.

To make a dock as large as it goes, select **Full screen** in its header, or drag its edge past the widest (for the bottom panel, tallest) it can be. The right sidebar then covers the conversation and the bottom panel grows up to the toolbar; the toolbar with the title and statistics, and the sidebar on the left, stay where they are. Its tabs and **Add panel** keep working. To come back, press Esc, select **Exit full screen** in the same place, or drag the edge back. In a terminal and in an app, Esc is theirs. Full screen also ends when you switch conversations, hide the dock or close its last tab, or when a panel opens in a dock it covers.

### Open panels with the shortcuts launcher

When the right sidebar is closed on a desktop-width window, or no panel is open on a narrow one, a round **Shortcuts** button floats 32px inside the right edge of the conversation. It is not shown on the draft page or while the conversation's history is loading or failed to load.

1. Select the button, or focus it and press Enter or Space. A fan of round entries opens to its left: **Agents panel**, **Terminal**, **Files**, **Memory**, **Trajectories**, **Remote control** and **Scheduled tasks**, then **Hide launcher**.
2. Point at an entry, or focus it, to see its name under the button.
3. Select the entry. The panel opens in the right sidebar on a desktop-width window, or in the bottom sheet on a narrow one, and the button disappears.

Good to know:

- The entries show icons only, with no tooltips: the name appears under the button. While the button itself is pointed at or focused, its caption says what a click does: **Open** or **Close**.
- Up and down arrows move through the button and its entries, and Home and End jump to either end. Esc, a click elsewhere, scrolling, or tabbing away folds the fan.
- Near the top or bottom of the conversation, the fan shortens to what fits.
- Drag the button up or down along the edge; a short press is still a click. It springs back to the edge, never rests over the toolbar or the composer, and keeps its position in this browser for every conversation.
- While the right sidebar is closed and a subagent awaits approval, the button and its Agents panel entry show the hourglass.
- **Hide launcher** puts the button away for good, and a message says where to turn it back on: the **Shortcuts launcher** switch under [Settings › Chat & notifications](/settings#chat-notifications).

### Use a terminal

In the docks, terminals live in one **Terminal** panel per conversation; they also open on the standalone `/terminal` page. The panel's top row holds the conversation's terminals as tabs, each with its number and title: select a tab to switch, **+** to start another terminal, and a tab's × to close that terminal after a confirmation. When the last terminal is closed or exits on its own (after `exit`, say), the panel closes with it. A terminal belongs to the conversation that opened it: it shows up only in that conversation's panel, and no other conversation can see or open it; terminals opened for the conversation on another device or browser are listed there too. A new conversation has no terminal until its first message is sent. Each runs your login shell with your own startup files, then puts this installation's `penguin` first on PATH, the same one agents get (see [PATH launcher](/configuration#path-launcher)).

- Ctrl+` shows or hides the Terminal panel, opening it in the right sidebar if it is not open yet and starting a terminal if the conversation has none.
- Ctrl+Shift+` starts another terminal in the panel.
- Ctrl+Alt+`, with a terminal focused, closes that terminal after a confirmation, like the × on its tab. The keystroke never reaches the shell. Ctrl+W does: it is readline's delete-word.

The three terminal keys use the Control key on a Mac too.

## Check Session stats

The right side of the chat toolbar shows the Session's totals: Tokens, cost and elapsed time. While the conversation has background tasks, an icon with their count sits beside them. On a narrow screen, a single **Session info** icon stands in for all of them. While a Task runs, an hourglass and **Running** show next to the title.

Select the totals to open the details card:

- **Agent**, **Model**, the Session id (with a copy button), the **Workspace** path and when the Session was **Created**.
- **Total Tokens**, including the cache hit rate and subagents' usage.
- **Cost**, shown only for priced models; an asterisk means some usage has no price.
- **Elapsed**, with two parts in parentheses, such as `Elapsed 10.3s (API 5s, tools 5.3s)`. API is the time spent in model requests, minus time waiting for your approval. Tools is the wall time covered by tool calls, so tools running in parallel count once. The two are separate measurements, not a split of the total: a background tool overlaps the model's decoding, and approval waits and harness overhead belong to neither, so they can add up to more or less than the total.

Copy buttons across the app confirm in place: the icon turns into a check mark for a moment. **Copy Session ID** in a conversation's row menu shows a "Copied" message instead.

### Processes

Under **Processes**, the details card lists the background processes the conversation started: commands that ran past their wait time, commands started with `run_in_background`, and commands moved with **Send to background**. Each row shows the command, the start time and the pid. A running row links to the service the process serves, when one is detected (the last local URL its output printed, or a port its process group listens on).

- **Stop** ends the whole process group and removes the row. The conversation is told the process was stopped, not that it failed, so the model knows the server is gone without treating it as a crash to restart.
- An exited row is labeled "exited" and has **Remove**, which deletes the entry from the list.

> [!WARNING]
> Removing a process is immediate and final. Its captured output goes with it, and the model can no longer be asked to read that output. Keep the row until you are done with it.

## Manage the context

The context ring at the right of the toolbar shows how full the context is, measured against the point where compaction starts: the agent's `compaction.max_context_length`, capped by what the model's window allows. It turns amber past 80% and red past 95%. Right after a compaction, the ring is empty until the next request reports the usage.

Select the ring to open the context panel:

- How much is used, out of the room up to where compaction starts.
- A bar of that room, one color per kind: **System prompt**, **Tool definitions**, **User messages**, **Model messages**, **Tool requests** and **Tool results**, then **Free space**. The percentages count against the same room, so they add up to the figure at the top. Select a piece of the bar or its row to keep it highlighted, and select it again to release it.
- The **Compaction threshold** and the model's **Max context**.
- **Top 5 tools** or **Top 5 files**, switched by the **Tools** and **Files** buttons. Files are listed by name, with the full path on hover.

The model service reports the total. The size of each part is an estimate.

### Change the compaction threshold

1. Open the menu beside **Compaction threshold** and pick a size. **Model maximum** is the most the current model allows, and **Other…** takes any number.
2. The **Change the compaction threshold** dialog opens, and you can still edit the number. Esc cancels.
3. Confirm. The threshold is saved to the agent and holds in all its conversations; it applies to this one at once, even mid-run. The message that follows offers **Undo** for ten seconds.

A value above the model's window is accepted, with a note that the window's size is what takes effect. When the model's window is smaller than a threshold you set, a notice above the composer says at what size compaction starts instead, with a button that changes the setting to that size and **Dismiss**. An agent on the threshold it was created with shows no notice. The same place tells you when the provider refused a request and the conversation went on from a Trace hand-off note: the model's context window is probably set larger than the provider serves, so correct it or lower the threshold (see [When the provider refuses a request](/configuration#when-the-provider-refuses-a-request)). Only one of the two notices shows at a time.

## Organize the conversation list

The sidebar lists the Project's active conversations. Archived ones, including the conversations a program opens, are listed under [Settings › Storage & backup › Archived chats](/settings#archived-chats) instead; see [Archived conversations](#archived-conversations). **Search chats** searches the titles of all of them, on this server and on connected machines: the loaded matches show at once, and the rest join as each server answers. If one does not answer, the list says which.

In **List options** (the sliders icon at the top of the list):

- **Group by**: **Group by workspace** (the default), **Group by agent** or **Group by time** (**Past day**, **Past month** and **Earlier**).
- **Sort by**: **Most recent** or **Manual order**, where you drag rows. Manual order is offered only with a mouse or trackpad.

The button beside it follows the grouping: **New workspace**, **Create agent** or **New chat**. Groups can be pinned, reordered by dragging, and have a + button that starts a new chat in them.

When grouped by Workspace, the directories the system creates for itself fold into one **Temporary workspaces** group: the Workspace a conversation gets when you choose none, and the Test Workspace an evaluation creates for each case and run. Both live directly under the agent's `workspaces/` directory, and every directory there joins this group. A Workspace whose conversations are all archived has no group, and the Workspace groups come in the order of their newest active conversation: an archived run does not move one up.

A group shows its ten most recent conversations. **Show N more chats** shows all the others at once, and **Show less** folds back to the first ten. When grouped by time, the three periods are one list: ten conversations show in all, and a single **Show N more chats** row below the last period shows the rest; a folded period does not count toward the ten. Every group is in the list, however many there are.

### Row actions

- Point at a row to swap its last-active time for two buttons: **Archive** and **More** (…). Tabbing to either one shows it too.
- Right-click the row, long-press it on a touch screen, press Shift+F10, or select **More** to open its menu: **Pin**, **Rename chat**, **Remote control** (see [Remote control](/remote-control)), **Archive**, **Copy Session ID** and **Delete chat**. Esc, a click elsewhere or scrolling the list closes it.
- **Archive** moves the conversation out of the sidebar to [Archived chats](/settings#archived-chats). Every row in the sidebar is an active conversation, so there is no **Unarchive** here. A conversation on a connected machine has no **Archive**: the Archived chats page lists this server's conversations only.
- **Delete chat** asks for confirmation. Deleting removes the conversation's messages and Trace for good, along with its subagent Sessions.

The right-click menu replaces the browser's own menu only on conversation rows and in the Files panel. A pinned conversation sorts to the top of its group, and pins are remembered per Project in the browser.

### Row marks

| Mark | Meaning |
| --- | --- |
| Turning hourglass | The Session is running |
| Squeezing bar | The Session is compacting |
| Green dot | A run finished that you have not looked at yet; only on conversations you started, never on one a program opened |
| Small green activity trace | The Session still has background tasks: commands running past their wait time, or background subagents mid-round. The tooltip counts them, such as "2 background tasks" |
| Amber count | Tool calls waiting for approval |
| Pin | The conversation is pinned |
| Remote control icon | A messaging connection is enabled for the conversation |
| Alarm clock | A scheduled task bound to the conversation will still fire; see [Scheduled tasks](/schedules) |
| Plug, calendar or `>_` prompt | A conversation a program opened, in the sidebar because you unarchived it: what opened it, the Agent API, a scheduled task's run or `penguin run`. Point at the mark to see which |

The background-task mark does not depend on the others: an idle conversation whose dev server is still running keeps it, and it disappears as soon as the last task ends, without a refresh.

### Archived conversations

A conversation is archived when you archive it, or when a program opened it and you have not unarchived it. A program's conversations are archived from the start:

- those an external program opens through the [Agent API](/agent-api);
- the new Session a scheduled task opens on each run;
- the Sessions `penguin run` creates, including the Test Sessions an evaluation starts for every case and run.

Archived conversations are listed under [Settings › Storage & backup › Archived chats](/settings#archived-chats), where you can search and filter them, and unarchive or delete them one at a time or in batches.

- Unarchiving brings a conversation back to the sidebar. One that a program opened then stays there through its later runs, until you archive it again.
- A program can keep working in an archived conversation: an Agent API call or a scheduled task continues it, and it stays archived.
- Archiving the conversation on screen takes you to a new chat, as **New chat** does.
- Opening an archived conversation's link shows only its title, its last-active time and its source (**User** for one you started), with "This chat is archived. Unarchive it to read it; it returns to the sidebar.", an **Unarchive** button and a **Delete** icon. Its messages are not loaded, and it has no composer or side panels. **Unarchive** loads the conversation in place and puts it back in the sidebar; **Delete** asks first.
- Subagent Sessions are listed neither in the sidebar nor under Archived chats. Open one from its parent conversation's Agents panel with **Jump to this session**. While the parent is archived, its Agents panel is not shown, so its subagents are out of reach until you unarchive the parent.
- Company mode's desk and ticket Sessions are not listed in either place, in either mode: they are listed only in [company mode](/company-mode)'s own views.
- **Last conversation**, the conversation that opens after you delete the one on screen, and [Task completion notifications](/settings#chat-notifications) consider only the conversations in the sidebar.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Enter | Send the message, or run the highlighted slash command |
| Shift+Enter | New line |
| Up / Down | In an empty composer, recall earlier messages of this Session |
| Tab | Run the highlighted slash command |
| Backspace | At the start of the text, remove a staged `/agent` or `/model` chip |
| Shift+F10 | Open the menu of the focused conversation row, or of the Files panel |
| Esc | Close a menu or the find bar; fold the shortcuts launcher; cancel a pending threshold change |
| Ctrl+Alt+S | Open **Search chats** in the sidebar |
| Ctrl+Alt+N | Start a new chat |
| Ctrl+, | Open **Settings** (on a Mac, in the desktop app) |
| Ctrl+F | Find in the conversation, or in the area that holds the focus |
| Ctrl+Shift+F | Find in every area on screen |
| Ctrl+Z | While a notice with **Undo** is showing, undo what it names; press again for the change before it |
| Ctrl+Alt+1 | Show or hide the sidebar |
| Ctrl+Alt+2 | Show or hide the right sidebar |
| Ctrl+Alt+3 | Show or hide the bottom panel |
| Ctrl+` | Show or hide the Terminal panel |
| Ctrl+Shift+` | Start a new terminal |
| Ctrl+Alt+` | Close the focused terminal, after confirmation |
| Ctrl+S | Save in the Files panel's editor or the handbook |

On a Mac, ⌘ takes the place of Ctrl in Ctrl+S, Ctrl+Z, Ctrl+F, Ctrl+Shift+F and in the Ctrl+Alt rows other than the terminal's (⌘S, ⌘F, ⌥⌘S); the three terminal keys use the Control key there too. Every row from Ctrl+Alt+S down is a default: change it under [Settings › Keyboard](/settings#keyboard). In the macOS desktop app, the menu bar offers the same commands and shows the combinations you have set.

## Limits

| Item | Limit |
| --- | --- |
| Image | 20MB each, counted toward the per-message total |
| Audio clip | WAV or MP3, 20MB each, counted toward the per-message total; a recording stops at 10 minutes |
| Attachments per message | 20 files |
| Attachment size | 100MB per file and 120MB per message by default; set by an admin under [Settings › Server › Advanced › Upload limits](/settings#upload-limits) |
| Shortcuts | 3 per user; name up to 40 characters, prompt up to 4000 |
| History | The latest 20 turns on opening, then 20 more per load; at most 4 MiB of messages per load, but always at least one turn |
| Conversation list | 10 conversations at a time per group; 10 groups per page |
| Send to background | Offered after a call has run for 10 seconds |
| Retry countdown | Shown for waits of 2s or more |
| Context ring | Amber past 80%, red past 95% |

## How it works

Some of what you do in the chat travels as structured text in the conversation, which you may notice in the Trace:

- `/model` starts the new Session with a `[model_switch_from]` block naming the source Session, its title, its Trace file, its Workspace and the previous provider and model, followed by your message. The new conversation shows the block as the "New conversation on another model" banner. A switch inside a conversation is recorded as an ordinary compaction, and the new context's `session_meta` names the new model; it writes the same block only when it hands over by Trace path, and the block then names this conversation itself.
- A steering message is sent as a `[user_steering]` user message with the agent's next turn.
- Selected Skills travel with the message in a `[use_skills]` block.
- Each attached file adds an `[attached file: <path>]` line to the message.
