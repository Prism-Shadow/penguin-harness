# Scheduled tasks

Use this when the user wants something done later, once or repeatedly. The user knows these as **Scheduled tasks**.

## Create

```bash
# In this conversation, every day at 8:00 until a date
penguin schedule add daily-brief --session-id "$PENGUIN_SESSION_ID" \
  --prompt "Summarise what changed since yesterday" \
  --start-at 2030-01-07T08:00:00+08:00 --period 1d --end-at 2030-02-07T00:00:00+08:00 --json

# Once, in a new conversation
penguin schedule add renew-cert --prompt "Remind me to renew the certificate" \
  --start-at 2030-01-07T09:00:00+08:00 --json
```

The answer is the check: read `status` and `nextFireAt` in it, and tell the user the time in their own zone. `active` is right; `invalid` comes with `invalidReason`.

- **Name**: letters, digits, `-`, `_`. It is the task's identity and cannot be changed.
- **Prompt**: complete on its own, small enough to run unattended. The model sees the task's name and the fire time before it.
- **Start**: ISO 8601. Give the zone offset; without one the server's local time counts. **For "every day at 8", pass the next 8:00.** A repeating task whose start is `now` or already past fires at once. A one-time task needs a future start.
- **Period**: one number with `m`, `h` or `d`, at least `5m`; a week is `7d`. No cron: for "every weekday" add five `7d` tasks. The interval is fixed, so a clock change shifts the local hour.
- **Where it runs**: use `--session-id "$PENGUIN_SESSION_ID"` when the user asks in this chat and names no other place; the prompt then arrives here with everything already said. Leave it out for a clean new conversation at each run; add `--workspace <path>`, or `--provider` with `--model-id`, to fix its folder or model.
- **Another Agent**: `--agent-id <id>`. A bound conversation must belong to that Agent.

## Look, change, remove

```bash
penguin schedule ls --json                            # [{agentId, schedules, invalidFiles}], all Agents
penguin schedule update daily-brief --period 12h      # other fields stay
penguin schedule update daily-brief --disable         # pause; --enable resumes
penguin schedule rm daily-brief                       # no confirmation prompt
```

`update` cannot clear a period or an end time: remove the task and add it again. Remove or change only tasks you made or the user named.

## What to expect

- **It costs money at every run**, and a bound conversation grows with each one. Set `--end-at` when the request has a natural end. When it has none, say that it runs until removed.
- A task never waits for approvals in a new conversation: it runs with all of them allowed. Do not schedule there what the user would want to confirm.
- Tasks run only while PenguinHarness runs. A missed run is skipped, not made up.
- If the bound conversation is busy, one run waits until it is free; more do not pile up.
- `--session-id` is not checked when you add a task for later. A wrong id shows as `invalid` only when it fires.
- A finished one-time task leaves `ls`. Conversations that tasks opened are archived: list them with `penguin session ls --all`.
- `no_default_model` means the Project has no default model: pass `--provider` and `--model-id` from `penguin config model list`, or ask the user to choose one.

The user sees and edits the tasks of a conversation in its **Right sidebar** under **Scheduled tasks**, and all tasks of an Agent on the **Schedules** tab of its settings.
