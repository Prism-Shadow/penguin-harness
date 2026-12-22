# Agent Development

## When to use

The user wants to change or build on PenguinHarness itself: set up an Agent, write an app or a plugin, connect a program, change models or keys, or drive Agents and Sessions from a shell.

## How

| The user wants | Read the Skill |
| --- | --- |
| A new Agent, or new instructions, Skills or hooks for one | `agent-initialization` |
| An app, page or tool inside PenguinHarness, or a plugin to share | `penguin-plugin` |
| A program outside PenguinHarness with an Agent in it | `penguin-sdk` |
| One API for calling any model from code | `unified-llm-api` |
| Models, API keys, vault secrets, the interface language | `penguin-config` |
| Agents, Sessions, costs and schedules from the shell | `penguin-orchestration` |

## Limits

- An app that lives inside PenguinHarness needs no SDK and no Agent API key: `penguin-plugin` alone covers it.
- Changes to an Agent's instructions, Skills and hooks reach the next model context, not the one that is open.

## Extend

What a server module can reach is listed under [Contribution Slots](../../contributions.md) and [Interfaces](../../interfaces/index.md); what a package may hold is in [Plugins](../../../guides/plugins.md).
