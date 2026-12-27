---
title: Exploration Mode
description: A background agent looks back over the conversation, remembers your habits, and searches the web for what helps with the task. Hook changes it proposes run only once you agree.
---

With Exploration Mode on, a background agent now and then looks back over the conversation. It notes how you like things done, searches the web for what would help with the task you are on, and hands your agent a short note with its sources. You keep working meanwhile. When it finds something, one line in the conversation says what; when it finds nothing, it says nothing.

- To switch it on, see [Switch it on](#switch-it-on).
- To see or correct what it remembers, see [Your habits](#your-habits).
- To know what leaves your machine, see [What a search contains](#what-a-search-contains).
- To decide on a hook change, see [Agree to a hook change](#agree-to-a-hook-change).

## Switch it on

**Before you begin**

- The agent has the `explore` plugin. A new `default_agent` has it; on any other agent, select **Add** in the composer's **Conversation modes** menu.

1. Open **Conversation modes**, the button beside `+` in the composer, and switch on **Exploration mode**, or type `/explore`. It stays on in this conversation until you switch it off.
2. Work as usual.

A look starts after the conversation was [compacted](/agent-loop#compaction). To have one more often, open the agent's settings, then **Plugins** → **Hooks**, and set how many of your messages lie between two looks. `0` means only after a compaction.

A look costs a subagent's tokens. It ends after ten minutes or 300,000 new tokens at the latest. An agent has one look at a time, and none starts while a [self-evolution](/self-evolution-mode) run is under way.

## Your habits

Habits are kept in the agent's Memory, in `memory/user/habits.md`. Each entry names the messages it comes from. One remark is not a habit: an entry needs two of your messages, or one in which you state a rule, such as "always answer in German".

You can read, change and delete the file in the agent's settings under **Memory**. What you say later counts more than what the file says. Keys, health, politics, religion and money are left out.

## What a search contains

A search goes to the web search model your Project uses. Without one, it goes to Stack Exchange, GitHub, Hacker News, Wikipedia and Crossref.

A search describes the general question. The command that sends it refuses one that contains your account name, the name of the Workspace or its repository, a path or an address, or words copied from your messages. This check covers that command. The background agent also has the ordinary tools of an agent, and for those it follows its instructions.

## Agree to a hook change

A [hook](/agent-loop#hooks) is a small program that runs at fixed moments of your agent's work. The background agent may propose a new one, a change to one, or another interval for itself. A proposal does not run. It waits above the composer and in the agent's settings under **Plugins** → **Hooks**.

1. Select **Review**. You see when the hook runs, what its code can do, and each changed file in full.
2. Select **Accept** or **Decline**. Until you accept, the version you agreed to before keeps running.
3. To go back, select **Undo** beside the hook in the agent's settings.

Good to know:

- Accepting takes your own sign-in to the app. The API token an agent holds is refused, and what a command installs with it, `penguin plugin install` included, waits for you.
- Your decision counts for the content you saw. If the files change after that, there is a new proposal.
- An accepted change runs from the next task on, in open conversations too. What you undo or uninstall stops at once, also during a running task.
- This applies to every agent that has Exploration Mode. For another agent, switch on **Ask me before a hook changes** on the same page.

**This is not a sandbox.** These can still get round it:

- A Workbench the agent wrote. Its server code runs inside the server, from the moment the agent's Workbenches are listed and without asking you. Its page acts with your sign-in while you have it open.
- A command that runs outside the [Agent Sandbox](/settings#sandbox), under the account the server runs as. It can change the server's own files, and with them what counts as agreed.
- The agent's settings file. Setting `hooks.enabled: false` there stops all of the agent's hooks. It cannot start another one, and **Enable hooks** on the page shows it.
