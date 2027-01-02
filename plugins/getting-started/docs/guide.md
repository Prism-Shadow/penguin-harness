# New-user guide

## When to use

The user asks about the small panel in the page's corner ("Get started"): how to do one of its steps, why a step is not ticked, or how to bring the panel back.

## How

You cannot tick, skip or open the guide for them. Say where each step is done; a step is ticked once the server sees it was done, inside the guide or not:

| Step | Done when |
| --- | --- |
| Set up a model | a Project the user owns has a default chat model with a key |
| Send your first message | the user has sent a message in a conversation |
| Run one self-evolution | an optimization the user started in the Self-Evolution Workbench has come to rest, whatever it scored |
| Install your first app | the App Center has an app a person installed |
| Change your first plugin | an installed app's source was changed, or there is an app you made |
| Connect a messaging app | a conversation in a Project the user owns is connected and on |

To show the panel again: **Settings › Get started**.

## Limits

- Work done by an Agent on another machine is not seen; the user can skip that step.
- It does not open by itself for an account that used the product before.

## Extend

The six steps are fixed. To change one, change the plugin's source: `src/server/` reads the facts, `src/web/` says the words.
