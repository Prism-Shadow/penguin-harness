# Models

Keeps a Project's models and their connections, and offers the built-in catalog to fill them from. It is not the provider client: sending a request, routing an id to a protocol and deciding who may use an environment key are MMSP's. What usage costs is the cost component's.

## Where it lives

| Path | What |
| --- | --- |
| `library/model/src/model-catalog/` | The built-in catalog: rows, groups, prices. Changing it: `reference/model-catalog.md` |
| `library/model/src/models-routes.ts` | `/api/projects/:p/models` and its actions; the other route files hold tool bindings and account connection |
| `library/model/src/tool-model-bindings.ts` | The slot in which a plugin declares a job that needs a model |
| `library/model/src/web/` | The Models page (`models/`) and the one picker (`model-picker/`) |
| `library/project/src/project-config-service.ts` | The server's only reader and writer of the config file |
| `library/project/src/cli/config-model.ts`, `config-group.ts` | `penguin config model`, which writes the file itself, without a server |
| `packages/core/src/state/model-connection.ts` | How a row's connection resolves |
| `packages/core/src/llm/project-model-request.ts` | A request outside a chat turn (a plugin's tool) |
| `<root>/projects/<project>/.project_config.toml` | `[[models]]`, `[providers.<id>]`, `default_model`, `vision_model`, `[tools]` |
| `web.db` | Promotions, off-peak schedules, refresh tokens of connected accounts |

## Rules

- A model is the pair `(provider, model_id)`. Never join it into one string, never guess the group: gateways resell the same ids, and a wrong guess sends a key to another vendor.
- The file is the truth at request time. Each connection field resolves row, then group, then nothing, only through `effectiveConnection`. The catalog is copied into the file and never read to build a request.
- A group's key reaches a row only where `groupKeyReaches` says so (same scheme, host and port). A key belongs to the endpoint it was issued for.
- Keep no environment or refusal logic here. Hand MMSP the key, base URL and client type as stored; a preview asks `model-catalog/env-keys.ts`.
- Answers carry `apiKeyMasked`, never a key. Members read; only the owner writes, tests or detects.
- The file is written whole, mode 0600, through `writeRaw`, and unknown keys survive. The table a read returns is cached and shared: copy before changing it.
- Hold `withProviderCredentialLock` for a write that can touch a ModelScope key: a refresh in flight would put the old one back.
- Every route that changes models ends in `modelConfigChanged`: it drops cached runtimes, unlocks open tabs and syncs the machines. A Task in flight keeps its model. An edit from outside (CLI, by hand) is noticed at the next Task by `noticeModelConfigEdit`, without the unlock or the sync.
- The CLI bypasses the routes, so a rule about what may be stored (`unaddableModel`, `unroutableVendorModel`, `fixedClientTypeRefuses`) is applied in both. Judge only rows the request introduces, or an old row blocks every later save.
- Following a rename (`renamedFrom`) and clearing a removed model covers the default, the vision model and `[tools]` together.
- Detection has three answers: supported, unsupported, failed. Failed changes nothing. A protocol probe must not generate Tokens; the vision and audio probes are real, billed requests.
- A model price of zero is free, an absent price is unknown. Never write one for the other.
- `library/model` must not import `library/project` or the server. What its routes need is a port in `ports.ts`.
- Every place that chooses a chat model uses `model-picker/`, which leaves out models that cannot chat (`chatEligible: false`).

## Change together

- A field of a row: `types.ts`, the parser in `models-routes.ts`, `project-config-service.ts` (read and write), core's `ModelEntry`, `penguin config model add`, the model dialog, both `models` and `configuration` docs pages.
- A CLI flag: both languages in `config.messages.ts`, the header of `library/project/src/cli/config.ts`, the `cli` docs page, the `penguin-config` Skill.
- A new plugin job: only the plugin's binding (`accepts`, `testRequest`). The default-models dialog lists it by itself.
- A new API wrapper in the Web App: a mock in `packages/ui-gallery/src/app/mock/`.

## Prove it

```sh
pnpm --filter @prismshadow/penguin-core exec vitest run test/model-connection.test.ts test/project-model-request.test.ts
pnpm --filter @prismshadow/penguin-server exec vitest run test/models.test.ts test/tool-model-bindings.test.ts test/connect-default-offer.test.ts
pnpm --filter @prismshadow/penguin-library-model exec vitest run
pnpm --filter @prismshadow/penguin-library-project exec vitest run test/config-model.test.ts test/config-model-group.test.ts
pnpm --filter @prismshadow/penguin-web exec vitest run library/model test/model-grouping.test.ts
```

The Web App's suite runs the page's tests, after `pnpm --filter @prismshadow/penguin-web gen:ifaces`.

Detection: server `protocol-detect.test.ts`, `models-vision.test.ts`, `models-audio.test.ts`. Machines: `machines-models-sync.test.ts`.

## Read more

`reference/model-catalog.md`; docs pages `models` and `configuration`; `packages/core/src/llm/model-client.ts` for how a missing key reads to the user.
