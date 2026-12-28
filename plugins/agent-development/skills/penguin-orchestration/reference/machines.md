# Machines

Other computers that this PenguinHarness manages over SSH, on the app's **Machines** page. There is no `penguin` command for them; use the HTTP API. If you run on a managed machine yourself, `$PENGUIN_API_URL` is that machine's own server, which does not know the others.

If the job is only a command on another computer, `ssh <host> '<command>'` from your shell is the shorter way.

## See what there is

```bash
api() { curl -s --noproxy '*' -H "authorization: Bearer $PENGUIN_API_TOKEN" -H "content-type: application/json" "$@"; }
M="$PENGUIN_API_URL/api/projects/$PENGUIN_PROJECT_ID/machines"
api "$M"
```

Read per entry of `machines`: `alias`, `local` (true for this computer), `connection` (null when not connected), `status.state` (`running`, `stopped`, `unreachable`, as last seen) and `reconnect.lastError`. Paths under `$M` take `id`; paths under `/server/` take `machineId`.

`api -X POST "$M/<id>/diagnose"` checks why a machine cannot be installed on or connected, and changes nothing there. Start with it when the user says a machine does not work.

## Work on a machine

Conversations live on one computer and never move. To start one over there, on a connected machine:

```bash
R="$PENGUIN_API_URL/server/<machineId>/api/projects/$PENGUIN_PROJECT_ID"
api "$R/agents"                                              # that machine's own Agents
api -X POST "$R/agents/<agent_id>/sessions" -d '{"workspace":"/path/over/there"}'   # -> session.sessionId
penguin session input <full session id> -m "..."             # as for any conversation
penguin session log <full session id>
```

Use the full session id: short ones, `session ls` and `cost` cover this computer only. Leave `workspace` out for a temporary folder. The model runs with the keys stored on that machine, and costs the same.

Errors: 503 `not_connected`: the machine is known but not connected. 503 `machine_no_answer`: ask again later. 404 `unknown_machine`: wrong `id`.

## Only with the user's yes

`connect`, `restart`, `stop`, `install`, `use`, `uninstall` and `stop-using` act on a computer others may be working on: they cut off running work, copy this Project's model keys there, or remove the program, and with `removeData` everything it stored. Say which machine and what will happen, and wait for the answer. Better, send the user to the page.

## What only the user should do

Adding a machine needs an address and a sign-in. Never ask for a password or a key in the chat. Tell them: **App Center** › **Machines** › **Add machine**, then **Fill in by hand** or a host from the SSH config, then **Add**. Only an admin sees that page.
