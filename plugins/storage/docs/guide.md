# Storage

## When to use

The user asks what takes up disk space, why the disk is filling, or what can be deleted.

## How

Read the `storage` Skill. `penguin storage` shows the space used and `penguin storage clean` lists what could go.

## Limits

- You cannot remove anything: the removal takes a person's sign-in. Point the user to **Settings › Storage**.
- It measures this server's data only, not a connected machine's, and a member sees only the Projects they can open.

## Extend

An app that keeps files in its own cache folder (`app/cache/<id>/`) shows up here and can be cleaned with no further work.
