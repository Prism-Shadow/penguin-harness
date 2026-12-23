# Offer Floe to agents that existed before it

- **Date:** 2026-12-23
- **Type:** feat
- **Scope:** `floe`, `web`, `server`
- **PR:** [#2410](https://github.com/Prism-Shadow/penguin-harness/pull/2410)

[中文版](2026-12-23-floe-existing-agents.zh.md)

After an upgrade, an agent that was made before Floe is offered it above its message box: one notice that says what changes and that a skill is added to this agent, with **Add** and **Not now**. Nothing is written to an agent before the click.

## Details

- **Add** is the ordinary plugin installation, on this agent only. On the new-chat page it works in the conversation about to start; in a conversation that has begun, the notice and the confirmation say that it works from the next one.
- **Not now** is remembered for the account, in every browser. Adding Floe, or removing it from the agent in the Web App, also closes the offer. The Plugins page still offers Floe.
- The notice is not shown for an agent that has Floe or was made after Floe came to its Project, where the plugin is off in the Project, or while another notice, a goal or queued messages stand above the message box. While a new user's guide is on screen (`WebAppModule.firstRunGuides`), it waits until the guide is finished or closed.
- `ChatModule.pluginOffers` is the slot behind it: a preinstalled plugin names itself, its skill and one sentence, and the chat does the rest. `GET …/agents/:agentId/plugins` answers `newerPlugins`, the preinstalled plugins the Project got after the agent was made.

See [backward compatibility](2026-12-23-backward-compatibility.md).
