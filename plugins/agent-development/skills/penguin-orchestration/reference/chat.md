# Chat: give work to an Agent, steer it, read the answer

For a subtask whose answer only you need, use your own tool `run_subagent`: same folder, no extra chat, no polling. Use `penguin run` when the work needs a chat of its own: another folder, a long job, or something the user will open and continue.

## Start

```bash
penguin run --agent-id <agent> -m "<the whole request>" --title "<short name>" --json
# waits, then {"sessionId","status","text"}; exit 0 only when status is "completed",
# 3 when a tool call waits for an approval
penguin run --agent-id <agent> -m "<request>" --title "<name>" --background
# prints the session id and returns; the run goes on
penguin run --agent-id <agent> -m "<request>" --timeout 10m --json
# after 10m only the waiting ends: status "running", exit 0
```

Without `--agent-id` it is your own Agent. The other chat sees only the message: put paths, limits and the form of the answer in it. For a long text use `-m "$(cat request.md)"`; for much material, write it into a file in your folder and name the file in the message, since the new chat works in the same folder.

Folder, model, approval mode and thinking level are your own unless you set them: `--workspace <existing path>`, `--model-id <id> --provider <group>` (always both), `--approve allow-all|read-only|always-ask|deny-all`, `--thinking <level>`.

## Continue, steer, read

```bash
penguin session input <id> -m "<message>" --json   # running: reaches it at its next step; idle: a new turn
penguin session input <id>                         # the last answer; waits while it runs
penguin session input <id> --timeout 0             # the last answer so far, without waiting
penguin session log <id> --tail 20                 # what it did, step by step
```

`<id>` is the session id or its last 8 characters; always pass it, since without it the command takes the newest chat. A run that failed or was stopped also reads as `idle`: with `--json`, `lastRun` says `completed`, `failed` or `aborted`, and after the last two the text is not a finished answer. `status: "unknown"` means the message may have arrived: read the chat before you send it again.

To hear when a run ends without asking for it, start `penguin run` without `--background` through your own command tool in the background (`run_in_background`): its end arrives as a message.

Several at once, one command and all answers in it:

```bash
for a in <agent> <agent>; do echo "$a: $(penguin run --agent-id $a -m "<request>" --json)" & done; wait
```

For long ones start each with `--background`, keep the ids, then read each with `penguin session input <id>`.

## Goal mode

`penguin run -m "<objective>" --goal 500k --json` keeps the Agent working until the objective is complete, blocked, or about 500,000 tokens are used. Statuses: `complete`, `blocked`, `budget_limited`, `aborted`; only `complete` exits 0. The Agent needs the `goal` plugin.

## Limits

- Every run costs money, and a goal costs many runs. Start several, or a goal, only when the user asked for that much work.
- Under `always-ask` the new chat stops until the user approves, in the app inside that chat or with `penguin chat --resume <id>`. A command that waits for it ends with exit 3 and `error.code: "approval_waiting"`: the run has not failed, so tell the user and do not start it again. Do not raise `--approve` to get past it.
- Never send `-m` to a chat the user works in without being asked: it changes their conversation.
- Chats started with `penguin run` are archived from the start: the user finds them under Settings > Archived chats (设置 > 已归档对话), not in the sidebar.
- No command stops a run. The user presses Stop (停止) in that chat; for a run you started yourself, with the full id:

```bash
curl -s -X POST "$PENGUIN_API_URL/api/sessions/<session id>/abort" -H "Authorization: Bearer $PENGUIN_API_TOKEN"
```
