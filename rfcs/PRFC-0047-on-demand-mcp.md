# PRFC-0047 On-Demand MCP Discovery and Execution via CLI and CodeMode

[中文版](PRFC-0047-on-demand-mcp.zh.md)

- Feature Name: `on-demand-mcp`
- Start Date: 2026-12-02
- Category: Harness / Agent
- Related: [PRFC-0009](./PRFC-0009-sandbox.md) "Agent Sandbox", [PRFC-0015](./PRFC-0015-agent-state.md) "Agent State", [PRFC-0018](./PRFC-0018-amsp.md) "AMSP and Agent API", [PRFC-0022](./PRFC-0022-rfc-invariant.md) "RFC Invariant", [PRFC-0024](./PRFC-0024-cli-modules.md) "CLI Modules", [PRFC-0044](./PRFC-0044-codemode.md) "Session tool orchestration with CodeMode"

## Summary
[summary]: #summary

This RFC decouples [Model Context Protocol](https://modelcontextprotocol.io/specification/) (MCP) servers from the static model-facing tool list. Entries in `tools.mcpServers[]` support an optional `exposure` mode (`"on-demand"` or `"direct"`) and an optional literal single-line `description`. Under `"on-demand"`, MCP tool schemas are omitted from the LLM request's `tools` array and `tool_list_ready`, on-demand servers are never handshaked at context shard open (they connect in the background or on first use and may be stopped when idle), and connecting, reconnecting, or refreshing an on-demand MCP server mid-Session never alters the active context shard's prompt-cache prefix. An omitted `exposure` always means `"direct"`, so existing and hand-written configurations behave exactly as before; every entry the product creates (the Web App, plugin installation, the `penguin` CLI, and the Agent configuration API) is written with an explicit `exposure: "on-demand"`, which makes on-demand the default for everything the product creates.

Instead of adding a JSON search or wrapper tool to the default built-in set, PenguinHarness exposes on-demand MCP servers through a shard-frozen summary in `# Environment` and the `penguin mcp` CLI inside `exec_command`, which handles shell-piped discovery, schema inspection, tool calls, and resource reads. The CLI is the self-sufficient entry point: it works with `codemode` off, and nothing in this RFC waits on another proposal. The proposed `codemode` ([PRFC-0044](./PRFC-0044-codemode.md#summary)) is a second consumer that joins once PRFC-0044 admits MCP tools to its script catalog; it then shares the same `McpToolProvider`, catalog, search scorer, approval path, and **one MCP call result contract** with the CLI. Both paths keep MCP transport construction and `${KEY}` substitution inside the Session host, evaluate permissions in the originating Session's `Environment`, require an independent human-principal credential on approval routes, and enforce fail-closed Session hooks and approvals while introducing zero new default built-in tools and zero new [AMSP](./PRFC-0018-amsp.md#amsp) record types.

## Motivation
[motivation]: #motivation

### Eager flat MCP injection erodes minimal-harness economics

PenguinHarness keeps its core built-in surface small: file reads and edits, shell execution, and subagent delegation, plus optional `codemode` when enabled. Today, `Environment.listTools()` resolves when a context shard opens and snapshots every discovered tool from every configured MCP server (`mcp__<server>__<tool>`) into that shard's `GenerativeModel` `tools` array.

Connecting multi-server MCP setups (such as repository hosting, browser or database automation, and issue tracking) creates three distinct costs:

1. **Permanent context-window occupancy and prefix cost.** Multi-server setups commonly register dozens of verbose JSON input schemas totaling tens of thousands of tokens. Those schemas occupy context-window headroom and cached-input budget on every turn—even on local coding turns that never touch MCP—pay full uncached input price whenever the prefix misses upstream caches (cold starts, TTL expiry, or tool-list changes), and dilute model tool-selection accuracy as flat menus grow.
2. **First-open handshake stalls.** Because `Environment.listTools()` must settle before Turn 1 of a context shard can start, a slow `stdio` subprocess boot or remote HTTP/SSE handshake (and any paginated SDK `tools/list` requests) delays first-token latency at context open.
3. **Cache stability vs. mid-shard recovery rigidity.** Upstream providers serve a cached prefix only while `tools`, `systemPrompt`, and prior messages stay byte-identical from the front. Mutating `tools` mid-shard to load deferred schemas invalidates the cached prefix on gateways without native server-side tool search; keeping `tools` frozen for the whole shard preserves cache hits, but prevents a crashed or disconnected MCP server from reconnecting and refreshing its catalog until compaction opens a new shard.

### Why neither raw shell execution nor a JSON wrapper tool suffices

Two common industry responses each address part of the problem while breaking a PenguinHarness boundary:

- **Adding built-in `mcp_search` / `mcp_call` JSON wrapper tools** removes upfront schemas from Turn 1, but permanently expands every Agent's default built-in tool menu and either exposes only lossy clipped/raw payloads in `tool_call_output` history or must invent a custom projection, paging, and spill DSL duplicating standard Unix tools and JavaScript.
- **Spawning raw MCP servers directly inside `bash`** lets the model filter outputs with `jq` or `python3`, but breaks security and governance boundaries: reconstructing MCP transports in shell would require reading protected configuration files (`system_config.yaml`, `agent_state/.vault.toml`) or placing resolved HTTP headers and `stdio` arguments onto command lines, bypasses per-server `permission` (`"auto"`, `"r"`, `"rw"`), `pre_tool_use` / `post_tool_use` hooks, and human `ApprovalRegistry` gates, skips `McpToolProvider` error redaction, and pays cold-start latency on every `stdio` invocation.

Routing a built-in `penguin mcp` CLI command through one Session host bridge combines warm persistent connections, host-owned transport credentials, originating-Session approvals, and shell-level output filtering (`| jq`, `| rg`). The same bridge later serves single-turn JS orchestration in the proposed `codemode` ([PRFC-0044](./PRFC-0044-codemode.md#guide-level-explanation)) without a second MCP integration.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Exposure modes and prompt surface

Each entry in `agent_state/system_config.yaml` under `tools.mcpServers[]` configures how its capabilities reach the model:

```yaml
tools:
  mcpServers:
    - name: github
      config:
        url: https://api.githubcopilot.com/mcp/
        headers:
          Authorization: Bearer ${GITHUB_MCP_TOKEN}
        description: GitHub issues, pull requests, and repository contents
        exposure: on-demand
        permission: auto
    - name: local-sqlite
      config:
        command: mcp-server-sqlite
        args: ["--db-path", "./app.db"]
        exposure: direct
        permission: r
```

Per the [MCP Tools specification](https://modelcontextprotocol.io/specification/), tool annotations such as `readOnlyHint` are untrusted unless the server itself is trusted. Setting `permission: "auto"` (or omitting `permission`) expresses an operator decision to trust that server's `readOnlyHint` classification (defaulting unannotated tools to `"rw"`); for untrusted servers, operators should set `permission: "rw"` explicitly so every tool and resource read requires write-level approval under `read-only` mode.

| Effective `exposure` | `UniConfig.tools` & `tool_list_ready` | Connection timing | `# Environment` summary |
| --- | --- | --- | --- |
| `"on-demand"` (written explicitly by every product writer that creates an entry) | Excluded (zero static tool schemas) | Never at shard open; background connect at Session start or lazy single-flight on first use; idle `stdio` servers may be stopped and restarted on next use | Listed at shard open when a reachable entry point exists |
| `"direct"` (also what an omitted `exposure` means) | Included as `mcp__<server>__<tool>` | Connected before context shard opens (`mcp_connect_begin` / `mcp_connect_end`); tool list frozen for the shard | Omitted (schemas are already in `tools`) |

At context shard open, the host determines which on-demand entry points are **effectively reachable** in this Session:

- **CLI entry point reachable**: `exec_command` is enabled in `tools.builtin`, the host provides the `penguin` CLI `PATH` shim and active Session bridge, and the Session's [Agent Sandbox](./PRFC-0009-sandbox.md#what-gets-confined) policy permits command subprocesses to reach that local bridge. This entry point is sufficient on its own and does not require `codemode`.
- **CodeMode entry point reachable**: `codemode.mode` is `"on"` ([PRFC-0044](./PRFC-0044-codemode.md#enabling-codemode-in-a-session)) **and** PRFC-0044 admits MCP tools to its script catalog. PRFC-0044's first version admits only `read_file`, `edit_file`, and `write_file` to that catalog and keeps MCP tools out until their effects have a reviewable description, and `codemode.mode` defaults to `"off"`; until both conditions hold, CodeMode is not an on-demand MCP entry point.

When at least one valid `"on-demand"` server is configured and at least one entry point is reachable, prompt assembly appends a literal, shard-frozen summary block to `# Environment` after template placeholder expansion:

```markdown
- MCP Servers (on-demand):
  - github: GitHub issues, pull requests, and repository contents
  Discovery & execution: run `penguin mcp search <query>`, `penguin mcp schema <server> <tool>`, `penguin mcp call <server> <tool> '<json>'`, `penguin mcp resources`, or `penguin mcp read-resource <server> <uri>`.
```

The guidance names only the entry points actually reachable in that shard. Once the CodeMode entry point is reachable, the guidance line also names its discovery helpers (`searchTools`, `describeTool`, `tools["mcp__<server>__<tool>"]`); a CodeMode-only Session (for example when `exec_command` is disabled or confined under `network: none` without a mounted local IPC socket) then omits `penguin mcp` commands and the CLI-only resource subcommands, and uses a CodeMode overflow note instead of `(run penguin mcp servers)`. When no entry point is reachable, `# Environment` stays unchanged and configuration resolution emits a warning naming the unreachable `"on-demand"` servers.

### Dual execution entry points

#### 1. Shell CLI (`penguin mcp` inside `exec_command`)

When the CLI entry point is reachable, the `penguin` shim at the front of `PATH` provides the `penguin mcp` command group ([PRFC-0024](./PRFC-0024-cli-modules.md#guide-level-explanation)):

```bash
set -o pipefail

# Inspect configured MCP servers and their current connection status (non-blocking by default)
penguin mcp servers

# Search tools on a specific server (connects only github on demand)
penguin mcp search "pull_request" --server github

# Inspect the exact JSON inputSchema and effective permission of one tool
penguin mcp schema github list_pull_requests

# Call the tool and filter a large JSON response in shell; pipefail propagates non-zero pipeline failure
penguin mcp call github list_pull_requests '{"owner":"Prism-Shadow","repo":"penguin-harness","state":"open"}' \
  | jq '[.[] | {number, title, author: .user.login}]'

# Discover and read MCP resources without extra built-in tools
penguin mcp resources --server github
penguin mcp read-resource github "repo://Prism-Shadow/penguin-harness/contents/README.md"
```

Because `penguin mcp call` writes clean output to `stdout` and diagnostics to `stderr`, the model can chain `search`, `schema`, and `call | jq` inside shell pipelines while `set -o pipefail` ensures the pipeline exits non-zero whenever `penguin mcp` or `jq` fails (returning the rightmost failing stage's status).

#### 2. Scripted orchestration (`codemode`)

This entry point is reachable only after PRFC-0044 admits MCP tools to its script catalog (see [Composition with proposed CodeMode](#composition-with-proposed-codemode)). From then on, when a workflow requires pagination, fan-out across items returned by an earlier call, or structured joins, the model can orchestrate `"on-demand"` MCP tools in one turn through `codemode` ([PRFC-0044](./PRFC-0044-codemode.md#guide-level-explanation)). Each call returns the same value `penguin mcp call --json` prints (see [One MCP call result contract](#one-mcp-call-result-contract)), and a result flagged `isError` rejects the call:

```js
const parsePayload = (result) => {
  if (result.structuredContent !== undefined) return result.structuredContent;
  const text = result.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return JSON.parse(text);
};

const openPrs = parsePayload(
  await tools["mcp__github__list_pull_requests"]({
    owner: "Prism-Shadow",
    repo: "penguin-harness",
    state: "open",
  }),
);
if (
  !Array.isArray(openPrs) ||
  !openPrs.every((pr) => typeof pr?.number === "number" && typeof pr?.title === "string")
) {
  throw new Error("Expected pull request objects with number and title");
}

const checks = await Promise.all(
  openPrs.slice(0, 10).map(async (pr) => {
    const status = parsePayload(
      await tools["mcp__github__pull_request_read"]({
        method: "get_status",
        owner: "Prism-Shadow",
        repo: "penguin-harness",
        pullNumber: pr.number,
      }),
    );
    if (typeof status?.state !== "string") {
      return { number: pr.number, title: pr.title, outcome: "unknown_status" };
    }
    return status.state === "failure"
      ? { number: pr.number, title: pr.title, outcome: "failure" }
      : null;
  }),
);
return checks.filter(Boolean);
```

Both entry points share the live `McpToolProvider` in the Session host: a server connected by `penguin mcp` is already warm for `codemode`, both see the same catalog and search ranking, both return the same result value, and both enforce the same originating-Session permissions and human approvals.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Configuration resolution, public metadata, and naming rules

Configuration parsing splits each `tools.mcpServers[]` entry once into **public display/exposure metadata** (`exposure`, `description`) and **transport configuration** (`transport`, `command`, `args`, `env`, `cwd`, `url`, `headers`, `oauth`, `connectTimeoutMs`, `timeoutMs`, `maxOutputLength`, `permission`) before any Vault, setup, probing, or plugin substitution pass runs:

- `exposure`: `"on-demand"` or `"direct"`. Invalid values warn and skip the entry. An omitted `exposure` means `"direct"`, in every file and on every host; the product's writers make on-demand the default by writing `exposure: "on-demand"` into each entry they create (see [Compatibility, open-shard resumption, and plugin updates](#compatibility-open-shard-resumption-and-plugin-updates)).
- `description`: optional literal display string. Because display metadata is separated up front, `description` and `exposure` are **never** passed through `collectVaultRefs`, `substituteVaultRefs`, `agent-state` setup/missing-key inspection, or plugin `${PLUGIN_ROOT}` installation expansion: a `${KEY}` or `${PLUGIN_ROOT}` sequence inside `description` stays literal text (preventing secret or host-path disclosure in `systemPrompt` and `session_meta.system_prompt`, and never marking a server `needs_setup`). Validation rejects non-strings with a warning, strips ASCII/Unicode control characters, collapses whitespace runs (including newlines) into single spaces, and truncates past 160 characters with `…`.

Prompt assembly appends the `# Environment` on-demand roster **literally after** `assembleSystemPrompt` finishes template and section-placeholder (`{{VAULT}}`, `{{SKILLS}}`, `{{MEMORY}}`, `{{SCHEDULES}}`) expansion, capped at 32 servers and 2,000 characters in configuration order with the entry-point-appropriate overflow line (`(+N more configured; run penguin mcp servers)` or `(+N more configured; inspect ALL_TOOLS or searchTools("") in codemode for available tools)`).

**Structured identity, shard-immutable aliases, and shared execution kernel:**

- **Internal operation identity.** Inside `McpToolProvider`, the Session host bridge, and the shared `Environment` execution kernel, every MCP operation is addressed by its unambiguous tuple `{ server, kind: "tool" | "resource_read", remoteName }` (`remoteName` is the MCP tool `name` or resource `uri`), never reparsed by splitting a flat string on `"__"`.
- **Shard-reserved exported tool aliases.** Once an exported alias `mcp__<server>__<tool>` is bound in an active context shard—first `"direct"` aliases at shard open in server configuration order, then `"on-demand"` aliases as servers are discovered—that alias-to-`{ server, kind: "tool", remoteName }` binding is **reserved and persisted in `<sessionId>.mcp.jsonl` for the remainder of the shard**. If an earlier-configured cold `"on-demand"` server connects later and advertises a tool that maps to an already-reserved `mcp__*` alias, it logs a collision warning and skips the flat alias rather than rebinding a published name mid-shard; the losing tool remains unambiguously callable via `penguin mcp call <server> <tool>`.
- **Exposure-specific name validation.**
  - **`"direct"` servers** validate `mcp__<server>__<tool>` against both `McpToolProvider`'s baseline syntax check (`^[a-zA-Z0-9_-]{1,128}$`) and the active model/provider adapter's function-name length ceiling at context open (for example 64 characters on OpenAI Chat Completions), skipping non-conforming direct tools with a warning while keeping them reachable through on-demand bridge calls when an entry point is enabled.
  - **`"on-demand"` servers** never enter `UniConfig.tools`; any non-empty `tool.name` free of whitespace and control characters is admitted.
- **One shared internal `Environment` executor with caller-surface gating.** Direct model calls (`Environment.executeTool`), `penguin mcp`, and `codemode` ([PRFC-0044](./PRFC-0044-codemode.md#4-approval-and-cancellation-of-nested-calls)) all route approved operations through **one internal host executor** on `Environment` parameterized by caller surface (`"direct"`, `"cli"`, or `"codemode"`). Surface eligibility runs *before* any lazy connection: `"direct"` accepts only enabled built-ins and `"direct"` MCP tools (rejecting `"on-demand"` names with `mcp_not_directly_exposed` without connecting), `"cli"` requires an active foreground `exec_command`, and `"codemode"` requires an active `codemode` execution.
- **Resource-read approval namespace.** Resource reads use the reserved approval identifier `mcp_resource__<server>` with validated arguments `{ server, uri }`. Because MCP tool aliases exclusively start with `mcp__` and server names are unique, `mcp_resource__<server>` never collides with built-in tools or any MCP tool named `read_resource`.

### The session host bridge

`penguin mcp` registers as a built-in CLI command group (`key: "mcp"`) under [PRFC-0024](./PRFC-0024-cli-modules.md#the-contract-in-the-core-plugin-package) with bilingual help (`en` and `zh`). `penguin mcp --help` works standalone; all operational subcommands require a live call-bound Session bridge.

- **Call-bound authentication, detachment revocation, and ancestry.** For each `exec_command` invocation when the CLI entry point is reachable, `CommandSessionManager` injects a short-lived capability token bound to `(projectId, agentId, sessionId, runId, enclosingToolCallId)` plus any enclosing `codemode` `execution_id` ancestry alongside the local bridge endpoint. A general `PENGUIN_API_TOKEN`, caller-supplied IDs, or environment variables from another Session cannot authorize bridge calls. Bridge admission verifies that:
  1. `exec_command` remains enabled in the Session's effective `tools.builtin`;
  2. the Session is in an active non-compacting run (`mcp_compaction_active` refuses calls during compaction); and
  3. `enclosingToolCallId` is **still actively in-flight in the foreground** — the token is revoked immediately when `exec_command` finishes, aborts, times out, **or detaches/yields as a background `process_id`** (`mcp_call_detached` / `mcp_no_active_run`, exit `1`), so backgrounded processes cannot invoke MCP tools or raise orphan approvals after a turn closes. While one or more inner `penguin mcp` calls of `enclosingToolCallId` are suspended **solely awaiting human approval**, `exec_command` pauses its automatic foreground `yieldMs` background-yield timer and command timeout (matching [PRFC-0044](./PRFC-0044-codemode.md#2-sandbox-async-calls-and-execution-budgets)); explicit user detach or user abort still fires immediately and cancels those pending approvals.
  If `exec_command` was spawned from inside a `codemode` script, each `penguin mcp` call inherits that `execution_id` ancestry and counts toward that `codemode` execution's tool-bridge call and concurrency budgets without re-entering the QuickJS worker pool.
- **Credential boundaries and final-stage redaction.** `penguin mcp` never reads `system_config.yaml`, `.project_config.toml`, or `agent_state/.vault.toml`, and never constructs MCP transports or resolves `${KEY}` references in the CLI process. Under PenguinHarness's existing runtime contracts, `exec_command` subprocesses continue to receive the Agent's shell Vault environment variables and host-spawned `stdio` MCP servers receive their explicitly configured resolved `args` and `env`, whereas `codemode` QuickJS workers run with an empty environment. What the Session host bridge guarantees is that MCP transport configurations stay inside `McpToolProvider`, and every output, error, schema, and sidecar record leaving the executor undergoes `redactVaultValues` (`vaultKeys` values of length >= 6 characters in raw, URL percent-encoded, and JSON-escaped forms) **as the final step after post-execution hooks**.
- **OAuth sign-in is out of scope.** How an operator signs in to an OAuth-protected MCP server, and how those tokens are stored and refreshed, is specified separately in PRFC-0048 (MCP OAuth sign-in). This RFC relies on one property of it: an on-demand call receives its credentials host-side, injected by `McpToolProvider` at call time, and those credentials are never exposed to the `exec_command` subprocess or a script sandbox. A server that still needs sign-in reports `sign_in_required` and is not connected.
- **Live sandbox re-evaluation and socket-level loopback enforcement ([PRFC-0009](./PRFC-0009-sandbox.md#what-gets-confined)).**
  1. *Local CLI-to-host IPC*: under `network: none` without a mounted local IPC socket reachable from the confined command namespace, `penguin mcp` is omitted from `# Environment` and fails closed with `mcp_bridge_unreachable` (exit `1`), while in-process `codemode({ code })` remains usable when enabled.
  2. *Dynamic policy re-check and MCP server egress*: because a Session's `SandboxPolicy` can be tightened between turns, `McpToolProvider` re-evaluates the effective root Session policy before **every** discovery, dispatch, and warm-connection reuse, immediately closing and retiring any live `stdio`, `http`, or `sse` connection whose launch policy is wider than the current Session policy. Across **all** entry points (`"direct"`, `penguin mcp`, and `codemode`), `network: none` refuses `http`/`sse` MCP servers (`mcp_network_denied` on the bridge; mapped to closed AMSP `error_code: "connect_failed"` with a redacted policy message in `mcp_connect_end.results` for `"direct"` servers), and `network: local` enforces loopback **at the HTTP client socket connector and redirect layer** with proxy bypass (verifying the actual connected IP address on initial handshakes, redirects, follow-up POSTs, and SSE reconnects rather than trusting pre-`fetch` DNS checks). `read-resource` sends `<uri>` strictly as an MCP `resources/read` parameter to the named pre-configured server and never performs arbitrary host URL fetches.

### CLI subcommands, payloads, and exit codes

| Subcommand | Connection scope | Output contract |
| --- | --- | --- |
| `penguin mcp servers [--connect] [--json]` | Non-connecting by default; `--connect` connects pending connectable servers | Config-order list of `{ server, exposure, transport, status, description?, tools?, resources?, error_code?, error_message? }` (`status`: `connected`, `pending`, `needs_setup`, `sign_in_required`, `unavailable`) |
| `penguin mcp search [query] [--server <name>] [--limit <n>] [--json]` | Only `<name>` when `--server` is set; otherwise bounded parallel connect of pending connectable servers | Ranked matches (`--limit` default `20`, max `100`): `<server> <tool> [<permission>] — <description>` or JSON array `{ server, tool, alias?, permission, description }`. Unavailable non-targeted servers emit a redacted warning on `stderr` while returning partial results from healthy servers |
| `penguin mcp schema <server> <tool> [--json]` | Only `<server>` | Prints `{ server, tool, alias?, permission, description, inputSchema, outputSchema? }` (formatted JSON). Unknown `<tool>` exits `1` and suggests closest matches on `<server>` |
| `penguin mcp call <server> <tool> [json] [--stdin] [--json]` | Only `<server>` | Executes `{ server, kind: "tool", remoteName: tool }` after approval. `--json` writes the [call result](#one-mcp-call-result-contract); the default writes a text rendering derived from it |
| `penguin mcp resources [--server <name>] [--json]` | Only `<name>` when `--server` is set; otherwise bounded parallel connect of pending connectable servers | Lists static resources and URI templates from servers advertising the MCP `resources` capability (partial results + `stderr` warnings if unrelated servers fail); servers without `resources` capability yield zero entries without error |
| `penguin mcp read-resource <server> <uri> [--json]` | Only `<server>` | Executes `{ server, kind: "resource_read", remoteName: uri }` after approval. Default writes text resource contents to `stdout` and placeholders for binary blobs; `--json` writes structured resource contents |

**Search ranking.** `penguin mcp search` and `codemode`'s `searchTools(query)` share one deterministic scorer over `{ server, tool, title, description }`: identifiers split on `_`, `-`, `.`, whitespace, and `camelCase` boundaries; exact tool/server matches rank ahead of prefix and substring matches, followed by BM25 token score, breaking ties by server configuration order and then tool discovery order.

**Input validation, timeouts, unified post-hook projection, and output limits.**

- Both positional `<json>` and `--stdin` arguments are validated in the CLI and **re-validated on the host before admission**: `--stdin` counts UTF-8 bytes as chunks arrive, and any argument payload exceeding **512 KiB (524,288 UTF-8 bytes)**, conflicting input flags, malformed JSON, or non-object JSON roots fails before admission (CLI exit `2`).
- Each remote MCP call runs under the server entry's configured `timeoutMs` (or `Environment`'s 120-second default tool timeout when unset).
- One approved remote execution produces one raw `CallToolResult` or `ReadResourceResult`, runs fail-closed `post_tool_use` hooks ([PRFC-0044](./PRFC-0044-codemode.md#4-approval-and-cancellation-of-nested-calls)) to build **one canonical post-hook result**, and **then** runs `redactVaultValues` and size checks across every derived projection (`stdout` text, `--json` envelope, `codemode` return value, and `.mcp.jsonl` / `.codemode` sidecar previews, including recorded resource `uri`s). If a `post_tool_use` hook replaces output without supplying a structured/block projection, **all** superseded raw `content[]`, resource `contents[]`, and `structuredContent` fields are discarded and replaced solely by the hook's approved text block so neither `--json` nor `codemode` mixed-block results can disclose suppressed content.
- **Character and byte output limits**: if the server entry explicitly sets `config.maxOutputLength`, rendered text is bounded to `config.maxOutputLength` **UTF-16 code units** (matching `Environment`'s JavaScript string-length accounting), **and** every serialized bridge response (CLI and `codemode` alike) is additionally capped by a hard ceiling of **2 MiB (2,097,152 UTF-8 bytes)** so an explicit `maxOutputLength` can never exceed `PRFC-0044`'s 2 MiB worker bridge limit (defaulting to the 2 MiB UTF-8 ceiling when `config.maxOutputLength` is unset, while outer `exec_command` and `codemode` enforce model-context truncation and scratchpad capture). If a `post_tool_use` hook fails or a response exceeds its cap *after* remote dispatch, the executor fails closed (exit `1`, `mcp_post_hook_failed` or `mcp_result_too_large`) and notes in diagnostics that the remote MCP operation already ran and external side effects may have occurred.

**Exit codes.** `0` indicates completed execution (the result is not flagged `isError`); `1` indicates a result flagged `isError` (the result is still written to `stdout`) or a runtime, transport, lookup, cancellation, post-hook, size-cap, or approval failure (writing a redacted diagnostic with stable code to `stderr` and leaving `stdout` empty unless `--json` error output is requested); `2` indicates CLI usage or pre-admission validation failure.

### One MCP call result contract

`penguin mcp call --json` and a `codemode` MCP call return **the same result value**, built once by the host executor from the canonical post-hook result. Its properties, not its field list, are what this RFC fixes:

- **Structured content first.** When the server returned `structuredContent`, it is the primary value and callers read it without parsing text. It is passed through as returned.
- **`isError` is failure.** A result the server flags `isError` is a failed call on every entry point: the CLI exits `1` and still writes the result, and `codemode` rejects the call with an error that carries the same result. Neither entry point turns it into a successful value.
- **Content blocks keep their structure.** The server's `content[]` is preserved block for block, in order, with each block's type and metadata (annotations, `mimeType`, resource `uri`, resource-link fields). Binary payloads (image, audio, and blob resource bytes) are stripped and replaced by their metadata plus a byte count, so a caller can tell a binary block was there without receiving the bytes. The CLI's default text rendering is derived from these blocks; nothing is derived the other way round.
- **One size limit with a stated overflow.** Text inside the result is bounded by the server's `maxOutputLength` when set, with truncation marked in the block it applies to; the serialized result as a whole is bounded by the hard ceiling above, and a result over that ceiling fails closed with `mcp_result_too_large` rather than being cut at an arbitrary byte. Both limits apply identically to the CLI and `codemode`.

PRFC-0044's current MCP result projection joins all-text `content[]` into one string, and `pi` returns the full MCP `CallToolResult`. This contract takes the `pi` side on structure: a joined string loses block boundaries, the order of text relative to images and resource links, and per-block annotations, and none of that can be recovered afterwards, whereas a joined string can always be produced from the blocks. It differs from passing `CallToolResult` through untouched only in stripping binary bytes, which neither a shell pipe nor a script sandbox can use and which would otherwise dominate the size limit. When PRFC-0044 admits MCP tools to its catalog, its MCP projection adopts this contract so the two entry points cannot drift.

### Approval isolation, subagent authority, and client responder lifecycle

Every `penguin mcp call` and `penguin mcp read-resource` invocation traverses the shared `Environment` security gate before `McpToolProvider` dispatches the remote request:

1. **Subprocess credential isolation from approval routes.** Hosted command subprocesses may receive a subprocess-scoped `PENGUIN_API_TOKEN` for ordinary CLI read/session operations, but subprocess credentials must **never** be able to self-approve pending tool calls or relax Session security settings. Both approval decision routes (`POST /api/sessions/:sessionId/approvals/:toolCallId` for signed-in Web/management clients and `POST /api/amsp/v1/sessions/:sessionId/approvals/:toolCallId` for external AMSP API callers) and `PATCH` operations that relax a Session's `approvalMode` or `SandboxPolicy` require an **independent human or external driving-client credential** never injected into `controlEnv` (refusing subprocess-authenticated tokens with `403 approval_requires_human_principal`).
2. **Originating-Environment permission, Project policy precedence, fail-closed `pre_tool_use`, and root-unique approval IDs.** Effective permission (`"r"` or `"rw"`) is resolved in the **originating Session's `Environment`** (under the operator's configured `permission` or `"auto"` `readOnlyHint` rule for `call` and `"r"` / override for `read-resource`) and carried on `ApprovalContext` so a parent Session's approval handler never re-classifies a subagent's `"rw"` server as `"r"` by name lookup. Execution-time `pre_tool_use` hooks run fail-closed (a throwing or invalid hook denies execution rather than falling through as "no opinion"), and a hook's `"allow"` can never override a Project `[command_policy]` `"ask"` or `"deny"`—whether `codemode` is enabled or disabled ([PRFC-0044](./PRFC-0044-codemode.md#4-approval-and-cancellation-of-nested-calls)). Because sibling subagent Sessions share their root Session's `ApprovalRegistry`, each inner call allocates its `tool_call_id` from a **root-Session-scoped allocator** (unique across the owning `ApprovalRegistry` and entire subagent tree), binds approval and dispatch to the validated `{ server, kind, remoteName, arguments, configGeneration }` snapshot, and surfaces `(server, kind, remoteName)` on the pending approval metadata so the human approver sees the exact target even when a flat alias collided elsewhere.
3. **Client-appropriate approval routes, live responder tracking, and scoped cancellation.**
   - External AMSP runs (`client === "api"`) advertise nested-approval capability when starting the run, keep `GET /api/amsp/v1/sessions/:sessionId/approvals?wait=…` open across the active outer `exec_command` / `codemode` span (from `model_msg` `tool_call` and `partial_tool_call_output` `start` through `tool_call_output` or non-completed `request_end`), and answer via `POST /api/amsp/v1/sessions/:sessionId/approvals/:toolCallId`.
   - Signed-in Web and interactive management Sessions receive nested `approval_request` events over `GET /api/sessions/:sessionId/stream` (and `GET /api/sessions/:sessionId/approvals`) and answer via `POST /api/sessions/:sessionId/approvals/:toolCallId`.
   - The host tracks live driving-responder availability: unattended Sessions (`client = "org"`), legacy AMSP clients without nested-approval capability, or runs whose driving responder disconnects while an inner approval is pending immediately reject with `approval_unavailable` (exit `1`), even if passive observers remain attached.
   - If an individual `penguin mcp` CLI connection disconnects or receives `SIGINT`, the host cancels **only that CLI invocation's** pending approval and in-flight MCP call while leaving concurrent sibling calls under the same `exec_command` intact; when the enclosing `exec_command` itself ends, aborts, times out, or detaches, all inner calls under `enclosingToolCallId` are cancelled together.

### Composition with proposed CodeMode

This RFC does not depend on CodeMode. [PRFC-0044](./PRFC-0044-codemode.md#3-tool-catalog-and-structured-results) is opt-in (`codemode.mode` defaults to `"off"`), and its first version limits the script catalog to `read_file`, `edit_file`, and `write_file`: shell, subagent, and MCP tools join only once their effects have a reviewable description. On-demand MCP is therefore complete with the CLI alone. PRFC-0044 lists deferred MCP exposure, an automatic MCP enable threshold, and a separate bounded MCP server prompt section as future possibilities; `"on-demand"` exposure is the shape this RFC gives that deferral, so CodeMode can adopt it rather than define a second one.

Once PRFC-0044 admits MCP tools, CodeMode becomes a second consumer of the same machinery rather than a second MCP integration. Both entry points then share one `McpToolProvider`, one catalog, one lexical search scorer, one [call result contract](#one-mcp-call-result-contract), and one internal `Environment` execution kernel with its approvals. The rules below bind CodeMode from that point on:

- **Cache-immutable `codemode` tool schema.** At context shard open, `codemode`'s static `ToolDefinition` in `UniConfig.tools` inlines `.d.ts` declarations only from script-eligible built-ins and `"direct"` MCP tools (marking uninlined namespaces `(tools not listed)`), never awaiting `"on-demand"` MCP connections at Turn 1 and never rewriting `codemode`'s static description after `"on-demand"` servers connect. Neither this builder nor any other catalog builder connects an `"on-demand"` server merely to produce a static description.
- **Bounded catalog warming and retryable unsettled servers.** Sessions without `"on-demand"` MCP servers—or Sessions whose connectable `"on-demand"` servers already settled via `penguin mcp` or an earlier `codemode` run—build the QuickJS prelude immediately with zero connect wait. Whenever a `codemode` execution starts while connectable `"on-demand"` servers remain `pending` (including servers left unsettled because an earlier 30-second discovery pass hit its wall-clock ceiling), `McpToolProvider` runs a bounded discovery pass for those still-`pending` servers before populating the QuickJS prelude, avoiding unsound JS source heuristics so arbitrary dynamic access (`const bag = tools; bag[input.id]`, `Object.keys(tools)`, `ALL_TOOLS`, `searchTools`, `describeTool`) sees a consistent catalog. Resource-only MCP servers (declaring `resources` without `tools`) contribute zero entries to `ALL_TOOLS` without error; disabled tools, direct-only tools, `codemode` itself, and `run_subagent` / `input_subagent` at the subagent depth limit stay excluded.

### Connection lifecycle, discovery bounds, and trace semantics

- **Connection timing.** Shard open never handshakes an `"on-demand"` server and never waits on one: the static prompt and `UniConfig.tools` are built from configuration alone. The host may begin connecting `"on-demand"` servers in the background when the Session starts, or leave each one to connect lazily on its first use; either way the outcome lands only in `McpToolProvider`'s registry and the sidecar, never in the prompt. A catalog builder that needs only a static description (the `# Environment` roster, CodeMode's static tool definition, or any later one) reads configuration and already-settled catalogs and never forces a connection.
- **Live catalogs for `"on-demand"`, frozen tool lists for `"direct"`.** Because no `"on-demand"` schema sits in the cached prefix, an `"on-demand"` server may reconnect after a drop and the host follows its `notifications/tools/list_changed` (and resource list changes) by re-listing, so discovery always reflects the server's current catalog. Flat aliases already reserved in the shard stay bound to their targets; a tool the server removed fails at call time. `"direct"` servers keep per-shard frozen semantics: their tool list is part of `UniConfig.tools` and changes only at the next shard.
- **Idle shutdown of local servers.** A `stdio` `"on-demand"` server with no in-flight call, pending approval, or open discovery for an idle period (ten minutes by default, configurable) may be stopped and is restarted lazily on its next use. This bounds memory for Agents with many installed servers of which a few are in use; remote `http`/`sse` connections may be closed under the same rule. Idle shutdown is a clean stop, not a drop, so it never fails a call. Servers that must hold state across calls can opt out per entry.
- **Session-wide discovery bounds, independent capability negotiation, and shared-waiter cancellation.**
  - *Elapsed deadline and capability-aware listing*: for each server, `connectTimeoutMs` is enforced as a **single wall-clock deadline** spanning transport connect, `initialize`, and paginated discovery. After `initialize`, `McpToolProvider` queries `tools/list` only if the server advertises `capabilities.tools` and `resources/list` + `resources/templates/list` only if it advertises `capabilities.resources` (so tool-only and resource-only servers never fail unsupported list methods).
  - *Session-wide concurrency and raw-stream discovery caps*: `McpToolProvider` enforces a **Session-wide** cap of **4** concurrent in-flight server connections across all concurrent CLI and `codemode` callers and a 30-second wall-clock ceiling per discovery request; servers not reached before that 30-second ceiling stay `pending` (reported on `stderr` / diagnostics) for later requests rather than being marked permanently unavailable. Catalog size is enforced **while reading raw transport bytes of each discovery response—before buffering or JSON-decoding an oversized page** (aborting the response stream and pagination immediately upon crossing the threshold), capped at **1,000** tools + resources or **4 MiB (4,194,304 UTF-8 bytes)** per server and **16 MiB (16,777,216 UTF-8 bytes)** across the Session.
  - *Reference-counted waiter cancellation and generation fencing*: concurrent callers awaiting the same server share one in-flight connect promise; cancelling one caller detaches only that waiter and aborts the underlying handshake only when **zero** waiters remain (or on `Environment` close/reconfigure/policy tightening). Each `Environment.reconfigure` increments `configGeneration` so stale connects close on settle without mutating the registry.
- **Mid-Session disconnect and non-resubmission recovery.** For `"direct"` servers, discovered tool lists stay frozen for the active shard. For `"on-demand"` servers, if a live `stdio` child exits or an HTTP/SSE transport drops:
  - Any in-flight operation whose remote outcome is indeterminate fails closed (`status: "fatal"` / CLI exit `1`) without resubmitting `tools/call` or `resources/read` on a new connection (passive MCP Streamable HTTP response-stream cursor resumption for the *same* already-submitted request ID remains allowed when negotiated).
  - `McpToolProvider` evicts the dead `"on-demand"` connection so a *subsequent* request reconnects lazily without rotating the Session shard or touching the prompt cache. Healthy connections survive `Environment.reconfigure` only when their resolved config, Vault values, and effective `SandboxPolicy` all remain compatible.
- **Zero new AMSP records and correlated sidecar attribution.**
  - `mcp_connect_begin` / `mcp_connect_end` remain strictly reserved for context-opening `"direct"` server connection phases. `tool_list_ready` records only static `UniConfig.tools`. Main-Trace `model_msg` records carry only outer `exec_command` or `codemode` `tool_call` / `tool_call_output` pairs, `approval_decision` stays an unchanged `event_msg` (outside `model_msg` history), and `origin` carries only the outer-to-inner chain of child Session IDs.
  - Every `"on-demand"` connect outcome and CLI-bridged MCP operation appends a redacted record to `<agentDir>/traces/<yyyy-mm-dd>/<sessionId>.mcp.jsonl` carrying the inner `tool_call_id` (correlating 1-to-1 with any `approval_decision` in the main Trace), `enclosing_tool_call_id`, optional `codemode_execution_id`, `{ server, kind, remoteName }`, redacted arguments and resource `uri`, terminal status, bridge error code, duration, and bounded output preview (managed alongside `PRFC-0044`'s `.codemode` sidecars during export, cleanup, and fork).

### Compatibility, open-shard resumption, and plugin updates

1. **Already-open Trace shards (`!resumed.contextClosed`).** Resuming an open shard that contains a recorded `tool_list_ready` event restores **that exact ordered `ToolDefinition[]` snapshot** (including exact tool schemas, descriptions, ordering, and `codemode`'s compiled static description) as `UniConfig.tools` alongside the recorded `session_meta.system_prompt`, and restores the shard's persisted alias-to-`{ server, kind, remoteName }` bindings from `<sessionId>.mcp.jsonl`. If a resumed alias lacks a persisted binding and matches zero or multiple candidate `{ server, remoteName }` targets in current `AgentState`, dispatch for that alias fails closed (`mcp_alias_binding_mismatch`) rather than guessing or rebinding it to a different server. Live execution still validates each call against current `AgentState` permissions, server availability, and `SandboxPolicy` so removed or tightened tools fail closed at runtime without mutating the historical prompt prefix. Legacy or interrupted open shards that lack a `tool_list_ready` snapshot rotate to a new Trace shard boundary before the next request whenever current MCP exposure would alter the unknown prior tool prefix.
2. **Plugin reinstall override provenance.** Installed plugin MCP entries record explicit operator-override provenance (`overrides?: { exposure?: boolean; permission?: boolean }`, written when an operator edits those fields). On plugin update, entries carrying `overrides` preserve operator-pinned fields while unpinned fields follow the new manifest; legacy pre-provenance plugin entries on disk apply the more restrictive permission (`"rw"` wins over `"auto"` or `"r"` across old entry and new manifest, so neither an operator restriction to `"rw"` nor a manifest tightening to `"rw"` is silently lost) until edited.
3. **Entries that omit `exposure`.**
   - *Rule.* An omitted `exposure` means `"direct"`, for every entry in every file, whether the entry predates this feature or was written by hand afterwards. Loading configuration never writes `exposure`, or anything else, back to disk, and no migration step, file-level version marker, or Agent State generation check takes part in reading the field. An Agent upgraded to a version with this feature therefore sends the same `tools` on its next shard as before, and no running conversation loses its cached prefix.
   - *Where the on-demand default comes from.* Every product writer that creates an MCP server entry — the Web App's MCP server dialog, plugin MCP installation, the `penguin` CLI, and the Agent configuration API — writes `exposure: "on-demand"` explicitly unless the caller chose `"direct"`. The default lives in the entry the writer produces, not in the reader.
   - *Edits and plugin updates.* Editing an existing entry through those writers keeps its `exposure` as written, an omitted one included, unless the operator changes the field; moving an existing entry to `"on-demand"` is an explicit operator choice. A plugin update never adds `exposure` to an installed entry that omits it, so such an entry stays `"direct"`; an `exposure` that the installer wrote follows rule 2.

## Invariants
[invariants]: #invariants

### Static prompt prefix isolation

> Regardless of how many on-demand external servers are configured, connected, or reconnected during a session, [exposure modes and prompt surface](./PRFC-0047-on-demand-mcp.md#exposure-modes-and-prompt-surface) still inject zero on-demand tool schemas into the static model tool list and never rewrite an open context shard's system prompt or recorded static tool definitions mid-shard.

Keeping on-demand schemas out of the static tool list, freezing the `# Environment` server roster at shard open, and restoring recorded static tool snapshots on open-shard resume preserve upstream prompt caching across turns and restarts. Mutating static tool definitions or system prompts mid-shard would forfeit cache hits across the entire conversation window.

### Host-mediated transport and credential resolution

> Whether an on-demand capability is invoked from the terminal client or from [an orchestration script](./PRFC-0044-codemode.md#guide-level-explanation), [the session host bridge](./PRFC-0047-on-demand-mcp.md#the-session-host-bridge) still separates public display metadata from transport configuration before any substitution pass, owns server transports inside the session host, and redacts configured server secrets after post-execution hooks, never requiring the model, terminal client, or script sandbox to read secret stores or construct authenticated server connections.

While shell commands continue to receive their configured shell environment and host-spawned local servers receive their configured arguments and environment (with direct file reads of secret stores guarded separately by `Environment` file confinement), keeping MCP transport configs inside the host, isolating display descriptions from all substitution passes, and running the provider's configured-form redactor (`vaultKeys` values of length >= 6 in raw, percent-encoded, and JSON-escaped forms) after post-execution hooks avoid needing secret-store access for MCP use and scrub those configured secret forms from prompts, bridge outputs, and sidecars.

### Unified session approval and call binding

> However an external tool or resource is invoked — directly, through the terminal client, or inside [an orchestration script](./PRFC-0044-codemode.md#4-approval-and-cancellation-of-nested-calls) — every invocation still proves origin in an active foreground call of the caller's session run, evaluates permission and current sandbox policy in the originating session's environment, traverses fail-closed hooks and session approval policy under an unambiguous operation identity, requires an independent human approval principal whenever that policy calls for a decision, and fails closed when authority is absent, detached, or denied.

Routing MCP operations through a terminal command, subagent, or script must never allow a subprocess credential to answer its own approval, let a tightened sandbox reuse an older transport, or confuse two identically prefixed aliases. Enforcing independent approval principals, live policy re-checks, and foreground-call revocation preserves uniform session governance.

### Main-context history purity

> No matter how many discovery queries, schema lookups, resource reads, or tool calls run through [the dual execution entry points](./PRFC-0047-on-demand-mcp.md#dual-execution-entry-points), raw intermediate payloads filtered out by the shell pipeline or orchestration script still never enter the main session's [AMSP](./PRFC-0018-amsp.md#amsp) model message stream, and no synthetic model tool-call records or mid-task bootstrap connection events are emitted.

On-demand execution saves context window space because schemas and unfiltered responses are reduced in the shell pipeline or script sandbox before reaching model history, while correlated sidecar logs record inner audit details without disturbing main-trace model replay or task-timeline pairing.

### Non-resubmission on transport recovery

> When an on-demand server connection drops during or between requests, [connection lifecycle management](./PRFC-0047-on-demand-mcp.md#connection-lifecycle-discovery-bounds-and-trace-semantics) still never resubmits an interrupted tool or resource operation on a new connection, failing indeterminate in-flight calls cleanly and re-establishing the connection only on a subsequent request.

External operations may mutate remote state before a pipe or HTTP connection breaks. Refusing automatic operation resubmission while allowing the next request to reconnect lazily restores availability mid-session without risking duplicate writes.

### Shard open independent of on-demand servers

> However many on-demand servers are configured and whatever state they are in, [connection lifecycle management](./PRFC-0047-on-demand-mcp.md#connection-lifecycle-discovery-bounds-and-trace-semantics) still opens a context shard without connecting, waiting on, or listing any of them, and no static description built for the model forces one to connect.

The point of on-demand exposure is that unused servers cost nothing at the start of a shard. A shard open or a static catalog that handshakes on-demand servers brings back the first-token stall and the memory cost of running every installed server, even when the schemas themselves stay out of the prompt.

### Omitted exposure means direct

> Whichever host, version, or file reads an MCP server entry that omits `exposure`, [configuration resolution](./PRFC-0047-on-demand-mcp.md#configuration-resolution-public-metadata-and-naming-rules) still reads it as `"direct"` and never writes a value back to disk, so an entry becomes on-demand only through an `exposure` written in that entry.

An upgrade must not change which tools an existing Agent sees, and an entry's mode must be readable from the entry alone. A load-time rewrite, a file-level version marker, or a reader-side on-demand default would each break one of the two.

## Drawbacks
[drawbacks]: #drawbacks

- **Cold discovery step on unfamiliar servers.** Calling an unfamiliar `"on-demand"` tool via `penguin mcp` requires running `search` or `schema` (often chained in one shell pipeline) before `call`, whereas `"direct"` exposes schemas on Turn 1. One-turn sessions against a tiny fixed server may spend slightly more output tokens inspecting a schema than `"direct"`; `exposure: "direct"` remains available per server.
- **Entry-point, trust, and model-fluency requirements.** `"on-demand"` servers require a reachable `exec_command` CLI bridge or `codemode`, smaller models may quote shell JSON less reliably than native tool calls, and `"auto"` permission relies on the operator trusting the server's `readOnlyHint` annotations (otherwise requiring `permission: "rw"`). Restricted Agents without a reachable entry point or Agents targeting small models must configure `exposure: "direct"`.
- **Hand-written entries get the more expensive mode.** An entry written by hand without `exposure` is `"direct"`: its schemas sit in every request's `tools` and the server connects before each shard opens. That is the price of an omitted field meaning one thing everywhere and of an upgrade changing nothing; an operator who writes configuration by hand opts in with `exposure: on-demand`, which the product's own writers always emit.
- **Two-layer approval prompts in strict modes.** Under `always-ask` (or `read-only` when invoking `"rw"` MCP tools from `exec_command`), the user approves the outer shell command and then receives an inner approval card for the `"rw"` MCP operation. That second gate is necessary because an outer shell command line can conceal write calls inside scripts or variables.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

| Alternative | Why it was not chosen |
| --- | --- |
| Keep `"direct"` as the default for new MCP entries | Users installing MCP plugins rarely hand-tune YAML; having the product's writers create entries as `"direct"` preserves tens of thousands of tokens of prefix occupancy and Turn-1 handshake stalls out of the box |
| Add built-in `mcp_search` and `mcp_call` JSON tools | Permanently enlarges every Agent's static built-in tool menu and either exposes lossy/unfiltered payloads in `tool_call_output` history or requires inventing a bespoke projection, paging, and spill DSL that duplicates shell pipelines and JavaScript |
| A model-facing `tool_search` that loads matched schemas into `UniConfig.tools` mid-shard | Works without a cache miss only where the provider defers tool definitions natively (`defer_loading`); on every other `@prismshadow/mmsp` provider, adding a schema mid-shard changes the request's `tools` and invalidates the cached prefix from the front. Making it work per vendor would put provider-specific logic in core, which stays vendor-neutral. Revisit only if MMSP gains native deferred loading across providers |
| Spawn MCP servers directly inside `exec_command` without a host bridge | Requires shell access to MCP server secrets/headers, bypasses originating-Session `permission`, `pre_tool_use` / `post_tool_use` hooks, and `ApprovalRegistry`, and respawns cold `stdio` processes per command |
| Make the CLI wait for CodeMode, or ship on-demand MCP through CodeMode only | CodeMode is opt-in and its first version keeps MCP tools out of its catalog; tying on-demand MCP to it would leave every Agent without CodeMode, which is the default, with no on-demand path |
| Auto-promote `"on-demand"` to `"direct"` when neither entry point is reachable | Silently injects large MCP schema sets into restricted or subagent contexts whose operators disabled shell and script execution; warning and omitting unreachable hints fails predictably |
| (A) Stamp `exposure: "direct"` onto existing entries once, on first load, and read an omitted value as `"on-demand"` afterwards | Rewrites files the operator edits by hand, and leaves migration code in every host that loads Agent State with an end date someone has to honour |
| (B) A file-level version marker that decides what an omitted `exposure` means | The same omitted field means `"direct"` in one file and `"on-demand"` in another, so neither a reader nor a copied snippet can tell an entry's mode from the entry |
| (D) Read an omitted `exposure` as `"on-demand"` for every entry, existing ones included | On upgrade, existing MCP tools silently leave the tool list (breaking prompts, hooks, and embedders that name them, and Agents with no reachable entry point), and every running conversation takes one prompt-cache miss on its next shard; see [Compatibility](#compatibility-open-shard-resumption-and-plugin-updates) |
| Only notify users (a Web App notice and a CLI warning) and let them opt in | Leaves every newly created entry on `"direct"` and the token cost in place, and headless users rarely see either notice |

`pi` and Claude Code both load deferred schemas into the model's tool list on demand. `pi` sets per-server or per-tool exposure (`codemode`, `deferred`, `direct`, `hidden`), loads `deferred` tools through `tool_search`, and keeps the prefix cached by appending a refreshed `mcp_servers` prompt section to the conversation instead of editing earlier messages. Claude Code turns tool search on by default and marks MCP tools `defer_loading`, relying on the Anthropic API to keep the deferred definitions out of the cached prefix. PenguinHarness cannot assume either the Anthropic API or a single vendor, so it keeps schemas out of `tools` altogether. Its shard-frozen `# Environment` summary, rewritten only when a new shard opens, is cache-equivalent to `pi`'s append: neither ever edits bytes that an earlier request already sent.

## Prior art
[prior-art]: #prior-art

- **Microsoft Freehand** (Zezi Zeng et al., *Freehand: The Bitter Lesson Comes to Agent Harnesses*, `arXiv:2612.02442`, Microsoft Research, 2026). Evaluates a minimalist harness combining a concise runtime prompt, a single shell tool, self-edited conversation history, and a per-turn cost/context meter—outperforming heavier scaffolds across terminal and OS benchmarks at lower cost for that complete harness—and illustrates in its case study how a model inspects CLI help on demand and filters verbose tool output through Unix pipelines before history records it. `PRFC-0047` adopts that shell-pipeline discovery and output-reduction pattern via `penguin mcp`, while routing execution through the Session host bridge to preserve host-managed MCP transports, sandboxing, persistent `stdio` connections, and human approvals.
- **Anthropic Developer Platform tool search and Claude Code MCP** ([*Introducing advanced tool use on the Claude Developer Platform*](https://www.anthropic.com/engineering/advanced-tool-use), Anthropic, 2025; [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp)). Anthropic reports an 85% reduction in illustrated token usage on a multi-server example by deferring MCP schemas behind tool search (`defer_loading: true`). Claude Code turns tool search on by default, defers MCP tools through `defer_loading`, offers a threshold mode, and lets a server opt back into upfront loading. Because PenguinHarness routes across heterogeneous providers via MMSP, where mutating `UniConfig.tools` mid-shard invalidates prompt caches and direct tool calls still place unfiltered responses into model context, `PRFC-0047` keeps `UniConfig.tools` immutable per shard and pairs CLI discovery with shell output filtering.
- **`pi`** (`@earendil-works/pi-coding-agent` and `@earendil-works/pi-codemode`, formerly `@mariozechner/pi-coding-agent`; [*You said no MCP*](https://earendil.com/posts/you-said-no-mcp/), Earendil, 2026-09-29; MCP documentation in the [pi-mono repository](https://github.com/badlogic/pi-mono) under the coding agent's docs). `pi` reversed its earlier refusal to support MCP and made it part of its core. It keeps its default built-in toolset to four primitives (`read`, `write`, `edit`, `bash`), gives each server or tool an exposure mode (`codemode` by default, `deferred`, `direct`, `hidden`), loads `deferred` tools through a ranked `tool_search`, provides `ALL_TOOLS`, `searchTools`, and `describeTool` inside its QuickJS sandbox, returns the full MCP `CallToolResult` to scripts, and appends a refreshed `mcp_servers` prompt section rather than editing earlier messages. `PRFC-0047` shares the separation of servers from static schemas and the cache discipline, and differs in making a shell CLI the first entry point and in never loading schemas into the model's tool list.
- **`pi-mcp-adapter`** ([nicobailon/pi-mcp-adapter](https://github.com/nicobailon/pi-mcp-adapter)). Starts a server on its first call and stops it after ten idle minutes by default, with a keep-alive option for stateful servers. Its documentation measures 100 installed servers with 3 in use: starting every server costs several gigabytes, while lazy start runs only the 3 and none once they are idle. `PRFC-0047`'s idle shutdown of `stdio` `"on-demand"` servers follows this.
- **Cloudflare Code Mode and proposed Penguin CodeMode** (Cloudflare, *Code Mode*, 2025; Anthropic, *Code execution with MCP*, 2025; proposed [PRFC-0044](./PRFC-0044-codemode.md)). Established compiling tool schemas into TypeScript declarations and orchestrating multi-step calls inside an isolated sandbox. `PRFC-0047` is designed to share `McpToolProvider`, the catalog, lexical ranking, the call result contract, and nested approval handling with proposed `PRFC-0044` once it admits MCP tools, while `penguin mcp` works on its own when `codemode` is off or when a single Unix pipeline is simpler than a JS script.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

1. **Mounted local IPC channel under `network: none` sandboxes.** Sharing the run-bound local transport decision with [PRFC-0044](./PRFC-0044-codemode.md#unresolved-questions) determines whether `network: none` sandboxes mount a per-run Unix domain socket / named pipe under `<root>/run` for `penguin mcp` and `penguin codemode`, or leave the CLI entry point unreachable under `network: none`, in which case such Sessions reach on-demand MCP only through in-process `codemode({ code })` once PRFC-0044 admits MCP tools.
2. **Optional MCP server `instructions` inspection.** The [MCP specification](https://modelcontextprotocol.io/specification/) allows `initialize` responses to carry `instructions`. Because `"on-demand"` servers connect lazily after shard open, any future surfacing belongs in `penguin mcp servers` / `penguin mcp schema` output rather than `# Environment`, subject to prompt-injection review.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Host-only MCP secret scope separated from shell Vault injection.** Add an optional Vault scope (or per-entry `shell: false` flag in `.vault.toml`) for secrets that only `McpToolProvider` may substitute into MCP transports and that `CommandSessionManager` omits from `exec_command` subprocess environments.
- **MCP Prompts (`prompts/list`, `prompts/get`) and `codemode` resource helpers.** Extend the same Session host bridge with `penguin mcp prompts` / `penguin mcp get-prompt` and inject `listMcpResources()` / `readMcpResource(server, uri)` into [PRFC-0044](./PRFC-0044-codemode.md) workers under the `mcp_resource__<server>` approval identity.
- **Explicit mid-Session catalog reload (`penguin mcp reconnect <server>`).** Allow developers iterating on a local `"on-demand"` MCP server to close and re-discover that server mid-Session with zero prompt-cache invalidation.

---

## Changes

### v1.0.0

- Initial version proposing per-server `exposure` (`"on-demand"` vs `"direct"`), with an omitted `exposure` always meaning `"direct"` and every product writer creating entries with an explicit `exposure: "on-demand"`; the `penguin mcp` CLI inside `exec_command` as the self-sufficient entry point, with proposed `PRFC-0044` CodeMode joining as a second consumer once it admits MCP tools; one MCP call result contract shared by both; connection timing that never handshakes on-demand servers at shard open, follows their catalog changes, and stops idle local servers; upfront display-metadata separation in shard-frozen `# Environment` summaries; shard-reserved `mcp__*` aliases and unambiguous `{ server, kind, remoteName }` / `mcp_resource__<server>` identities; one shared internal `Environment` execution kernel with fail-closed hooks; subprocess credential isolation from approval routes, with OAuth sign-in left to PRFC-0048; foreground call-bound bridge tokens; live `SandboxPolicy` re-evaluation and socket-level loopback checks on HTTP/SSE MCP transports; Session-wide streaming discovery caps and correlated `.mcp.jsonl` sidecar tracing; exact `tool_list_ready` open-shard resume and plugin override-provenance rules; and seven conceptual invariants.
