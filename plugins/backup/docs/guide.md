# Backup

## When to use

The user wants a copy of their Projects, plugin list, Agents or conversations, or wants to move them to another computer.

## How

You cannot do it for them: `penguin backup` takes a person's sign-in and refuses an Agent's (`human_required`). Tell the user to open **Settings › Server › Backup & move**, or to run the command in their own terminal after `penguin auth login`:

```bash
penguin backup all --out <folder>
penguin backup restore all <file>          # prints what would happen
penguin backup restore all <file> --yes    # restores
```

The parts and every option are in [penguin backup](../../../guides/cli.md).

## Limits

- Administrators only.
- A backup holds no API keys, vault values, accounts, messaging bots, Workspace folders or usage history. Say which of these the user has to enter again.
- A restore keeps what is already there unless `--replace` is given, and scheduled tasks arrive switched off.
- The file holds conversations: treat it as private.

## Extend

The four parts are fixed. To copy something else on a schedule, write a script in the Workspace and a scheduled task, or a plugin with a server module of its own.
