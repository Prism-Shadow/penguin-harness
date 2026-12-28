---
title: Configuration Reference
description: Every PenguinHarness setting with its default and constraints, from environment variables to the Project, agent, memory, Vault and schedule files.
---

PenguinHarness configuration has three layers: environment variables shape the deployment, the Project config manages models and credentials, and the agent config defines one agent's behavior. Each agent also keeps state files for its [Memory](#memory), [Vault](#vault) and [Schedules](#schedules).

## Environment variables

The CLI and the server load a `.env` file from the working directory on startup.

| Variable | Description | Default |
| --- | --- | --- |
| `PENGUIN_HOME` | Data root directory | `~/.penguin/data` |
| `PENGUIN_MACHINE_HOME` | Where workbenches keep what every PenguinHarness of this OS user on this computer shares (the machine level) | `~/.penguin/machine` |
| `PORT` | Web service listen port | `7364` |
| `HOST` | Web service listen address | `127.0.0.1` |
| `PENGUIN_WEB_DB` | Server SQLite database path | `<root>/web.db` |
| `PENGUIN_WEB_DIST` | Front-end static assets directory | The server package's bundled `web-dist` (in a source checkout, `packages/web/dist`) |
| `PENGUIN_PREVIEW_ORIGIN` | Origin that serves Workspace HTML previews, e.g. `https://preview.example.com` | Unset: the loopback counterpart is derived per request |
| `PENGUIN_GO_ORIGIN` | Trusted origin for Penguin Go key authorization and account balance queries | `https://go.penguin.ooo` |
| `MODELSCOPE_BRIDGE_URL` | Address of the authorization bridge the server-side ModelScope key authorization calls | `https://go.penguin.ooo/modelscope` |
| `PENGUIN_TRUST_PROXY` | `1` trusts the `x-forwarded-proto` and `x-forwarded-host` headers | Unset: both are ignored. The desktop app's server sets it |
| `PENGUIN_SEED_ADMIN_PASSWORD` | Fixed initial password for the seeded built-in admin (automated tests / e2e) | Unset: a random password is generated |
| `PENGUIN_LANG` | CLI language (`en` / `zh`), set with `penguin config lang` | `en` |
| `PENGUIN_UPDATE_CHECK` | `off` disables the Web App's new-release check | Enabled |
| `PENGUIN_NO_LOGIN_SHELL_ENV` | Any non-empty value stops the desktop app from importing the login shell's environment on macOS/Linux GUI launches | Unset: the import runs |
| `PENGUIN_SHELL` | The shell that runs agent commands (an executable name or path) | Unset: picked automatically, see [Tools & Approval](/tools#command-sessions) |
| `PENGUIN_CLI_ENTRY` | The CLI entry script this installation offers the agents it runs (see [PATH launcher](#path-launcher)) | Set by `penguin server` / `penguin web` and by the desktop app |

Notes:

- `PENGUIN_TRUST_PROXY`: set it behind a reverse proxy that terminates TLS. The proxy must keep the external `Host` header unchanged and overwrite `x-forwarded-proto` with `https`, and should overwrite `x-forwarded-host` with the external host or strip it. The server counts each header only as a single value: a list, which a proxy that appends instead of overwriting produces, is not trusted, and neither is a malformed value. From them it takes the address the browser is on, its [public origin](/security#network-surface): session cookies are marked `Secure`, the hot-update network gate sees HTTPS, and a model provider's authorization redirects back to it. A write's `Origin` is checked against the forwarded scheme with the unchanged `Host`. Without the setting, or when the proxy rewrites `Host` or appends to `x-forwarded-proto`, every write the Web App makes, signing in included, is refused with `403` `cross_origin_write`. Serve the external host with HSTS too. The desktop app's embedded server sets it itself, because it listens on loopback only and is reached from outside only through the Penguin Remote relay, whose client should keep the public host as `Host` and overwrite `x-forwarded-proto` with `https` and `x-forwarded-host` with the public host, each as a single value.
- `PENGUIN_SEED_ADMIN_PASSWORD`: without it, the seed generates a random password that is hashed and discarded unseen, and you claim the account through the first-login link.
- `PENGUIN_GO_ORIGIN`: server configuration, not an endpoint the browser can name. It must be a bare HTTPS origin; plain HTTP is accepted only for `localhost`, `127.0.0.1` and `[::1]`, for integration environments. A path, credentials, a query string or a fragment is rejected at startup. See [Connect an account](/models#connect-an-account).
- `MODELSCOPE_BRIDGE_URL`: server configuration like `PENGUIN_GO_ORIGIN`, not an endpoint the browser can name. It must be an HTTPS address with no credentials, query string or fragment. Unlike `PENGUIN_GO_ORIGIN`, a path prefix **is** allowed, because the production bridge lives under `https://go.penguin.ooo/modelscope`. See [Connect an account](/models#connect-an-account).
- `PENGUIN_UPDATE_CHECK`: `off` turns off the automatic release check, nothing else. Model requests, an enabled remote-control connection, provider key authorization and the proxy test still reach the network.
- `PENGUIN_NO_LOGIN_SHELL_ENV`: without it, the import fills only variables the launch left unset. See [Desktop quickstart](/quickstart-desktop).
- `PENGUIN_CLI_ENTRY`: without it, a server started from a source checkout offers that checkout's own CLI (see [PATH launcher](#path-launcher)). The dev entry points `pnpm dev`, `pnpm desktop` and `pnpm penguin` clear a value they inherit, such as one a terminal of the installed app hands on, and always use the checkout's CLI; a packaged or installed launch still honours it.

### Environment of agent-run commands

Commands an agent runs with `exec_command` inherit the host environment, with these changes:

- **Removed:** `PORT`, `HOST`, `FORCE_COLOR`, `CLICOLOR_FORCE` and every `PENGUIN_*` variable. They configure PenguinHarness itself, not the command. Without this, a dev server started by `exec_command` would read `PORT` and try to bind the port meant for PenguinHarness instead of choosing its own.
- **Proxy:** in Sessions the server runs, the **Agent environment uses the proxy** switch in [Settings](/settings#proxy-options) decides the proxy variables. Off removes `HTTP_PROXY`, `HTTPS_PROXY` and `ALL_PROXY`; on injects the configured proxy address, or passes the host's variables through when no address is set.
- **Vault:** the agent's [Vault](#vault) is applied on top, so setting `PORT` or a `PENGUIN_*` variable there does reach commands.
- **Control variables:** a server-driven Session then injects `PENGUIN_API_URL`, `PENGUIN_API_TOKEN`, `PENGUIN_PROJECT_ID`, `PENGUIN_AGENT_ID` and `PENGUIN_SESSION_ID` (plus `PENGUIN_ORG_ID` in company mode), so the agent's own `penguin` calls reach the server that runs it. These override Vault entries of the same name. See [CLI Reference](/cli).
- **Forced:** `GIT_EDITOR`, `GIT_TERMINAL_PROMPT`, `TERM`, `PAGER` and `GIT_PAGER` always get fixed values, so a command cannot hang waiting on an editor, a credential prompt or a pager. Nothing overrides them, the Vault included. Commands inherit `NO_COLOR` when set.

### PATH launcher

This installation's own `penguin` is first on the PATH of every command an agent runs. At startup the server writes a launcher script at `<root>/bin/penguin`, which runs the CLI entry from `PENGUIN_CLI_ENTRY` on the server's own Node, and puts that directory at the front of PATH for each command. So `penguin` inside a command is the harness the agent is running in, whatever version is installed globally on the machine. It also talks to that harness: unless `PENGUIN_HOME` is already set, the launcher sets it to this server's data root for the CLI it starts, and for nothing else, along with `PENGUIN_WEB_DB` when the server keeps its database somewhere other than `<root>/web.db`.

A terminal opened from the Terminal panel puts the same directory first on PATH once your own shell startup files have run, so `penguin` typed there is this installation's too. In bash, zsh and fish it stays first before every prompt, after any prompt hook of your own, including one a plugin adds after startup. To run another `penguin` there, use its full path, or define an alias or function named `penguin` in your startup files: the shell looks those up before PATH. The terminal's environment carries none of the server's own `PENGUIN_*`, `PORT` and `HOST` variables, so neither `penguin` nor a server you start from it picks up this server's settings; your own startup files still set any you export. Your own settings among them stay: `PENGUIN_LANG`, `PENGUIN_UPDATE_CHECK`, `PENGUIN_NO_LOGIN_SHELL_ENV`, `PENGUIN_SHELL`, `PENGUIN_INSTALL_DIR`, the download and update source variables (`PENGUIN_DOWNLOAD_*`, `PENGUIN_UPDATE_SOURCE`, `PENGUIN_UPDATE_SPEED_PROBE`) and `PENGUIN_GO_API_KEY` / `PENGUIN_GO_BASE_URL`. Without a launcher, the terminal keeps the server's `PENGUIN_HOME` and `PENGUIN_WEB_DB`, since nothing else would point `penguin` at this server.

On a server started from a checkout, each terminal opens with one line naming the CLI `penguin` runs and its data root. Your shell prints that line at its first prompt, after your startup files have run (anything they print comes above it), so it reflects what they set: when they export `PENGUIN_API_URL`, or a `PENGUIN_HOME` naming another data root, the line says instead that `penguin` there talks to that server, not this instance. In cmd, and in shells other than bash, zsh, fish, sh and PowerShell, the server writes the plain line before the shell starts.

The directory is prepended inside the shell as well as in the environment, because commands run through a login shell whose profile often rewrites PATH afterwards. This also puts it ahead of a `PATH` set in the [Vault](#vault), which otherwise replaces the inherited value outright.

The launcher is rewritten at every start, so the next start picks up a moved installation. When there is no entry to point at, no launcher is written and `penguin` resolves as it would without one. A server started from a checkout whose own CLI cannot run writes a launcher that says why and fails instead, so another installation's `penguin` never answers in its place.

### Workspace preview origin

`PENGUIN_PREVIEW_ORIGIN` must differ from the app's origin by **hostname**, not just by port: cookies ignore ports, so a second port would still share the session cookie.

- **Local use:** leave it unset. The app is canonicalized onto `localhost` and previews are served from `127.0.0.1`, which needs no configuration and no DNS.
- **LAN address or real domain:** set it. Otherwise previews fall back to a same-origin sandbox where `localStorage`, cookies and third-party embeds do not work. On a real domain, keep the session cookie host-only (no `Domain=`), or a sibling subdomain shares it.

An unparseable value stops the server at startup instead of falling back silently.

### Provider credential variables

A model's base URL, protocol and API key each resolve from the Project config alone: the model's own value, else its group's `[providers.<id>]` value (see [Group connections](#group-connections)). PenguinHarness passes those values to the [MMSP](https://www.npmjs.com/package/@prismshadow/mmsp) client the model routes to, and the client decides what a missing key means. With no key, it reads its own `*_API_KEY` only when no base URL is set, or when the base URL is the client's own default endpoint (`https://api.deepseek.com` for DeepSeek, for example); with no base URL, the endpoint is its `*_BASE_URL`, else that default. A model with no key and any other base URL is refused before any request, whatever the environment holds; the one exception is a model on the `mmsp` client, an open MMSP server, which is sent no key. To use a vendor variable for a vendor's second host, a proxy or Bedrock, leave the base URL empty on the model and its group and set the vendor's `*_BASE_URL` beside the key (`ANTHROPIC_BASE_URL=bedrock://us-east-1`). To use any other base URL from the file, put the key in the file too. See [Set API keys](/models#set-api-keys).

| Group | API key | Base URL |
| --- | --- | --- |
| deepseek | `DEEPSEEK_API_KEY` | `DEEPSEEK_BASE_URL` |
| anthropic | `ANTHROPIC_API_KEY` | `ANTHROPIC_BASE_URL` |
| openai | `OPENAI_API_KEY` | `OPENAI_BASE_URL` |
| minimax | `MINIMAX_API_KEY` | `MINIMAX_BASE_URL` |
| google | `GEMINI_API_KEY` | `GEMINI_BASE_URL` |
| zhipu | `ZAI_API_KEY` | `ZAI_BASE_URL` |
| moonshot | `MOONSHOT_API_KEY` | `MOONSHOT_BASE_URL` |

A new Project writes no `base_url` for these seven first-party groups, so their keyless models read these variables; a group or model whose base URL is the vendor's default endpoint reads them too. The gateway groups (openrouter, fireworks, siliconflow, atlascloud, runcrate, tokendance, opencode-go, qwen-pay-as-you-go, qwen-token-plan, modelscope) carry the gateway's base URL on their group, so their models need a key in the file: their OpenAI-compatible client would read `OPENAI_*` (or `ANTHROPIC_*` for opencode-go's Anthropic Messages models), which holds your OpenAI or Anthropic key. A custom or user-created model with no base URL anywhere reads its protocol client's pair, `OPENAI_*` for the OpenAI-compatible protocols, and its requests go to that client's default endpoint (`https://api.openai.com/v1`) unless `OPENAI_BASE_URL` is set. The vllm group's client reads vLLM's own pair, `VLLM_API_KEY` and `VLLM_BASE_URL`, and never `OPENAI_*`: a new Project writes `http://127.0.0.1:8000/v1`, where `vllm serve` answers by default, as the group's base URL, and a vllm model with no base URL anywhere goes to `VLLM_BASE_URL`, else to that same address. Penguin Go and ModelScope take their key from the group's connection only: connect the group from its header, or paste the key in its group settings. `PENGUIN_GO_API_KEY` and `PENGUIN_GO_BASE_URL` are no longer read; if you set only those, reconnect Penguin Go from its group header or paste the key. MiniMax's official Responses client uses `MINIMAX_*`; the built-in MiniMax preset carries no base URL and reaches the official endpoint through that client's default. A model on the `mmsp` client (an MMSP server) or the `openai-chat-vllm-adapter` client (a vLLM server) with a `base_url` and no `api_key` is sent no key, which is what a server started without one takes; the vLLM client sends vLLM's placeholder key `EMPTY`. For provider groups and the built-in model catalog, see [Models & Providers](/models).

## Project config

`<root>/projects/<project>/.project_config.toml` is the Project's single config file: a hidden file written with mode 0600, with credentials inlined in it: once per group in `[providers.<id>]`, and on a model entry that overrides its group. A model's identity is always the `(provider, model_id)` pair. Strings are never concatenated into one id, every reference into this file carries both halves, and the provider is never inferred from a bare `model_id`.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | string | — | Project display name; the id is shown when unset |
| `default_model` | pair | — | Paired `{ provider, model_id }` reference to the default model; must point to an entry in `models` |
| `vision_model` | pair | — | The vision model that reads images for text-only models (`read_file` hands images to it); a paired reference |
| `[tools]` | table | — | The models bound to the tools plugins offer, one `key = { provider = "…", model_id = "…" }` line per binding; the keys are the plugins'. Set in Project settings; removing a model unbinds it |
| `[default_chat]` | table | — | Prefilled defaults for new chats; see [New chat defaults](#new-chat-defaults) |
| `[command_policy]` | table | Off, with the factory set | Ask and deny rules for shell commands, applied ahead of the approval mode once switched on; see [Command policy](#command-policy) |
| `[plugins]` | table | — | The server plugins the Project asks for; see [Plugins](#plugins) |
| `[providers.<id>]` | table | — | A group's connection, which its models follow; see [Group connections](#group-connections) |
| `[[models]]` | array of tables | — | The available model entries |

### Model entries

Gemini 4 Argon uses `model_id = "gemini-4-argon"` in the `google` and `penguin-go` groups, and `model_id = "google/gemini-4-argon"` in `openrouter`. The presets use Google's official Interactions client, MMSP HTTP and OpenRouter Responses respectively. Gemini 4 Neon uses `model_id = "gemini-4-neon"` in `google` and `model_id = "google/gemini-4-neon"` in `openrouter`, through Google's official Interactions client and OpenRouter Responses. Existing Projects can add these entries with **Add new models** on the models page.

A row whose protocol differs from its group's stores its own `client_type`. OpenRouter's image preset, for example, pins the Images client while the group uses Responses:

```toml
[[models]]
provider = "openrouter"
model_id = "google/gemini-nano-banana-2.1"
client_type = "openai-image"
```

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `provider` | string | — | Provider group; with `model_id`, the entry's unique key |
| `model_id` | string | — | Upstream request id, sent to MMSP unchanged |
| `context_window` | number | — | Context window size |
| `client_type` | string | The group's; with neither, routed by the vendor family `model_id` begins with | MMSP client type, this model's own |
| `display_name` | string | The built-in catalog name | Display name; persisted only when it differs from the catalog |
| `vision` | boolean | `true` | Whether the model accepts image input |
| `max_tokens` | number | The agent's `model.max_tokens` | Per-model max output Tokens; overrides the agent's `model.max_tokens` when set |
| `max_output_tokens` | number | — | The model's own output limit, as its provider publishes it. Written from the built-in catalog where the catalog knows it; no request asks for more |
| `fast_mode` | boolean | Off | Per-model fast mode (the provider's premium faster serving tier) |
| `thinking_levels` | string list | The levels derived for the model | The levels the thinking pickers list for this model; at least two, from those derived for it |
| `pricing` | table | — | Three price buckets, `cache_read` / `cache_write` / `output`, in USD per million Tokens (`unit = "usd_per_mtok"`): the text price. Optional `image` / `video` / `audio` sub-tables price those modalities per bucket, and `tool.output` prices a billed tool call per call. Always the list price |
| `api_key` | string | The group key, where it reaches the entry; with none, the client's own environment variable when no `base_url` resolves or it is the client's default endpoint | Inline credential, this model's own |
| `base_url` | string | The group's; with neither, the client's default endpoint | Custom base URL, this model's own |
| `created_at` | string | — | When `api_key` was written (ISO 8601); a display field maintained by the interface layer |

Field notes:

- `client_type`: custom endpoints use a generic protocol client: `openai-responses`, `ant-messages`, `openai-chat`, `google-genai` (Google's generateContent) or `mmsp` (an MMSP server). The Web dialog can detect the first four protocols. Select MMSP manually. The pre-0.4.2 spelling `openai` is a deprecated alias of `openai-chat`, normalized on read. MMSP's other client types are accepted too: a vendor's official client (`openai-official`, `anthropic-official`, `google-official`, `zai-official`, `moonshot-official`, `deepseek-official`, `minimax-official`) and the remaining generic clients (`openai-chat-vllm-adapter`, `openai-embedding`). `gemini-official`, the name of `google-official` before MMSP 0.5.2, still works and is kept as written. Unset, the model id routes to the official client of the vendor family it begins with (`gpt-`, `text-embedding-`, `claude-`, `gemini-`, `glm-`, `kimi-`, `deepseek-`, `minimax-`); an id of any other family needs a `client_type`.
- `fast_mode`: only `true` is persisted. It is offered only for models whose MMSP client can serve it, and the others reject requests that carry it. See [Models](/models#fast-mode).
- `thinking_levels`: narrows the pickers only; requests still carry whatever level is stored. Levels the model no longer tells apart are ignored, and with fewer than two left the pickers list every derived level. See [Models](/models#narrow-a-models-levels).
- `pricing`: the three scalars are the price of text Tokens. A `[models.pricing.image]` (or `video`, `audio`) sub-table with the same three keys prices that modality; a bucket it leaves out follows the text price. `[models.pricing.tool]` `output` is USD per billed tool call (a web search, a fetch); left out, calls are not billed. A table with only scalars prices everything as text, as before. The figure here is the list price. A running promotion is not written to this file: the server keeps it in `web.db` and takes it off when it computes cost. See [Prices and promotions](/models#prices-and-promotions).
- `base_url`: a new Project stores each gateway's endpoint on its group, and a preset row stores one only where it differs from its group's (OpenCode Go's Anthropic Messages rows, custom's Atria Dawn). Nothing fills a missing one when a model is used: direct vendor rows have none and reach the vendor's default endpoint, or its `*_BASE_URL` variable.
- `api_key`: when empty, the entry uses its group key, unless the entry's own `base_url` is on another origin than the group's (see [Group connections](#group-connections)). With neither, it uses the client's own environment variable only when no `base_url` resolves for it or the one that does is the client's default endpoint (see [Provider credential variables](#provider-credential-variables)); every other entry needs a key of its own or its group's.

For Hy4, set `provider = "tokendance"` and `model_id = "hy4"`, or `provider = "openrouter"` and `model_id = "tencent/hy4"`. Both presets use `client_type = "openai-responses"`.

```toml
default_model = { provider = "deepseek", model_id = "deepseek-flash" }

[providers.deepseek]
api_key = "sk-..."
created_at = "2026-10-02T08:00:00.000Z"

[providers.openrouter]
base_url = "https://proxy.example.com/openrouter/v1"
client_type = "openai-responses"

[[models]]
provider = "deepseek"
model_id = "deepseek-flash"
context_window = 1000000

[models.pricing]
unit = "usd_per_mtok"
cache_read = 0.005714
cache_write = 0.285714
output = 1.142857

[[models]]
provider = "openrouter"
model_id = "openrouter/free"
context_window = 128000
vision = false
api_key = "sk-or-..."
```

The deepseek row stores no key and uses the group's; the openrouter row reaches the proxy set on its group with its group's protocol and a key of its own. `pricing.unit` is currently always `usd_per_mtok` (USD per million Tokens). The three buckets map onto the three counters of `token_usage`, and the sub-tables onto its `modalities` split. An image model's row, for example:

```toml
[models.pricing]
unit = "usd_per_mtok"
cache_read = 1.5
cache_write = 1.5
output = 7.5

[models.pricing.image]
output = 30
```

Edit this file with the CLI (`penguin config model …`) or on the Web App's Models page.

> [!WARNING]
> Do not edit `.project_config.toml` by hand while the service is running. The model has no right to read or write it.

### Group connections

`[providers.<id>]` holds one group's connection, keyed by provider id: a built-in group or one you created. A new Project's file holds one for every built-in group the catalog gives an endpoint or protocol: the gateways' base URL and protocol, Penguin Go's relay base URL, vLLM's protocol and its local base URL `http://127.0.0.1:8000/v1`. The first-party groups and custom get none. The Models page's group settings and connecting a group write it, and so does `penguin config model add --provider <group>` without `--model-id`. A user-created group's table is removed together with the group's last model.

| Key | Type | Description |
| --- | --- | --- |
| `api_key` | string | The group key, used by every model in the group without a key of its own that goes to the group's endpoint |
| `base_url` | string | The group's base URL |
| `client_type` | string | The group's MMSP client type; a model's own `client_type` wins over it |
| `created_at` | string | When `api_key` was written (ISO 8601); a display field maintained by the interface layer |

Each connection field of a model resolves on its own; the first non-empty value wins:

| Field | Resolution order |
| --- | --- |
| `base_url` | model entry → group → none: the client's default endpoint |
| `client_type` | model entry → group → none: routed by `model_id` |
| `api_key` | model entry → group, where its key reaches the model → none: the client's own environment variable, only with no `base_url` or the client's default endpoint (see [Provider credential variables](#provider-credential-variables)) |

The file is the only source of these values. The built-in catalog is a reference: it is written into the file when a Project is created and by the Models page's **Add new models** and **Restore defaults**, and it is never read when a request is built. A key belongs to the endpoint it was issued for: the group key reaches a model only when the model has no `base_url` of its own, or its own has the same origin (scheme, host and port) as the group's `base_url`. OpenCode Go's Anthropic Messages rows, at `https://opencode.ai/inference/go/anthropic` beside the group's `https://opencode.ai/inference/go/openai/v1`, take it; custom's Atria Dawn, which carries its own endpoint, does not.

### New chat defaults

The `[default_chat]` block prefills new chats in the Web App. It is managed on the **Defaults** tab of **Project settings**. Every key is optional and independent, and an invalid value is dropped on load without affecting the other keys. `approval_mode` is the exception: a value that is no mode, such as a misspelled one, reads as `always-ask`, never as no default. The **Defaults** tab then quotes the line as written, and the server log names the file and the value once.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `agent_id` | string | — | The agent preselected for a new chat; must name an existing agent |
| `workspace` | string | A temporary Workspace | The prefilled Workspace directory |
| `approval_mode` | string | `allow-all` | The prefilled approval mode: `allow-all`, `deny-all`, `read-only` or `always-ask` |
| `thinking_level` | string | the default model's own default | New-chat thinking level (`none` / `low` / `medium` / `high` / `xhigh` / `max`): what a new agent is written with, and the fallback for an agent whose config sets no `model.thinking_level` |

The default model is not part of this block: it stays the top-level `default_model`.

### Plugins

The `[plugins]` table lists the [server plugins](/skills#server-plugins) the Project asks for. It is shared by all machines and is read-only on the **Plugins** page; that page installs and removes entries in the viewed machine's `[plugins.<machineId>]` table. Each key is a package name, and each value is a requirement in the shape of Cargo's `[dependencies]`:

The Plugins page does not offer package-global Delete plugin, which would remove the shared and other machines’ entries. Install on Agent still edits agent copies; module Remove writes only the viewed machine’s own table. Replies from a previous Project visit, including a return to the same Project, do not replace the current module snapshot.

```toml
[plugins]
"@penguinharness/sandbox-bwrap" = "*"
"@scope/name" = "1.2.3"
"@scope/other" = { version = "1.2" }
```

- `"*"` asks for whatever version the deployment ships. A version string and the `{ version = "…" }` form are kept as the requirement; loading currently goes by the package name alone.
- The server runs the union of every Project's table, so a plugin one Project asks for is loaded for all of them.
- An entry of any other shape is dropped when the file is read, and the rest of the file still loads. A `plugins` key that is not a table asks for no plugins.
- An empty table is written as an empty table: the Project asks for no plugins.
- A plugin that ships with PenguinHarness and provides a system app of the App Center stays in the list: a write that would take it out of what this server runs for the Project is refused with `409` `system_app_module_locked`, and an entry deleted from the file by hand is written back into this server's `[plugins.<machineId>]` table at the next server start.

## Command policy

The `[command_policy]` block is the Project's guardrail for shell commands: a list of rules applied at the approval boundary itself. A rule either refuses a matching command (`deny`) or holds it until a person allows it (`ask`).

The policy applies only while the block says `enabled = true`. A block without the key, or no block at all, is off. What the file states in a way that cannot be read never loosens the policy: see [Values that cannot be read](#values-that-cannot-be-read). A new Project starts with the factory rules in place and the policy off.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `enabled` | boolean | Off | Master switch. Only `enabled = true` turns the policy on; every save writes it as `true` or `false` |
| `[[command_policy.rules]]` | array of tables | The factory set | The rules. A stored empty list means no rules; an absent list means the factory set |

Each rule has these keys:

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | string | — | Identifies the rule in the settings UI |
| `pattern` | string | — | JavaScript regex source, matched against the whitespace-normalized command. It must compile on the server's runtime: a stored rule whose pattern does not is skipped when commands are matched, logged once, and marked on the settings page |
| `description` | string | — | Optional description |
| `enabled` | boolean | On | Per-rule switch |
| `action` | `"deny"` \| `"ask"` | `"deny"` | What a hit does: `deny` refuses the call; `ask` puts it to a person whatever the approval mode. Stored only as `action = "ask"` |

```toml
[command_policy]
enabled = true

[[command_policy.rules]]
name = "rm-recursive-force"
pattern = "…" # seeded from the factory set
description = "rm with recursive + force flags in one command (rm -rf and friends)"
action = "ask"

[[command_policy.rules]]
name = "gh-pr-merge-close"
pattern = "…" # seeded from the factory set
description = "gh pr merge / close — a pull request is merged or closed only with a person's go-ahead"
action = "ask"

[[command_policy.rules]]
name = "no-force-push"
pattern = "git push [^;|&]*--force"
enabled = false
```

Manage the policy on the **Security policy** tab of **Project settings** in the Web App, and turn on **Enable policy** there to put the rules into effect. Only the Project owner can edit it; members see the effective policy.

### Values that cannot be read

A value that is misspelled or of the wrong type takes the stricter reading. The **Security policy** tab says which one it is and what applies instead, the server log names the file and the value once, and the next save writes the policy shown on the tab.

| In the file | What applies |
| --- | --- |
| An `enabled` that is neither `true` nor `false`, or a `command_policy` that is not a table | The policy is on |
| A `rules` that is not a list | The factory set |
| A rule without a `name` | The rule, named by its place in the list (`rule 2`) |
| A rule's `enabled` that is not a boolean | The rule is on |
| A rule's `action` other than `"deny"` or `"ask"` | `deny` |
| A rule without a `pattern` | Nothing: there is no pattern to match, so the rule guards nothing |

### Enforcement

- **What it checks:** both tools that reach a shell: `exec_command`'s `cmd` (the launch) and `input_command`'s `chars` (what gets typed into a running command).
- **When it applies:** `Session.run` wraps the injected approval callback with the policy, under every approval mode, allow-all included. A `deny` hit is rejected before the host is asked. An `ask` hit goes to the host's approval callback with a policy reason, which puts it to a person instead of answering by approval mode (see [Tools & Approval](/tools#approval)). The approval card then says which rule asked.
- **Which rule wins:** a `deny` hit outranks an `ask` hit wherever the two sit in the list, so adding an `ask` rule never turns a refusal into a question. Among rules with the same action, the first match in list order is the one a decision names.
- **What the model sees:** for a `deny` hit, the fixed line `Tool call denied by policy.`, distinct from a person's cancellation, so the model changes course. For an `ask` hit, the person's answer, recorded like any other approval.
- **Hooks:** the policy outranks a [pre-tool-use hook's](/agent-loop#pre-tool-use-hooks) `allow`. A call a `deny` rule matches stays forbidden, and a call an `ask` rule matches still goes to a person, whatever an installed hook answers.
- **Subagents:** a child Session applies the same policy to the callback it inherits, which is the parent's, so an `ask` hit inside a subagent reaches the same person with its reason.
- **Unattended Sessions:** an organization's desk and ticket Sessions have nobody to ask, so an `ask` hit there is denied at once. `deny-all` denies it too.
- **Where it lives:** in the Project config, not in Agent State, so an agent that edits its own configuration through its settings cannot reach it.
- **When edits apply:** the policy is a strict-tier runtime parameter, read once when a model context opens. An edit reaches a running Session at its next rotation (compaction) and new conversations at once.

### Factory rules

The rules are **plain data with no special tiers**. The factory set is seeded into each new Project exactly like the model presets: copied in at creation and never rewritten afterward. Every rule can then be edited, disabled or deleted, and you can add your own. A Project created before the seeding (no stored `rules` list) behaves as the factory set until its first saved edit writes the list. On the settings page, **Restore defaults** loads the factory set back into the editor, and saving writes it.

Because seeded rules are never rewritten, a change to the factory set in a later release does not reach a Project that already stores its list. A Project whose stored list came from an earlier factory set keeps it as stored, `deny` rules included, until **Restore defaults** replaces the whole list (custom rules included) once you save. A Project that never saved its list reads as the current factory set.

The factory set is deliberately small, and every rule in it asks: a hit waits for a person's go-ahead, whatever the approval mode, instead of being refused. A rule added on the settings page starts on **Ask** too. To refuse a command outright, switch its rule to **Deny**. A host whose approval callback ignores the policy reason, such as an SDK callback that answers by mode alone, decides these hits like any other call; the server puts them to a person. The first rules cover commands whose verbatim execution is destructive with no undo:

- `rm` with both a recursive and a force flag
- `mkfs`
- `dd` writing straight to a block device
- the classic fork bomb
- shell redirection onto a block device (`/dev/null` and friends stay allowed)

Four more rules cover the same ground in Windows spellings, since `exec_command` can resolve pwsh or cmd there:

- a recursive force delete (`Remove-Item -Recurse -Force`, `rd /s /q`)
- a volume format (`format C:`, `Format-Volume`)
- a raw disk overwrite (`\\.\PhysicalDriveN`, `Clear-Disk`)
- the cmd fork bomb

Five more follow them. Each covers a command that acts beyond this machine and is hard to take back, but is also routine work a person may well want done:

| Rule | Matches |
| --- | --- |
| `gh-pr-merge-close` | `gh pr merge`, `gh pr close` |
| `gh-release` | `gh release create`, `delete`, `edit` |
| `git-push-force` | `git push` with `-f`, `--force` or `--force-with-lease` |
| `git-push-default-branch` | `git push` to `main` or `master`, as a target or a refspec's destination. A bare `git push` names no target, so it cannot be told apart and is left to the agent's prompt |
| `package-publish` | `npm publish`, `pnpm publish`, `yarn publish` |

They match text, like every rule: `gh pr merge --help` and `npm publish --dry-run` ask too (one click), and the same action through an alias, a script or an API call walks past. The default system prompt's `# Tool use` section asks the agent to get a go-ahead for these actions and the wider class they belong to.

### Matching

Before the rules run, matching normalizes ordinary spellings so that plain typing does not slip through by accident. All of these match:

- a leading path (`/bin/rm`)
- a wrapper (`sudo`, `env`, `command`, `nice`, `xargs`)
- quoting or a backslash escape of the command word (`"rm"`, `r''m`, `\rm`)
- a literal `sh -c 'rm -rf /'` payload

Normalization only removes quote marks. Nothing is expanded, substituted or decoded.

### What the policy does not cover

The command policy is an **accident guardrail, not a security boundary**. This is a statement about what pattern matching can do, not modesty about this implementation. Shell is a programming language, and more rules do not get closer to deciding what a program will do by reading its text before it runs. The policy covers the spellings people and models actually type, and stops there:

- **Commands computed at run time are not covered and will not be.** Examples: `$IFS` in place of spaces, a variable or alias (`X=rm; $X -rf /`), a command substitution, `eval`, base64 piped into a shell, `python -c`, an interpreter reached through a pipe. Each would need a pattern that costs maintenance forever and buys only the appearance of coverage. Anyone who wants the command to run can get it to run.
- **MCP tools are a different surface.** The policy reads `exec_command` and `input_command` only. An MCP server's own `permission` level is the setting that exists there, but it only fixes the level the server's tools report to the approval mode. It does not sandbox the server or restrict what its tools do when they run (see [Tools & Approval](/tools)). Extending a shell-text matcher to arbitrary MCP arguments would add a second, weaker control to a surface that needs a real one.
- **Commands not on the list are not covered.** `shred`, `wipefs`, `find -delete`, `git clean -xfd` and `chmod -R 000 /` match no factory rule. Add your own rules for what your Project cares about.
- **It is not a filesystem permission.** A tool that writes arbitrary paths can still rewrite the config file itself, and the change takes effect at the next rotation.

What the policy does buy, once switched on: a destructive one-liner does not run without a person's go-ahead, through either tool that reaches a shell, in POSIX or Windows spelling, under any approval mode. That is a speed bump, and a speed bump is worth having in front of an irreversible command. For an actual boundary, a process that cannot reach the rest of the filesystem whatever it runs, the mechanism is confinement (bubblewrap, dsh), a separate layer this policy complements rather than replaces.

## Agent config

`agent_state/system_config.yaml` defines one agent's behavior. It is YAML, and comments are preserved when you edit it in the Web App.

| Field | Default | Description |
| --- | --- | --- |
| `name` | — | Agent display name; falls back to the id |
| `description` | — | Agent description |
| `author` | `user` | Who created the agent: `user`, `agent` or `company` |
| `version` | `1` | Agent State version (a natural number), incremented on each successful optimization |
| `kernel_version` | The current kernel version | Which generation of the built-in defaults the config is based on (a date string) |
| `system_prompt` | Built-in template | Required; the only template with placeholder substitution |
| `max_turns` | `-1` | Maximum LLM turns per Task |
| `model.max_tokens` | `32000` | Output Token ceiling per Request |
| `model.thinking_level` | the Project's new-chat level | The thinking level a new Session starts at; the Session stores it |
| `model.timeoutMs` | `600000` | **Idle** budget for a Request, in milliseconds |
| `compaction.max_context_length` | `"auto"` | Manual token cap, `"auto"` for automatic model-aware derivation, or `-1` to disable |
| `compaction.max_session_turns` | `-1` | Cumulative Session turn threshold |
| `compaction.post_turn_ratio` | — | Optional natural Task-end soft threshold ratio (`[0.5, 1.0)`) |
| `compaction.max_consecutive_failures` | `3` | Circuit-breaker limit on repeated automatic summarize or fatal rotation failures |
| `compaction.prune_tool_outputs` | `{ enabled: true, protect_recent_tokens: 40000, strip_old_images: false }` | Stage 1 deterministic tool-output pruning and duplicate `read_file` pruning |
| `compaction.retain_tokens` | `0` | Token budget of recent tool-closed turns carried verbatim across rotation |
| `compaction.summarize_model` | — | Optional `{ provider, model_id }` auxiliary model for single-shot summarization |
| `compaction.restore_state` | `{ recent_files: true, scratchpad_plan: true, background_tasks: true }` | Stage 3 working-state restoration toggles |
| `compaction.mode` | `summarize` | `summarize` / `discard` |
| `compaction.prompt` | Built-in template | Prompt used for summarize compaction |
| `compaction.max_rounds` | `8` | How many times the harness asks again before the summary |
| `compaction.reminder` | Built-in line | Sent behind the tool outputs each time the harness asks again |
| `compaction.handoff_note` | Built-in template | The note the next context opens with when no summary could be had |
| `memory.enabled` | `true` | Whether Memory enters the context and Memory directories are prepared |
| `memory.prompt` | Built-in template | The always-injected half of the `{{MEMORY}}` block; carries `{{USER_MEMORY_INDEX}}` |
| `memory.workspace_prompt` | Built-in template | Appended only in a persistent Workspace; carries `{{WORKSPACE_MEMORY_INDEX}}` and `{{WORKSPACE_MEMORY_DIR}}` |
| `vault.enabled` | `true` | Whether the Vault section enters the context |
| `vault.prompt` | Built-in template | The `{{VAULT}}` block; carries `{{VAULT_KEYS}}` |
| `skills.enabled` | `true` | Whether the Skills section enters the context |
| `skills.prompt` | Built-in template | The `{{SKILLS}}` block; carries `{{SKILL_METADATA}}` |
| `schedules.enabled` | `true` | Whether the scheduled-tasks section enters the context |
| `schedules.prompt` | Built-in template | The `{{SCHEDULES}}` block, which teaches file-based task management; carries `{{SCHEDULE_LIST}}` |
| `hooks.enabled` | `true` | Whether the installed hook packages run at the loop's hook points |
| `tools.builtin` | The full default toolset when omitted | Tool entries; once written, replaces the default list wholesale |
| `tools.mcpServers` | `[]` | MCP Server configuration (`name` + `config`, and `plugin` on an entry a plugin installed) |

### Field details

- `author`: `user` for an agent a person created in the Web App, `agent` for one an agent created (**Create with AI**, or `penguin agent create` run inside a conversation), `company` for one company mode created. A missing or unknown value reads as `user`. You can change it on the **Overview** tab, and the **Agents** page can group by it.
- `kernel_version`: stamped at creation, when defaults are restored and at a kernel update. It is unrelated to `version` and never changed by your edits. A missing value means the config predates the mechanism, which counts as outdated.
- `max_turns`: `-1` means unlimited; a positive integer caps the Task.
- `model.max_tokens`: `-1` means no cap (the provider default). The value is a ceiling, not a reservation: nothing is billed unless generated. Each request clamps it to the model's own output limit (`max_output_tokens`) and to the model's `context_window` minus the estimated input, so no model is asked for more than it can return; an entry with no `context_window` assumes a 128000 window. Upgrading the app keeps the saved value. **Update kernel** applies the current default if the Runtime tab still matches an earlier default.
- `model.thinking_level`: `none` / `low` / `medium` / `high` / `xhigh` / `max`. The level is fixed for a model context, so a change lands at the next compaction. Every agent is written with a level; without this field (a hand edit), the Project's `[default_chat]` `thinking_level` applies, then the model's own default level.
- `model.timeoutMs`: the longest wait for the next upstream event, reset by every event. It is not a cap on the request's total duration. It bounds the wait to connect and receive the first event, and the gaps between events. A model that keeps its reasoning off the wire spends its whole thinking phase inside that first gap, and so does a model behind a relay that consumes the thinking stream upstream and sends nothing until the answer starts. The default leaves room for both.
- `compaction.max_context_length`: the effective threshold is the smaller of this value and the model's `context_window` minus a reserve of an eighth of the window, at least 8192 and at most 32768 tokens, which leaves the compaction room for its own request and the summary. A small-window model therefore compacts inside its window (a 32k window at 24,576, a 200k one at 175,000), while a window of 288,768 or more fires at this number. An entry with no `context_window` assumes a 128000 window, i.e. 112,000. An input that looks too large for the room left in the window compacts the context first. The context counts as the provider's last total, and only what came after it is estimated; whatever comes of the compaction, the input is sent and the provider decides whether it fits. `0` or less turns the size limit off, `post_turn_ratio` with it: no size compacts the context by itself. `max_session_turns`, hooks and `/compact` still do. A request the provider refuses as sent still hands the context off (see [When the provider refuses a request](#when-the-provider-refuses-a-request)).
- `compaction.max_session_turns`: `-1` means unlimited.
- `compaction.post_turn_ratio`: a number between `0.50` and `1.0`. Mid-Task checkpoints still compare against the full `max_context_length`, while a Task boundary (no tool calls on the completed turn, empty steering queue, and no pending background notices) compacts early once `lastRequestTotal >= floor(effective_threshold * post_turn_ratio)`.
- `compaction.max_consecutive_failures`: positive integer (`3` by default). After that many consecutive failed automatic `summarize` steps without an intervening summary, later automatic rotations skip `summarize` and run the remaining non-LLM steps directly; a manual `/compact` or a change to the `compaction` block resets the counter.
- `compaction.prune_tool_outputs`, `compaction.retain_tokens`, `compaction.summarize_model`, and `compaction.restore_state`: see [Compaction policy and triggers](#compaction-policy-and-triggers).
- `compaction.max_rounds`: a ceiling, not a plan. The harness counts the rounds, not the model; the default Prompt asks for about three and names no limit. `0` asks nothing again and appends a direct text-only instruction to the built-in Prompt when no custom `prompt` is set, so a first reply that is not the summary ends with the hand-off note. Each round re-reads the cached context at the cache-read price, about 0.75 M cached tokens per compaction at three rounds of a 250k context.
- `compaction.prompt`, `compaction.reminder`, `compaction.handoff_note`: see [How a summarize compaction runs](#how-a-summarize-compaction-runs).
- `*.prompt`: each section prompt is editable on its settings tab: both Memory prompts on **Memory**, `vault.prompt` on **Vault**, `skills.prompt` on the **Skills** sub-page of **Plugins**, and `schedules.prompt` on **Schedules**.
- `vault.enabled`: when off, values are still injected into subprocess environments; the model just does not see the key-name list.
- `skills.enabled`: when off, installed Skills can still be invoked explicitly with `[use_skills]`.
- `schedules.enabled`: when off, the server still fires tasks; the model just is not taught the task system.
- `hooks.enabled`: the one section with no prompt half, because hook packages are scripts, not context text. When off, the packages stay installed and nothing consults them.
- `tools.builtin`: each entry has `name` / `description` / `parameters` / `permission` (`r` or `rw`) / `forModel` / `timeoutMs` / `maxOutputLength` / `call_description`. `call_description` is the per-tool switch for the `description` call argument, which is required while on; missing means kept.
- `tools.mcpServers`: the transport is `stdio`, `http` or `sse`, and discovered tools join the toolset as `mcp__<server>__<tool>`. `config.permission` (`auto` / `r` / `rw`, default `auto`) fixes the approval level of every tool of that server instead of trusting its `readOnlyHint`. A string value in `config` may hold a `${KEY}` reference to a Vault key, filled in when the server connects; see [Vault references](/tools#vault-references). `plugin` names the plugin whose install wrote the entry: reinstalling or uninstalling that plugin touches exactly the entries carrying its name, and an entry without the field is your own. Removing the field makes the entry yours, after which the plugin reads as not installed and installing it again is refused while the name is taken. See [MCP Servers](/tools#mcp-servers).

The `compaction.*` fields are the one part of this file a running conversation does not wait for. The engine re-reads the Project `[compaction]` table and the Agent `compaction` section at every compaction checkpoint (after each request reports its token usage, at natural Task end for `post_turn_ratio` and hooks, and on a manual `/compact`), so a saved change applies to Sessions already running; a compaction keeps the policy it started with, and an edit saved while it runs applies from the next one. Everything else is read when a model context opens and lands at the next compaction. In the Web App you can also [change the threshold](/chat#change-the-compaction-threshold) from the context panel by dragging the dashed cutter on its bar.

For tool permissions and approval semantics, see [Tools & Approval](/tools).

This file is **not deep-merged with the defaults**. A key you write out takes effect wholesale, and only omitted keys fall back to the defaults above where they are used. `system_prompt` is required and loading refuses a file without it, so keep the full generated template when you edit other fields. A partial-override example, edited from the file the init step generated:

```yaml
name: default_agent
description: General-purpose agent
version: 3

# Required: keep the full generated default template ({{AGENTS_MD}} and friends; elided here).
system_prompt: |
  …

# -1 (the default) = unlimited; set a positive integer to cap the turns of a single Task.
max_turns: -1

model:
  max_tokens: 32000
  thinking_level: medium
  timeoutMs: 600000

compaction:
  max_context_length: 256000
  max_session_turns: -1
  mode: summarize
  max_rounds: 8

# Omitting the whole tools section = the full default toolset. Writing tools.builtin
# REPLACES the default list wholesale: carry the complete definition (including the
# parameters JSON Schema) for every tool you keep — see Tools & Approval.
```

### How a summarize compaction runs

When the context reaches `max_context_length` (or `max_session_turns`), the harness appends `prompt` to the running context. Each reply is read once. If it holds the summary, the next context opens with it. If not, the harness answers the reply's tool calls — `read_file`, and `write_file` / `edit_file` inside the Session's scratchpad, run; anything else gets an error — appends `reminder`, and reads the next reply, at most `max_rounds` times. A reply that is still not the summary after that, or a request that fails for good (refused, cut at the output limit, or still failing after the usual retries), ends the compaction with `handoff_note`: the next context opens with that note, filled from the Trace file, without another model request. Either way the Task continues. Every line the harness sends is also in the closed Trace file, in order. See [Compaction](/agent-loop#compaction).

The harness fills these placeholders:

| Placeholder | In | Filled with |
| --- | --- | --- |
| `{{SCRATCHPAD_DIR}}` | all three | The Session's scratchpad, absolute, when the section is read |
| `{{ROUNDS_USED}}` | `reminder` | The rounds used, the one just answered included |
| `{{ROUNDS_LEFT}}` | `reminder` | `max_rounds` minus the rounds used (the default does not use it) |
| `{{ERROR}}` | `handoff_note` | Why there is no summary: the error pair the compaction ended with, as one `[request_error code="…"]…[/request_error]` line, the message cut at 500 characters |
| `{{USER_MESSAGES}}` | `handoff_note` | The compacted context's first user message and its last three, without those still unanswered, which are sent again as they were written; one `[user_input]` line each, cut at 1,500 characters, with a line saying how many were left out between |
| `{{LAST_TURN}}` | `handoff_note` | The last completed request before the compaction: its text and its last four tool calls with their outputs, each cut at 500 characters |
| `{{TRACE_PATH}}` | `handoff_note` | The absolute path of the Trace file the compaction closed |

A placeholder with nothing to quote reads `(not recorded)`. A blank text means no prose from the harness: a blank `reminder` sends a round's tool outputs alone, so an empty reply, which leaves nothing to send, ends with the note; a blank `handoff_note` gives the four quoted values, one per line. A key missing from the file reads as its default: a file written before `max_rounds`, `reminder` and `handoff_note` existed runs on their defaults and keeps a `prompt` edited there; the new keys appear in the file once a [kernel update](#kernel-updates) or a restore of defaults rewrites the section, or once one is saved on the agent's **Runtime** tab, where all three are edited beside the `prompt`.

### Compaction policy and triggers

Compaction settings are flat and layered: `.project_config.toml` holds Project defaults under `[compaction]`, and `agent_state/system_config.yaml` holds per-Agent overrides under `compaction`. Every field and sub-field resolves independently in order: Agent override → Project default → built-in model-aware defaults. Newly created Projects and Agents omit both sections until you change a setting. An Agent created before the two layers can still hold the values it was made with, and a change of the Project's policy doesn't reach it: `penguin config compaction set` and the HTTP API name every such Agent and the command that lets it follow the Project.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `mode` | `"summarize"` \| `"discard"` | `"summarize"` | How the old context closes when compaction runs |
| `max_context_length` | integer \| `"auto"` | `"auto"` | Manual token cap, `"auto"` for automatic model-aware threshold derivation (also overrides a Project integer back to automatic on an Agent), or `-1` to disable automatic token-threshold compaction |
| `post_turn_ratio` | number (`[0.5, 1.0)`) | unset | Optional softer threshold evaluated only at natural Task end (zero tool calls, empty steering queue, no pending background notices) |
| `max_session_turns` | integer | `-1` (unlimited) | Positive integer caps live turns before compaction; `-1` or omitted disables turn-count compaction |
| `max_consecutive_failures` | integer (`>= 1`) | `3` | Circuit-breaker limit for consecutive summary failures or consecutive fatal rotation failures |
| `prune_tool_outputs` | boolean \| table | `{ enabled: true, protect_recent_tokens: 40000, strip_old_images: false }` | Deterministic Stage 1 pruning of older oversized `tool_call_output` bodies and superseded identical `read_file` views; `false` disables it |
| `retain_tokens` | integer (`>= 0`) | `0` | Token budget of recent tool-closed turns carried verbatim into the next context when the model client supports `setHistory`; a model switch carries none |
| `summarize_model` | `{ provider, model_id }` | unset | Optional auxiliary model used for single-shot (`max_rounds: 0`) summarization; a missing or failing entry falls back to the active model, and the compaction's row in the chat and the CLI say which model failed and why |
| `restore_state` | boolean \| table | `{ recent_files: true, scratchpad_plan: true, background_tasks: true }` | Stage 3 working-state restoration; disk re-reads run only when unattended reads are allowed (skipped under `deny-all` or `always-ask`) and exclude `.project_config.toml`, `.vault.toml`, `agent_state`, `.env*`, and active `maskPaths` |

Agent `system_config.yaml` also accepts the summarize-only fields `prompt`, `max_rounds`, `reminder`, and `handoff_note`. Writes through `penguin config compaction set` or the HTTP API validate strictly (`400` on unknown keys, invalid types, or out-of-range scalars); runtime reads parse each field leniently, warning and falling back on invalid or deprecated keys without rewriting files on disk.

Every summarize compaction executes the same four-stage pipeline:

1. **Stage 1 (`retain_tokens` + `prune_tool_outputs`)**: fits the verbatim tail budget upfront, protects `max(protect_recent_tokens, tokens(retained_tail))`, and prunes older oversized tool outputs and duplicate `read_file` views. On automatic context pressure triggers (`reason: "context"`, or `reason: "hook"` without `focus`) when `setHistory` is supported, if post-pruning projected context drops to `<= floor(0.75 * active_trigger)` and below the model's window ceiling, Stage 2 summarization is skipped.
2. **Stage 2 (`summarize`)**: runs single-shot on `summarize_model` when configured, or in-band on the active model's warm prefix otherwise, with bounded isolated head-trim retry on context-length rejections. In-session model switches always summarize the whole history on the outgoing model's warm prefix, even under `mode: "discard"`, and ignore `summarize_model`.
3. **Stage 3 (`restore_state`)**: appends bounded sections for recent workspace files, scratchpad plans, and active background tasks.
4. **Stage 4 (headroom and durable Trace)**: clamps the assembled opening to first-request headroom and writes the opening plus any carried turns inside the closing shard before `compaction_end(status: "completed")`. A Claude model reached over Anthropic's Messages API gets carried turns without their thinking, because it refuses thinking whose start has changed; other models get theirs back as it was.

Installed hook packages can also declare `compaction` commands in `hooks.json` (run at `turn_end` and `task_end` with context token metrics on stdin and `{ decision: "compact" | "skip", focus?, reason? }` on stdout), and `stop` hooks can request compaction before continuing via `compact: true` and `compact_focus`. Compaction hooks are skipped when `hooks.enabled` is `false`, when `session_turns === 0`, and inside subagents; in `mode: "discard"`, hook triggers defer until a natural Task boundary.

Project default in `.project_config.toml`:

```toml
[compaction]
mode = "summarize"
max_context_length = "auto"
post_turn_ratio = 0.85
retain_tokens = 12000

[compaction.prune_tool_outputs]
enabled = true
protect_recent_tokens = 40000
strip_old_images = false

[compaction.restore_state]
recent_files = true
scratchpad_plan = true
background_tasks = true
```

Agent override in `agent_state/system_config.yaml`:

```yaml
compaction:
  max_context_length: auto
  summarize_model:
    provider: openai
    model_id: gpt-5-mini
  retain_tokens: 16000
```

### When the provider refuses a request

A provider that refuses a request on a context it accepted before (HTTP 400, 413, 415 or 422) usually means the context has outgrown the model's real window: the model entry's `context_window` is larger than what the provider serves, so compaction was set to fire later than the provider allows. The conversation carries on from a Trace hand-off note (see [A refused request hands off](/agent-loop#a-refused-request-hands-off)), and the Web App marks the compaction row and raises a notice above the composer; the CLI's completion line says the same. Fix one of the two numbers:

- **Correct the model's context window** to what the provider really serves: edit the model on the Models page (**Details** › **Context window**, see [Edit or delete a model](/models#edit-or-delete-a-model)), or the entry's `context_window` in the [model entries](#model-entries). For a self-hosted server, that is its configured maximum, such as vLLM's `--max-model-len`.
- **Lower the agent's compaction threshold**, `compaction.max_context_length`, in the agent settings or by dragging the dashed marker in the context panel (see [Change the compaction threshold](/chat#change-the-compaction-threshold)). It applies to the running conversation at once.

The same advice appears when a compaction's summary was cut off at the output limit: too little room was left under the window for the compaction itself.

### Kernel updates

An existing agent always runs with its on-disk config as written; newer code defaults are never merged in automatically. When the built-in defaults change substantively, the config's `kernel_version` falls behind the current kernel, and the settings page and the agents list show an update hint. Two actions on the settings overview adopt the current defaults.

**Update kernel** is a lossless merge, done one settings tab at a time (**System Prompt**, **Runtime**, **Tools**, the Skills settings on the **Skills** sub-page of **Plugins**, **Memory**, **Vault**, **Schedules**):

- A tab the config lacks entirely, or one whose hash still matches a *recorded* generation's built-in default, is rewritten from the current defaults. This is also how tools added by a later version reach an existing agent.
- A tab you have changed in any way stays unchanged **in full** and is listed in the result. If you edit one built-in tool, the whole **Tools** tab is kept: tools you added and tools you deleted both survive, and that tab stops following new defaults until you restore defaults.
- `name`, `description`, `author`, `version`, `hooks` and `tools.mcpServers` belong to no tab and are never touched.
- The config is then stamped with the current `kernel_version`.
- Matching is **conservative**: only a tab whose hash matches a recorded generation counts as an old default. A tab from a generation too old to be recorded is kept as if customized.

**Restore default configuration** works like a Skill update: it overwrites the configuration with the current defaults and keeps only `name`, `description`, `author` and `version`. Everything else is replaced, including a custom system prompt, the tool list, the model and compaction settings, and MCP Servers, the ones a plugin installed included (**Install on Agent** on the **Plugins** page puts those back). Use it as the full refresh when the kernel update's conservative matching leaves fields behind.

For developers:

- `kernel_version` advances manually, and only on a substantive change to the built-in defaults, using that day's date. Several changes on the same day may reuse that day's version.
- The pinned-hash test in CI (`core/test/kernel-version.test.ts`) recomputes every tab hash against `KERNEL_DEFAULT_TAB_HASHES` in `kernel-history.ts`. On drift it fails and names each tab that moved and the edit it needs: bump `KERNEL_VERSION`, append the tab's previous hash to `KERNEL_SUPERSEDED_TAB_HASHES`, and write in the recomputed hash.
- The superseded hashes are frozen forever: they are what identifies a tab that is still the old default.

### System prompt placeholders

`system_prompt` is the only template with placeholder substitution. The available placeholders:

| Placeholder | Injected content |
| --- | --- |
| `{{AGENTS_MD}}` | Full text of `AGENTS.md` |
| `{{VAULT}}` | The rendered `vault.prompt` block (the Vault section); empty when `vault.enabled` is off |
| `{{SKILLS}}` | The rendered `skills.prompt` block (the Skills section); empty when `skills.enabled` is off |
| `{{MEMORY}}` | The rendered `memory.prompt` block, plus `memory.workspace_prompt` in a persistent Workspace; empty when Memory is off |
| `{{SCHEDULES}}` | The rendered `schedules.prompt` block (the scheduled-tasks section); empty when `schedules.enabled` is off |
| `{{VAULT_KEYS}}` | Inside `vault.prompt`: the Vault key-name list (names only, one `- KEY` line per key) |
| `{{SKILL_METADATA}}` | Inside `skills.prompt`: the installed Skills' metadata lines |
| `{{SCHEDULE_LIST}}` | Inside `schedules.prompt`: the current task-name list (one `- name` line per task; an empty-roster note when none exist) |
| `{{USER_MEMORY_INDEX}}` | Inside the Memory prompts: the user scope's `MEMORY.md` index (at most 200 lines and 25,000 characters total) |
| `{{WORKSPACE_MEMORY_INDEX}}` | Inside `memory.workspace_prompt` only: the Workspace scope's `MEMORY.md` index (at most 200 lines and 25,000 characters total) |
| `{{WORKSPACE_MEMORY_DIR}}` | Inside `memory.workspace_prompt` only: absolute path of the current Workspace's Memory directory |
| `{{PLATFORM}}` | Runtime platform |
| `{{OS_VERSION}}` | Operating system version |
| `{{DATE}}` | Current date |
| `{{PROJECT_DIR}}` | App Data Dir: the PenguinHarness app data root (the Project directory) |
| `{{AGENT_ID}}` | Agent id |
| `{{CWD}}` | Workspace path |
| `{{PROVIDER}}` | Model provider group |
| `{{MODEL_ID}}` | Upstream model id |
| `{{SESSION_ID}}` | Session id |

**Section placeholders.** The Vault, Skills, Memory and Schedules sections share one pattern: a placeholder, a switch and an editable prompt. The template holds only the `{{VAULT}}` / `{{SKILLS}}` / `{{MEMORY}}` / `{{SCHEDULES}}` placeholder, the section text lives in the matching `*.prompt` key (edited on its settings tab), and turning `*.enabled` off empties the whole block. A template without one of these placeholders injects no such section; the matching settings tab offers to insert the placeholder explicitly, or to migrate a legacy template. The four section placeholders are expanded last, in a single pass at assembly time. Expanded text is never rescanned, so placeholder-looking text inside a memory index or a section prompt stays literal.

**App Data Dir.** `{{PROJECT_DIR}}` is shown to the model as the **App Data Dir**: PenguinHarness's application data root, which holds every agent's data files (`agents/<agent_id>/…`) and the Project-level data. It is deliberately not described as a project or task directory, so the model does not mistake it for the task's working directory (`CWD`).

**Windows paths.** On Windows, `{{PROJECT_DIR}}` and `{{CWD}}` are injected with forward slashes, like every other path core composes for the model (attachment lines, the goal-file line, truncated-output recovery paths). The model copies these spellings into JSON tool arguments and shell commands. Node's fs APIs and the package's (Git) Bash tool shell accept forward slashes, and they avoid JSON backslash-escaping mistakes.

**AGENTS.md.** `agent_state/AGENTS.md` is the developer-editable instruction file, injected through `{{AGENTS_MD}}` and empty by default. It is also the file an optimizer edits most; see [Self-Improvement](/self-improvement). Like the rest of the Agent State, `system_config.yaml` included, it is read whenever a model context opens: at Session creation, and again when a compaction opens the next context. An edit therefore takes effect at the next compaction of a running Session, not only in new Sessions, and never inside the running context. The `compaction` section is the exception; see [Compaction](/agent-loop).

**Legacy templates.** `system_config.yaml` is written at agent creation and never upgraded automatically. An agent created before the section placeholders carries hardcoded `# Vault` / `# Skills` section text with inline `{{VAULT_KEYS}}` / `{{SKILL_METADATA}}` in its template. Such templates keep working: the inline placeholders are still substituted and honor the section switches (an off switch substitutes an empty string). The matching tab reports the legacy template and offers one-click migration, which replaces the old default section text verbatim, in place, with the new placeholder and leaves the assembled prompt unchanged. If the section text was customized, verbatim migration does not match; the template is treated as missing the placeholder, with a one-click insert before `# Environment`.

## Memory

`agent_state/memory/` holds what the agent remembers between Sessions: user feedback, project decisions, working conventions and entry points into external systems, the things that cannot be re-derived from the Workspace or its code history. It is not context compaction, which preserves one Session's short-term state.

Memory has two scopes. Both belong to one agent and are never shared with another agent:

- **User scope** (`memory/user/`): what stays true wherever the agent works, such as who the user is, their standing preferences, and reference material not tied to one codebase. Every Session reads it, including one running in a temporary Workspace, which has no other place to write.
- **Workspace scope** (`memory/<workspace_memory_key>/`): facts about one Workspace. Sessions of the same agent in the same Workspace share it; different Workspaces keep their topic files apart.

```text
agent_state/memory/
├── user/                         # user scope (no marker: it stands for no path)
│   ├── MEMORY.md                 # this scope's index
│   └── prefers-pnpm.md
└── my-app-a81f32c4/              # one Workspace
    ├── .workspace                # the Workspace path this key stands for
    ├── MEMORY.md
    ├── testing-conventions.md
    ├── csv-tools.md
    └── csv-tools/                # optional: the scripts csv-tools.md keeps
        ├── dedupe.py
        └── lib/io.py
```

Each scope has its own `MEMORY.md` index, and different agents never share Memory, even in the same Workspace. Because Memory lives in Agent State, it travels with export, import and snapshots.

> [!WARNING]
> Every Project member who can reach the agent can read its Memory, scripts included. Keep credentials and sensitive personal data out of it.

To read or delete memories, or to ask the agent to edit them, use the **Memory** tab of the [agent settings](/agents).

### Workspace memory keys

A workspace memory key is `<safe-basename>-<8 hex of the real path's sha256>`.

- `user` is a reserved directory name. It is safe because every generated key has the form `<base>-<8 hex>` and so always contains a hyphen.
- Identity is the directory itself and has nothing to do with Git. Two symlinks to one directory resolve to one key, while moving or renaming a directory makes it a new Workspace; the old Memory stays on disk under the old key.
- A temporary Workspace, one PenguinHarness allocated under `agents/<agent_id>/workspaces/`, gets no Workspace scope at all, including when a subagent inherits it. A temporary Workspace is allocated per Session, so no later Session would ever run there to read it back. Such a Session still gets the user scope, which is where anything it learns belongs anyway.

### Topic files

Each topic file holds one fact or subject, not one file per Task, Session or date, and carries frontmatter:

```markdown
---
name: testing-conventions
description: the project's test environment and verification rules
updated_at: 2026-08-07
---

- Integration tests connect to a real database; no mock repositories.
```

These three fields are all the frontmatter there is. The directory says which scope a memory belongs to, so there is no `type` field; a `type:` line left in an earlier file is ignored as an unknown field.

The default Memory prompt tells the model what to save:

- who the user is and how they want the agent to work, with the reason
- goals, decisions and constraints that cannot be derived from the code
- pointers to external systems, documents and resources

It also names the moments that produce such a fact: a request made a second time, a correction that holds beyond the current task, a habit or practice stated more than once, or a reusable working detail the agent would otherwise ask for again. A repeat only makes a fact obvious; one clear statement of a standing preference is enough. When the agent cannot tell whether something is worth keeping, it asks in the conversation.

The prompt rules out:

- facts the code, config or Git history already states
- unconfirmed guesses
- transcript excerpts (asked to save one anyway, the agent saves the non-obvious part)

Anything else can be saved if the user wants it. For corrections and decisions, the model adds **Why:** and **How to apply:** lines. A memory that proves wrong is deleted together with its index line. Dates are written absolute (`YYYY-MM-DD`), because relative dates mean nothing to a later Session.

### Scripts

A memory can keep scripts: programs the agent would otherwise write again, such as a parser, a report generator or a checker. They sit in a folder named after the memory's file without `.md`, beside it: `csv-tools.md` keeps `csv-tools/`. The folder holds any number of files, in any language and with any extension, in subfolders if the scripts need them. A memory has no folder until the agent writes its first file there.

The default Memory prompt tells the model to:

- keep the files free of dependencies beyond their interpreter
- list the files in the memory's own body, each with what it does, how to run it and a relative link such as `[dedupe.py](csv-tools/dedupe.py)`, and never in `MEMORY.md`, which keeps one line per memory
- run a script with `exec_command`, by absolute path through its interpreter (`python3`, `node`, `bash` and so on), because the file tools write files without the execute bit
- delete the folder together with its memory
- read a script before running one it did not write in the current Session, and keep secrets in the vault, never in a file

Scripts have no tool of their own. A run is an ordinary `exec_command`, shown in the conversation like any other command, and the Session's sandbox, approval mode and command policy apply to it. Writing a script needs full access, as any write to Memory does: a confining [sandbox](/settings#sandbox) keeps Agent State read-only.

A script carries the trust of a Skill the agent wrote for itself. Every later Session of the agent may run it, and every Project member who can reach the agent can read it on the **Memory** tab, under the memory that keeps it. A folder with no memory of its name beside it belongs to no memory; the tab lists its files apart, under **Files without a memory**.

An agent created before scripts existed keeps its stored Memory prompt, which does not mention them, until a [kernel update](#kernel-updates) brings in the current one.

### Injection

Only the indexes reach the context, through the template's `{{MEMORY}}` placeholder. Each `MEMORY.md` lists its scope's memories one per line, as `- [Title](file.md) — hook` with links relative to the scope directory. The model updates the index together with the file, deletions included, so the two never disagree.

`{{MEMORY}}` expands to:

- `memory.prompt`: what Memory is for and how to save, then a `## User memory` section with its index (`{{USER_MEMORY_INDEX}}`).
- `memory.workspace_prompt`, only when the Session runs in a persistent Workspace: a `## Workspace memory` section with `{{WORKSPACE_MEMORY_INDEX}}`.

Both prompts are per-agent config, editable on the **Memory** tab, and organized by Markdown headings like the template's other sections. The `User Memory Dir` line is the literal pattern `<app_data_dir>/agents/<agent_id>/agent_state/memory/user`, which the model resolves from the Environment section. The `Workspace Memory Dir` line is rendered already resolved through `{{WORKSPACE_MEMORY_DIR}}`, because its final segment, the workspace memory key, is a path hash the model could not compose itself.

Limits:

- A blank index injects an explicit "nothing saved yet" note.
- Injection is capped at 200 lines per scope (one memory per line by convention), then at 25,000 characters total as a backstop for an index with a few enormous lines. Past a cap, a truncation note tells the model to open the full `MEMORY.md` itself. The file on disk is never touched.
- The default Memory prompt states the line cap and asks for index lines under about 150 characters, so the model keeps the index short before it reaches the caps. The character backstop exists only in code.
- The model reads topic bodies and the files they keep on demand.

The two halves are separate config keys because substitution has no conditionals. A temporary Workspace must never receive the Workspace section (its directory line and the rule for choosing a scope), so that half is simply not appended there. The harness only decides where Memory lives and keeps writes inside it. Deciding what is worth keeping, splitting topics and maintaining the indexes is the model's job, done with the ordinary file tools.

A template without `{{MEMORY}}` injects no Memory; an agent created before Memory shipped is one example. The **Memory** tab reports this and offers to insert the placeholder before `# Environment`, where the default template has it, as an explicit one-click action. Nothing is ever spliced in automatically. The assembled prompt is recorded in `session_meta`.

## Vault

`agent_state/.vault.toml` is the agent-level environment-variable vault: a hidden file written with mode 0600.

- Key names must match `^[A-Za-z_][A-Za-z0-9_]*$` (shell environment variable naming rules). Values are limited to 8,192 characters.
- Values are injected only into tool subprocess environments, and into an MCP server entry wherever it references a key as `${KEY}` (see [Vault references](/tools#vault-references)). They never enter the model context or the Trace.
- Only key names are shown in the system prompt. The template's `{{VAULT}}` placeholder expands to `vault.prompt`, which carries the `{{VAULT_KEYS}}` key-name list and is editable on the **Vault** tab. With `vault.enabled` off the block is empty: values are still injected into subprocesses, and the model just does not see the key names. A legacy template's inline `{{VAULT_KEYS}}` is still substituted under the same switch, and the tab offers one-click migration (see [System prompt placeholders](#system-prompt-placeholders)).
- A saved change reaches new Sessions at once and a running Session at its next compaction, like any other Agent State change. This is the same whether you save in the Web App, through the API or with the CLI.
- Manage it with `penguin config vault set/list/remove` or on the **Vault** tab.

## Schedules

Each file `agent_state/schedule/<name>.toml` describes one scheduled task, which sends a preset Prompt to the agent on a cadence. The file name is the task's identity. Scheduled tasks run only while the Web service (the server runtime) is running. Manage them on the **Schedules** tab of the agent settings or from the chat page; see [Scheduled tasks](/schedules).

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `prompt` | string | Required | The Prompt sent on each trigger |
| `enabled` | boolean | `false` | Whether the task fires |
| `start_at` | datetime (ISO 8601) | Required | First trigger time |
| `period` | string | Omitted: a one-shot task | Cadence such as `30m` / `12h` / `7d`; minimum 5 minutes |
| `end_at` | datetime (ISO 8601) | — | End time; must be later than `start_at` |
| `session_id` | string | — | Binds the task to an existing Session; mutually exclusive with the three fields below |
| `workspace` | string | — | Workspace for new-Session mode |
| `provider` / `model_id` | string pair | The Project's default model | Paired model reference for new-Session mode |

Write both `provider` and `model_id`, or neither. A lone `model_id` is rejected; with neither, the Project's default model is used.

A task that can never fire again — a one-shot task that has fired or was missed, or a task past `end_at` — is moved, unchanged, into `agent_state/schedule/expired/` by the scheduler; see [Finished tasks are archived](/schedules#finished-tasks-are-archived).

```toml
prompt = "Check yesterday's builds and summarize the failures"
enabled = true
start_at = 2026-08-01T09:00:00Z
period = "12h"
```

The template's `{{SCHEDULES}}` placeholder expands to `schedules.prompt`. It teaches the model to manage these TOML files with its own file tools: the directory, the field rules, the automatic pickup within about 30 seconds, and the rules against duplicates. It ends with the current task-name list through `{{SCHEDULE_LIST}}`. The prompt is editable on the **Schedules** tab. With `schedules.enabled` off the block is empty: the server still fires tasks on schedule, and the model just is not taught the task system. An agent created before this mechanism has no such placeholder in its template, and the tab offers a one-click insert.

## Design principle

An agent's behavior lives entirely in editable files on disk: prompts, Skills and configuration are data, not code. That is what lets agents improve agents: an optimizer edits exactly the files you edit by hand. See [Self-Improvement](/self-improvement) and the [CLI Reference](/cli).
