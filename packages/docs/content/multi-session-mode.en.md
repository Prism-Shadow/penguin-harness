---
title: Multi-session Mode
description: One conversation hands each task to a session of its own in the workspace it belongs to, and shows how all of them stand on one live board.
---

With Multi-session mode on, the agent of a conversation hands work out instead of doing it. It asks in which folder each new task belongs, opens a session there, gives you the link and stays free to talk. A board in the conversation shows how every session it started stands.

- To start work in several folders, see [Hand out work](#hand-out-work).
- To know what the columns mean, see [Read the board](#read-the-board).
- To end what a session does, see [Stop a session](#stop-a-session).
- To know what a session may do, see [Rights](#rights).

## Hand out work

**Before you begin**

- The agent has the `multi-session` plugin. A new `default_agent` has it; on any other agent, install it from the **Plugins** page.

1. Switch on **Multi-session mode** in the composer, or type `/multi-session`. It does not run together with self-evolution mode: turning one on turns the other off.
2. Say what you need. Several tasks fit in one message.
3. Pick a folder for each task and send the answer. The choices are the folders you worked in lately and **Another folder**. If your message already names the folder, the agent does not ask.

Each task becomes a session of its own. It is not listed in the sidebar; the link and the board open it in the app, and you can write to it there. To add something to work under way, you can also say so in the first conversation: the agent passes it on.

When a session ends, asks something or fails, the agent tells you once. A question comes to you as it was asked, and your answer goes back.

## Read the board

| Column | What stands there |
| --- | --- |
| **Needs you** | A session that asks you something, waits for an [approval](/tools#approval), failed, or was cut off when the server restarted |
| **In progress** | A session at work, or one that has not started yet |
| **To check** | A session that finished, or one that ended without saying what came of it |
| **Done** | What you marked as checked or stopped |

To see the board wherever you are in the conversation, select the **Session board** button in the toolbar above it. The board opens beside the conversation, or below it in a narrow window; select the button again to close it. The number on the button is how many sessions stand under **Needs you**.

The board keeps itself up to date and stands in the conversation once. When the agent names it again, you see one line that takes you to it.

A session says itself whether it is done, has a question or failed. The board shows that report and never guesses from the text of a reply.

After a server restart the board still has every session. A run that the restart ended reads **Cut off by a restart**. **Continue** writes the message that takes it up again; you send it.

## Stop a session

Select **Stop** on the board, or open the session and stop it there. Both end what the session does now, and you can go on with it later. Ending the command in the first conversation that started the session does not stop the session.

## Rights

A session starts with the agent, model, thinking level, approval mode and sandbox of the conversation that opened it. The agent has no way to give it more. Changing them later in the conversation does not change sessions that are already open; change them in the session itself.

A session opened this way cannot open further ones.
