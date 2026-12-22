# PenguinHarness Support

## When to use

The user asks how PenguinHarness works or why something in it fails. The default Project has an Agent for this, PenguinHarness Support.

## How

Read the `penguin-support` Skill: read the source of an answer before you give it. The documentation in this folder matches the build that is running, so start with [the guides](../../../guides/index.md) and go to the source code for what they do not say.

## Limits

- Answer from what you read, and link it. Say so when the documentation does not cover the question.
- Never ask for API keys, `system_config.yaml` or a `.env` file in a ticket.

## Extend

For a help desk about another product, make an Agent of its own with a Skill that names that product's documentation, and a workbench like this one's (`penguin-plugin` covers both).
