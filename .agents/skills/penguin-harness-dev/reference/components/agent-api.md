# Agent API

Lets a program outside PenguinHarness run an Agent over HTTP and read the answer as a stream. Its form is AMSP, the records the Trace holds. The App's own routes are not part of it.

## Where it lives

| Path | Holds |
| --- | --- |
| `library/agent-api/` | Settings and keys of each Agent, tables `agent_api` and `agent_api_keys` |
| `packages/server/src/amsp/gate.ts` | Who a request is for and whether it may be made |
| `packages/server/src/amsp/routes.ts`, `run-stream.ts`, `session-stream.ts` | The public routes under `/api/amsp/v1` |
| `packages/server/src/amsp/admission.ts`, `approvals.ts`, `keys.ts`, `cors.ts` | Limits, waiting calls, keys, browsers |
| `packages/server/src/amsp/try-route.ts` | Try it: the same run on the owner's sign-in |
| `library/agent/src/routes/agent-api.ts`, `cli/agent.ts` | Settings and keys over the App's API; `penguin agent api` |
| `library/agent/src/web/agents/api-*` | The API tab |
| `packages/amsp/` | `@prismshadow/amsp`: the records and the client programs install |

## Rules

Who gets in
- Settings and keys live in the server's database, never in Agent State: the Agent can write its own State.
- Whatever opens an Agent, loosens its approval or makes a key takes a person's sign-in (`requireHuman`). Every command of an Agent holds the local token, which may only read.
- Off for each Agent until its owner turns it on. The administrator's switch is checked first and answers 403 to everything.
- A closed Agent, a missing one, and one a key does not belong to give the same 404. Decide all of it before reading the body.
- Store the sha256 of a key and show the key once. A deleted key fails from the next request on.
- A key reaches one Agent and the Sessions its API made, nothing else.
- Send `Access-Control-Allow-Origin` only to a request that carries a key, so no foreign page can use keyless access.

Runs
- One run per Session. A busy one is 409 and a full Agent 429 with `Retry-After`; nothing is queued. The public routes and Try it share the count.
- Reserve the slot before the first `await`, or two requests take the last one.
- A Session keeps the approval mode, model and folder it was created with. A change on the tab counts for new ones.
- A caller that disconnects from a run aborts it. `tasks` starts one without holding a connection.
- The stream carries the records of the Trace, unchanged, and control frames as named events. An outcome is read from the records; `[DONE]` says only that it is over.
- No reference to a local file leaves: a picture goes out as its data.
- Sessions made here are archived from the start.

Compatibility
- Programs we do not know depend on it. Add fields and events; do not rename or drop them. A client skips what it does not know.
- Do not rename public methods of `@prismshadow/amsp` without the owner's word.

## Change together

- A route or its wire form: `packages/amsp` and its README, `agent-api.*.md`, `amsp.*.md`, PRFC-0018, the examples on the tab, `penguin-sdk/reference/agent-api.md`.
- A setting: `library/agent-api`, the route, the tab, the CLI flag with `cli.*.md`, both dictionaries.
- A record: `amsp-records.*.md`, the Trace reader and the Web App read the same type.

## Prove it

- Server: `agent-api-settings.test.ts`, `amsp-routes.test.ts`, `amsp-session-stream.test.ts`, `amsp-run-quiescence.test.ts`.
- Client: `packages/amsp/test/`; CLI: `packages/cli/test/agent-api.test.ts`; tab: `library/agent/src/web/test/agent-api-*.test.ts`.

## Read more

- `rfcs/PRFC-0018-amsp.md`, `packages/docs/content/agent-api.en.md`, `amsp.en.md`
