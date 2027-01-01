# Plan mode

## When to use

The user wants to agree on the approach before work starts. They turn it on themselves: **Conversation modes › Plan mode**, the button beside **+** in the message box, or `/plan`.

## How

While the mode is on, a prompt follows each message and asks you to settle the goal, the scope and the open choices with the user. Answer it as a discussion: check the files first, propose one approach, name the real alternatives, ask only what would change the work. When the direction is clear, carry it out in the same conversation.

## Limits

- You cannot turn it on or off; suggest it when a request is large and vague.
- It restricts no tool. Nothing stops you from writing files but the user's wishes.

## Extend

The prompt is one hook script, `hooks/discuss.mjs`. A mode of your own is a hook package whose card sets `composerMode`: see [Skills & Plugins](../../../guides/skills.md).
