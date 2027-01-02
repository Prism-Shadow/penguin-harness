---
title: Exploration Mode
description: Background agents look on your machine and on the web for what your task needs, and remember your habits.
---

With Exploration Mode on, two background agents help while you work. One looks on your machine: in your other projects and in what you said to Claude Code and Codex. The other looks back over the conversation with the web at hand: it notes how you like things done and checks whether what your task relies on has changed since the model was trained. Each hands your agent a short note with its sources. When one finds something, a line in the conversation says what; when it finds nothing, it says nothing.

The mode helps in two cases: when you settled something before, in another project or with another agent, and when an answer depends on a rule, a version or a date that changed recently. Know before you switch it on:

- **What it reads goes to the model you use**, parts of your other projects and of your Claude Code and Codex conversations included.
- It works in the background, so what it finds can come after the first answer.
- It costs more. In our tests with DeepSeek flash a look on the web took a conversation from about 0.004 to 0.01 USD, and each look on the machine added about 0.007.

Read on:

- To switch it on, see [Switch it on](#switch-it-on).
- To see or correct what it remembers, see [Your habits](#your-habits).
- To know what it reads on your machine, see [On your machine](#on-your-machine).
- To know where it looks on the web and what it sends there, see [What it looks up](#what-it-looks-up).
- To know when a hook changes without asking you, see [Changes to hooks and Workbench code](#changes-to-hooks-and-workbench-code).

## Switch it on

**Before you begin**

- The agent has the `explore` plugin. A new `default_agent` has it; on any other agent, select **Add** in the composer's **Conversation modes** menu.

1. Open **Conversation modes**, the button beside `+` in the composer, and switch on **Exploration mode**, or type `/explore`. It stays on in this conversation until you switch it off.
2. Work as usual.

Both look after the conversation was [compacted](/agent-loop#compaction). The one on your machine also looks once after your first message. To have them look more often, say so in the conversation, for example "look back after every 10 messages": the next look sets it. You can also set it yourself in the file `explore.json` in the agent's state folder, `agent_state/`: `{ "every_rounds": 10 }`. `0` means only after a compaction.

A look costs a subagent's tokens. It ends after ten minutes or 300,000 new tokens at the latest. A conversation has one look of each kind at a time.

## Your habits

A habit is one short sentence in the language you write in: what to do, for which requests, and for which not. Your agent has it in front of it at the start of every new conversation. One remark is not a habit: it takes two of your messages, or one in which you state a rule, such as "always answer in German".

When one is noted, a line in the conversation says so: "Remembered in the background: …". Select it to open the agent's **Memory**.

To change or delete a habit, open the agent's settings and select **Memory**. Each habit is a memory of its own, and the change holds from the next new conversation on. What you say in a conversation counts more than a habit. Keys, health, politics, religion and money are left out.

An agent follows habits often, not always. If one matters, say it again in your request.

## On your machine

The agent that looks on your machine finds first and then reads little: it searches names, dates and words, and opens what fits the task. Its note names the file and the day of each finding, because old things are often out of date. What you say now, and what the Workspace has, counts more.

It reads:

- **Your other projects** below your home folder: source code and text files.
- **Claude Code**: your conversations and the notes it keeps, in `~/.claude/projects`, and your `CLAUDE.md` and rules.
- **Codex**: your conversations, in `~/.codex/sessions`, and your `AGENTS.md`.

It does not open hidden files such as `.env` and `.ssh`, credential files, browser profiles, mail or databases, nothing outside your home folder, and nothing that belongs to another account of the system. From what it does open, a line that looks like a password, a key or a token is taken out before the model sees it. It changes nothing, and it cannot reach the web.

Good to know:

- **No filter knows every secret.** A password written in plain words, with nothing beside it that says what it is, is not recognized. If your old conversations hold such things, leave the mode off.
- It looks only where the machine is yours: the server has one account, and you are signed in to it. On a server with several accounts it never looks, because the server cannot tell whose files they are. The same holds for messages from a chat app or through the API.
- On macOS it leaves Desktop, Documents and Downloads out, unless your Workspace is in one of them.
- It follows the approval mode of the conversation and stays in the agent's [sandbox](/settings#sandbox). On **Deny everything** it reads nothing.
- What it finds stays out of the mode's own web searches: the agent with the web sees your messages and the public packages your project uses, and never your agent's answers. Your agent itself is told not to search for it, but nothing stops it.

## What it looks up

- **Versions.** The background agent looks up what your task depends on: the libraries and products you name, and those your project is built with. It asks npm, PyPI, crates.io, endoflife.date and GitHub and reads their release notes. This needs no key.
- **Pages.** It opens documentation and announcements, each from its own site.
- **Web search.** It searches the web only when your Project has a web search model. Bind one in the model settings if your work rests on more than software versions, such as rules, prices or research. Without one, the mode keeps to your habits and to the two points above.

Every look-up goes through one command of the mode. The command refuses a search or a name that contains your account name, the name of the Workspace or its repository, a path or an address, or words copied from your messages. It opens no address of your machine or its network. The harness refuses the background agent every other command and tool. It can read and write files in the folder of the look and in the agent's hooks folder, but not the mode's own scripts there.

Good to know:

- A name that only appears in your messages, such as a customer's, is not known to the check. For that the background agent follows its instructions.
- It is told the packages in your project's manifest, without scoped ones such as `@acme/ui`, and none when the project has a registry of its own. A private package that nothing marks as private can be looked up by its name.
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
- On **Ask every time** and **Approve read-only** each step of a look asks you too, on your machine and on the web, because each runs a command. On **Deny everything** a look can do nothing.
- Workbench code runs on the server as soon as it is written.
