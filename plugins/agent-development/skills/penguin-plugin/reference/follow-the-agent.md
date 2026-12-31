# Follow the Agent live (AMSP)

Polling shows a job only once it is done. To show the answer while the Agent writes it, and to learn the moment a turn ends, follow the job's Session over AMSP: the records its Trace holds plus the streamed fragments, the same ones the chat view reads. AMSP carries the Agent's conversation and nothing else. Starting a turn, follow-ups, saving results and every other side effect stay in your handler.

**The page** imports the page SDK the server serves beside your workbench, relative to the page just like `../api/…`: `../sdk/workbench.js` from a page directly under `ui/`, one more `../` for each folder deeper. This example follows a single detail view.

```js
let reader = null;

async function openItem(item) {
  if (item.status !== "running") return;
  let sdk;
  try {
    sdk = await import("../sdk/workbench.js");
  } catch {
    return startPolling(); // an older server has no page SDK: keep polling GET
  }
  let draft = "";
  reader = sdk.followSession(item.sessionId, { tailLimit: 1 });
  reader.on("event", ({ record }) => {
    if (record.origin) return; // a subagent's record, not the main conversation
    const p = record.payload;
    if (p.type === "request_begin") draft = "";
    if (p.type === "partial_text" && p.role === "assistant" && p.text)
      showDraft((draft += p.text));
    if (p.type === "tool_call") showActivity(p.name);
    if (p.type === "task_end") refresh(); // the saved answer replaces the draft
  });
  reader.on("reset", () => showDraft((draft = "")));
  stopButton.onclick = () => sdk.abortSession(item.sessionId);
}

function closeItem() {
  reader?.close();
  reader = null;
}
```

- Each reader holds a connection. Limit live readers so the browser can still send requests. Prioritize the open conversation, keep readers for other active Sessions within that limit and poll the remaining jobs. When releasing a reader, keep the latest progress and reconnect by Session ID when the user returns. Closing a reader must leave the turn running.
- `followSession(sessionId, options?)` returns the SDK's `SessionReader` on the Session's stream, taking `tailLimit` and the reader's other options: it reads the latest Tasks of the history (events with `source: "history"`), then the live tail, and reconnects on its own. On `reset`, drop what you drew; the history follows again. Records of subagents come through with an `origin`; skip them yourself.
- `task_end` is a hint, not the result: on it, refresh from your handler, whose saved answer is what stays. Keep the polling path from *Background jobs* as the fallback for a failed import, and keep the list itself on (slower) polling.
- `abortSession(sessionId)` stops the running task, for a Stop button, and resolves `true` when there was one to stop, `false` when nothing was running.
- `chooseChatModel(current?)` opens the app's own model picker over the page and resolves `{ provider, modelId, label, mark? }`, or `null` when the user closes it; `getChatModel(current?)` resolves the same for a model you name (the Project default when you pass none), or `null`. Give `mark` to `ModelSelect` with the rest: it draws the model as the app does. Hand the choice to your handler, which opens the Session with `host.createSession({ model: { provider, modelId } })`; to change the model of a Session that exists, `POST` `/sessions/<id>/switch-model` `{ provider, modelId }` through `transport`. Both reject with an error named `WorkbenchHostUnavailable` when the page is not shown in the app (opened on its own, or in an app too old to answer): fall back to the Project default.
- `workbench.js` re-exports everything `@prismshadow/amsp` does, plus `apiBase` and `transport` for other reads of the signed-in user's door. Never write an absolute `/api/…` path into a page: a workbench on a machine is served under `/server/<machine>/api/…`, a reverse proxy may add a prefix of its own, and `apiBase` already says which.

**The handler** gets the same records from `host.subscribe(sessionId, listener)`, which returns the function that stops them. It is live only: nothing from before the call, no history, so subscribe before `host.run`. A record is a `WorkbenchRecord` (`{ timestamp, type, payload: { type?, … }, origin? }`, from `@prismshadow/penguin-server/plugin`). Treat it as a trigger and keep `await host.sessionResult(sessionId)` as the authoritative snapshot:

```ts
create({ use }) {
  const host = use.host;
  const watching = new Map<string, () => void>();
  const watch = (sessionId: string) => {
    if (watching.has(sessionId)) return;
    const stop = host.subscribe(sessionId, (record) => {
      if (record.origin || record.payload.type !== "task_end") return;
      void settleWhenIdle(sessionId).then((done) => {
        if (!done) return; // a queued follow-up started: wait for its task_end
        stop();
        watching.delete(sessionId);
      });
    });
    watching.set(sessionId, stop);
  };
  // create runs again whenever the workbench loads, and a reload ends every subscription.
  for (const job of runningJobs(host.getState())) watch(job.sessionId);
  // …and call watch(sessionId) before host.run, when a job starts and on every follow-up.
}
```

- The main `task_end` arrives a moment before the Session reads idle, and until then `sessionResult` still says `running`. So `settleWhenIdle` waits a little for `host.sessionStatus(sessionId)` to read `idle`, then reads `sessionResult` and saves `completed` or `failed` with `host.setState` under the same read/modify/write lock as your routes. If the Session stays busy, a queued follow-up has started: return `false` and keep watching.
- Keep the GET-time reconcile from *Background jobs*. Nothing is replayed: subscriptions end with a reload, a rollback, removal or a server restart (and `create` runs again only when the workbench next loads), and on their own once the Session has sat idle with nothing published for a while.
- A listener that throws is logged once and keeps receiving. A Session outside this Project throws at `subscribe`.
- If `.harness/plugin.d.ts` has no `subscribe`, the workbench was written against an older harness: delete `.harness/` and let the server write it again, then fix what the compiler reports.

Never reach the Agent from a workbench through the Agent API: not `/api/amsp/v1`, not an Agent key, not the Agent's API switch or the key door. That door needs the owner to open the Agent, refuses the Sessions a workbench creates, and a key in a page is readable by everyone who opens it. The page SDK reads the signed-in user's own door, which needs nothing.

To see what a page will see, start a turn through your handler and run `node "<this skill directory>/scripts/check.mjs" --follow <sessionId>`: it prints the Session's records as they arrive, one JSON line each, until the main conversation's `task_end` or for a minute at most.

## In a TSX page

The start `chat` does all of this (`useLive` in its page).

The page SDK is served, not a file under `ui/`, so a literal `import("../sdk/workbench.js")` fails the check. Import it through a variable, which the compiler leaves alone, and type what you call:

```tsx
const SDK_URL: string = "../sdk/workbench.js";
type PageSdk = { abortSession(sessionId: string): Promise<boolean> /* followSession, … */ };
// null: an older server without the page SDK; keep polling.
const loadSdk = () => import(SDK_URL).then((m) => m as PageSdk, () => null);
```
