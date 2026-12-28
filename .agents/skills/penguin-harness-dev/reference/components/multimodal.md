# Multimodal

Lets an Agent and the Web App use models for jobs other than chat: read, make and hear images, video and speech, and write text with another model. One plugin holds the operations; it also carries search (`search.md`) and Image Studio. Which model does which job is the models component's; the microphone and the speaker in the chat are the chat component's.

## Where it lives

| Path | What |
| --- | --- |
| `plugins/multimodal-tools/src/operations.ts` | Every operation: input check, request, reading the result |
| `plugins/multimodal-tools/src/tools.ts` | The one way in for CLI and routes: finds the model, starts the run |
| `plugins/multimodal-tools/src/runs.ts`, `store.ts` | A run from start to stored files, and the sweep |
| `plugins/multimodal-tools/src/accepts.ts`, `test-requests.ts` | Which models serve a job, and how the Models page tests them |
| `plugins/multimodal-tools/src/cli.ts`, `routes.ts`, `strings.ts` | `penguin tools`, the HTTP routes, both languages |
| `plugins/multimodal-tools/src/read-aloud.ts`, `polish.ts` | Speaking a reply, tidying a dictation |
| `plugins/multimodal-tools/workbenches/images/` | Image Studio |
| `packages/core/src/llm/project-model-request.ts` | The host's request with the Project's credentials |
| `packages/web/src/api/tool-types.ts` | The Web App's copy of the wire types |
| `<project>/.multimodal-tools/sessions/<session>/` | Run records and generated files |

## Rules

- One path. A surface calls `Tools`; it never builds a request, picks a model or checks an input itself, or the CLI and the app drift apart.
- Never see a key. Requests go through `ModelRequests`, with a `purpose` that names the operation: the Cost Center lists it by that.
- Refuse before the run, not after: wrong sizes, ratios, file types and too many references cost nothing when refused here. A file is judged by its bytes, not its name.
- No model bound is an error that names the setting. Never pick another model silently. Two operations have their own rule: image understanding runs on the Project's vision model, text falls back to the default chat model.
- Never drop a reference image without saying so. Whether a model takes one is its row's vision mark.
- A Session owns its results. They go when it goes, and `status` and `cancel` answer only the Session that started the run. Without a Session nothing is stored.
- Runs in flight are held once per process, outside the module tree: a hot swap must neither drop nor repeat a paid request. After a restart a stored "running" run reads as failed.
- The provider's own error text is not shown; the reason is mapped in `errors.ts`.
- The CLI reads local files only through `--image`, `--audio` and `--ref`, writes only into `--out`, and never overwrites.
- Speech read aloud is kept per reply and voice model, so playing it again costs nothing. Keep the key free of who is listening.

## Change together

- A new operation: `operations.ts`, the binding in `index.ts`, `accepts.ts`, `test-requests.ts`, `strings.ts`, the CLI, the Skill's table, its name in both Web App dictionaries (Cost Center), docs `models` and `skills`.
- A route's answer: `tool-types.ts`, the gallery's mock, Image Studio's page.
- A limit: the check, the CLI help in both languages, the Skill if it names it.
- `src/index.ts` or Image Studio: run the plugin's `build`; a Skill: raise its `version`.

## Prove it

```sh
pnpm --filter @penguinharness/multimodal-tools test
pnpm --filter @prismshadow/penguin-server exec vitest run test/multimodal-tools.test.ts test/tool-model-bindings.test.ts
```

Voice in the chat: web e2e `multimodal-voice.spec.mjs`. Real models: the connection test on the Models page sends each job's cheapest request.

## Read more

`plugins/multimodal-tools/README.md`; `model.md` for bindings; `cost.md` for tool requests; the `penguin-plugin` Skill for the workbench.
