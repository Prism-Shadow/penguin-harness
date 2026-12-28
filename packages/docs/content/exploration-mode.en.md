---
title: Exploration Mode
description: A background agent looks back over the conversation, remembers your habits, and checks on the web what the task relies on. A hook change it proposes waits for your click.
---

With Exploration Mode on, a background agent now and then looks back over the conversation. It notes how you like things done, checks whether what your task relies on has changed since the model was trained, and hands your agent a short note with its sources. You keep working meanwhile. When it finds something, one line in the conversation says what; when it finds nothing, it says nothing.

- To switch it on, see [Switch it on](#switch-it-on).
- To see or correct what it remembers, see [Your habits](#your-habits).
- To know where it looks and what leaves your machine, see [What it looks up](#what-it-looks-up).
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

## What it looks up

- **Versions.** The background agent looks up the libraries and products your task names in npm, PyPI, crates.io, endoflife.date and GitHub, and reads their release notes. This needs no key.
- **Pages.** It opens documentation and announcements, each from its own site.
- **Web search.** It searches the web only when your Project has a web search model. Bind one in the model settings if your work rests on more than software versions, such as rules, prices or research. Without one, the mode keeps to your habits and to the two points above.

Every look-up goes through one command of the mode. The command refuses a search or a name that contains your account name, the name of the Workspace or its repository, a path or an address, or words copied from your messages. It opens no address of your machine or its network. The harness refuses the background agent every other command and tool, and every file outside the folder of the look.

Good to know:

- A name that only appears in your messages, such as a customer's, is not known to the check. For that the background agent follows its instructions.
- The limits end with the look. If you write to the background agent in its own conversation, it works with your agent's usual tools.

## Agree to a hook change

**What your consent covers:** changes to the files in the agent's hooks folder and to the settings of its hooks, whoever makes them. **What it does not cover:** code that runs inside the server or with your sign-in. An agent has ways to run such code without a click of yours, and they are listed [below](#what-gets-round-it).

A [hook](/agent-loop#hooks) is a small program that runs at fixed moments of your agent's work. The background agent may propose a new one, a change to one, or another interval for itself. A proposal does not run. It waits above the composer and in the agent's settings under **Plugins** → **Hooks**.

1. Select **Review**. You see when the hook runs, what its code can do, and each changed file in full.
2. Select **Accept** or **Decline**. Until you accept, the version you agreed to before keeps running.
3. To go back, select **Undo** beside the hook in the agent's settings.

Good to know:

- Accepting takes your own sign-in to the app. The API token an agent holds is refused, and what a command installs with it, `penguin plugin install` included, waits for you.
- Your decision counts for the content you saw. If the files change after that, there is a new proposal.
- An accepted change runs from the next task on, in open conversations too. What you undo or uninstall stops at once, also during a running task.
- **Enable hooks** is under the same consent. If the agent turns its hooks off or on in its settings, the setting is put back and the change waits for you.
- A hook you write or change by hand, with an editor for example, waits for your click as well. The app cannot tell who wrote the file.
- This applies to agents that have Exploration Mode, also while the mode is off. On any other agent, a change to a hook runs without asking you. To be asked there too, switch on **Ask me before a hook changes** on the same page.

### What gets round it

The consent is no sandbox. These can change what your agent's hooks do, or record a consent you did not give, and nothing asks you first:

- A Workbench the agent wrote. Its server code runs inside the server from the moment the agent's Workbenches are listed, without a click. Its page acts with your sign-in while you have it open.
- A platform update pushed with the API token agents hold. Its code runs inside the server.
- A server plugin installed with that token. Its code runs inside the server too.
- A rollback of the app with that token, to a version from before this consent existed. That version runs whatever is in the hooks folder.
- A command that runs outside the [Agent Sandbox](/settings#sandbox), under the account the server runs as. It can change the server's own files, and with them what counts as agreed.
