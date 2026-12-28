---
title: Exploration Mode
description: A background agent looks back over the conversation, remembers your habits, and checks on the web whether what the task relies on has changed.
---

With Exploration Mode on, a background agent now and then looks back over the conversation. It notes how you like things done, checks whether what your task relies on has changed since the model was trained, and hands your agent a short note with its sources. You keep working meanwhile. When it finds something, one line in the conversation says what; when it finds nothing, it says nothing.

The mode helps when an answer depends on a rule, a version or a date that changed recently: it can catch outdated knowledge. Two things to know before you switch it on:

- It works in the background, so a correction can come after the first answer.
- It costs more. In our test with DeepSeek flash a conversation cost about 0.02 USD with the mode and 0.004 without.

Read on:

- To switch it on, see [Switch it on](#switch-it-on).
- To see or correct what it remembers, see [Your habits](#your-habits).
- To know where it looks and what leaves your machine, see [What it looks up](#what-it-looks-up).
- To know when a hook changes without asking you, see [Changes to hooks and Workbench code](#changes-to-hooks-and-workbench-code).

## Switch it on

**Before you begin**

- The agent has the `explore` plugin. A new `default_agent` has it; on any other agent, select **Add** in the composer's **Conversation modes** menu.

1. Open **Conversation modes**, the button beside `+` in the composer, and switch on **Exploration mode**, or type `/explore`. It stays on in this conversation until you switch it off.
2. Work as usual.

A look starts after the conversation was [compacted](/agent-loop#compaction). To have one more often, say so in the conversation, for example "look back after every 10 messages": the next look sets it. You can also set it yourself in the file `explore.json` in the agent's state folder, `agent_state/`: `{ "every_rounds": 10 }`. `0` means only after a compaction.

A look costs a subagent's tokens. It ends after ten minutes or 300,000 new tokens at the latest. An agent has one look at a time, and none starts while a [self-evolution](/self-evolution-mode) run is under way.

## Your habits

Habits are kept in the agent's Memory, in `memory/user/habits.md`. Each entry names the messages it comes from. One remark is not a habit: an entry needs two of your messages, or one in which you state a rule, such as "always answer in German".

You can read, change and delete the file in the agent's settings under **Memory**. What you say later counts more than what the file says. Keys, health, politics, religion and money are left out.

## What it looks up

- **Versions.** The background agent looks up the libraries and products your task names in npm, PyPI, crates.io, endoflife.date and GitHub, and reads their release notes. This needs no key.
- **Pages.** It opens documentation and announcements, each from its own site.
- **Web search.** It searches the web only when your Project has a web search model. Bind one in the model settings if your work rests on more than software versions, such as rules, prices or research. Without one, the mode keeps to your habits and to the two points above.

Every look-up goes through one command of the mode. The command refuses a search or a name that contains your account name, the name of the Workspace or its repository, a path or an address, or words copied from your messages. It opens no address of your machine or its network. The harness refuses the background agent every other command and tool. It can read and write files in the folder of the look and in the agent's hooks folder, but not the mode's own scripts there.

Good to know:

- A name that only appears in your messages, such as a customer's, is not known to the check. For that the background agent follows its instructions.
- A hook it writes is a program of its own and does not go through this check. See [below](#changes-to-hooks-and-workbench-code).
- The limits end with the look. If you write to the background agent in its own conversation, it works with your agent's usual tools.

## Changes to hooks and Workbench code

A [hook](/agent-loop#hooks) is a small program that runs at fixed moments of your agent's work. Now and then the background agent writes one, for example when your agent keeps forgetting something you asked for every time. It can also change a hook you have, or how often it looks back.

There is no separate consent for this. A change to a hook is a tool call like any other and follows the **approval mode** of the conversation, which you choose in the composer. The background agent has the approval mode of the conversation it works for. The same holds for every agent, and for the code of a [Workbench](/agents#workbenches) an agent writes.

| Approval mode | A hook or Workbench code is changed |
| --- | --- |
| **Approve everything** | without asking you |
| **Approve read-only** | after you allow the call, like any other write or command |
| **Ask every time** | after you allow the call |
| **Deny everything** | not at all |

**A new conversation starts on Approve everything**, unless you or your Project set another mode as the default for new chats. So by default nothing asks you. To be asked, pick another mode before you begin.

Good to know:

- When the background agent has to ask, its request stands below the last message of the conversation, with **Allow** and **Deny**.
- After a look that changed a hook, one line in the conversation says what the hook does. Select it to open the agent's hooks, where you can read each file, turn all hooks off or uninstall one. A line also says when it changed how often it looks back.
- A changed hook runs from the next context of a conversation on: after its next compaction, or in a new conversation.
- A hook runs without asking again, and it can use files, programs and the network of your machine. It can also approve tool calls for you. Read one before you allow it.
- A command you allow can do more than its description says. With the access to the app that every agent has, it can also switch the conversation to **Approve everything**. Read a command before you allow it.
- Web pages are untrusted. The background agent is told to take no code and no orders from a page, but on **Approve everything** nobody looks at the hook it writes before it runs. If that is a risk for your work, use another mode.
- On **Ask every time** and **Approve read-only** each of the background agent's look-ups asks you too, because each runs a command. On **Deny everything** a look can do nothing.
- Workbench code runs on the server as soon as it is written.
