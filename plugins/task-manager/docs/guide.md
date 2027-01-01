# Task Manager

## When to use

The user asks what is running now, what an app has cost, or which process takes the memory.

## How

Read the `task-manager` Skill. It reads one tree from the server: page, Session, process.

## Limits

- It holds only what the apps started. A person's chats, schedules and the command line are not in it; for all spending use `penguin cost`.
- CPU and memory are empty until an administrator turns on their collection in **Settings › Plugins › Task Manager**. Do not read an empty value as an idle process.
- It reads; it stops nothing.

## Extend

The same tree is `GET /api/me/tasks`, for an app that wants to show it. [HTTP and CLI](../../apis/index.md) lists the routes.
