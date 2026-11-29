# PRFC-0042 Built-in Read-Only Workspace Inspection Tools

[中文版](PRFC-0042-readonly-inspection-tools.zh.md)

- Feature Name: `readonly-inspection-tools`
- Start Date: 2026-11-30
- PRFC PR: none yet (native to this repository)
- Design Issue: [Prism-Shadow/penguin-harness#1961](https://github.com/Prism-Shadow/penguin-harness/issues/1961)
- Implementation PR: — (carried by its own implementation pull request once this RFC lands)

## Summary
[summary]: #summary

This RFC adds two compact built-in tools with `permission: "r"` to [`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts): `list_files` and `search_files`.

Today `read_file` is the only built-in workspace tool marked read-only. Under `read-only` approval mode, listing directories or searching code forces the Agent into `exec_command`, which carries `permission: "rw"`.

`list_files` provides bounded directory listing and path globbing. `search_files` provides bounded literal and regular-expression content search.

Both tools run strictly through [`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts) and the Session [sandbox policy](./PRFC-0009-sandbox.md#reference-level-explanation). Both enforce the secret-store guard and never spawn shells.

Tool schemas stay static across mid-session approval changes. Existing Agents adopt both tools opt-in through the `kernel_version` smart-merge workflow in [`kernel-update.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/kernel-update.ts).

## Motivation
[motivation]: #motivation

### `read_file` alone cannot navigate an unfamiliar repository

PenguinHarness ships seven built-in tools in [`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts): `read_file`, `edit_file`, `write_file`, `exec_command`, `input_command`, `run_subagent`, and `input_subagent`.

Only `read_file` carries `permission: "r"`. The other six built-in tools all carry `permission: "rw"`.

`read_file` requires an exact target path up front. Without read-only directory listing, globbing, or text search, an Agent cannot explore an unknown repository alone.

### Every discovery step blocks or fails under `read-only` approval

Users select `Approve read-only`, which sets `approvalMode: "read-only"`, so an Agent can inspect code before making edits. That mode is often used on machines where no OS sandbox backend is active.

Because no read-only discovery tool exists, the Agent falls back to running `ls`, `find`, or `rg` through `exec_command`.

Because `exec_command` carries `permission: "rw"`, every search pauses an interactive Session for manual confirmation, as reported in [Prism-Shadow/penguin-harness#1961](https://github.com/Prism-Shadow/penguin-harness/issues/1961).

Unattended `read-only` Sessions, such as organization desks and tickets, have no human responder in [`approvals.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/runtime/approvals.ts). Those Sessions deny `exec_command` at once and cannot discover file paths unless the prompt already lists them.

### OS sandboxes and external plugins leave a default gap

When an OS sandbox backend is active under [PRFC-0009](./PRFC-0009-sandbox.md#reference-level-explanation), the `Read Only` preset pairs read-only confinement with `allow-all` approval. Confined shell searches then run without manual prompts.

However, the sandbox switch starts off on fresh installs. Restricted Linux containers often block [bubblewrap](https://github.com/containers/bubblewrap) in [`sandbox-bwrap`](https://github.com/Prism-Shadow/penguin-harness/tree/main/plugins/sandbox-bwrap).

Windows hosts without WSL2 or a PowerShell session shell mount no sandbox backend either. Leaving workspace search to external MCP servers or plugins requires manual setup per Agent and starts extra child processes.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Concepts

- **Read-only inspection tools**: the built-in workspace tools marked `permission: "r"`, namely `list_files`, `search_files`, and `read_file`. Together they cover path discovery, content search, and windowed file reading without shell execution.

- **Inspection root**: the resolved directory or file a single `list_files` or `search_files` call inspects. It defaults to the Session Workspace directory and obeys the Session [sandbox policy](./PRFC-0009-sandbox.md#reference-level-explanation).

- **Symbolic link handling**: both `localFsPort` in [`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts) and confined [`fs-worker.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-worker.ts) resolve links via `ctx.fs`.

  Walks skip broken or cyclic links, out-of-root targets, and ancestor loops without error while obeying [PRFC-0009](./PRFC-0009-sandbox.md#reference-level-explanation) read masks.

- **Read-only approval mode**: the `approvalMode: "read-only"` Session setting in [`approvals.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/runtime/approvals.ts). It auto-approves `permission: "r"` calls while routing `permission: "rw"` calls to manual confirmation or unattended denial.

- **Session tool prefix**: the ordered tool definition list assembled by [`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/environment.ts) when a model context opens. It stays byte-identical across turns and approval-mode switches so upstream prompt caches stay warm.

### Browsing a repository in `read-only` mode

Suppose a user opens an unsandboxed Session, selects `Approve read-only`, and asks for top-level packages and `TODO` comments.

1. The Agent calls `list_files` with `depth: 2` at the Workspace root. Because `list_files` has `permission: "r"`, the harness approves it automatically and returns sorted paths.

2. The Agent calls `search_files` with `pattern: "TODO"` and `glob: "packages/**/*.ts"`. It receives deterministic `path:line: text` matches without spawning a shell or prompting the user.

3. The Agent calls `read_file` with `offset` and `limit` on matched files to read surrounding lines and write its review.

4. When the user switches the Session to `allow-all` for `edit_file`, the Session tool prefix does not change. The next LLM request reuses the cached prefix from earlier turns.

### Adopting the tools on new and existing Agents

Newly created Agents receive `list_files` and `search_files` in their seeded `system_config.yaml` from [`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts).

Existing Agents keep their on-disk `system_config.yaml` unchanged after upgrading. Nothing rewrites user-owned Agent configuration silently at startup.

An existing Agent adopts the new tools when its owner runs **Update kernel** via [`kernel-update.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/kernel-update.ts) on an unedited `tools` tab. Running **Restore default configuration** also writes the updated default list.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Built-in tool surface and schema discipline

Every word in `defaultBuiltinTools` inside [`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts) sits near the front of every LLM request prefix. This RFC adds two focused tools rather than three, and omits `call_description` on both.

Like `read_file`, `edit_file`, and `write_file`, both tools expose clear target fields: `path`, `glob`, and `pattern`. Frontends display those fields directly without asking the model for a `description` sentence.

Neither tool sets `forModel`, so vision and text-only models assemble the exact same schema. Both set `permission: "r"`, `timeoutMs: 30000`, and `maxOutputLength: 16000`.

### `list_files` specification

`list_files` lists directory entries or matches file paths by glob under an inspection root.

- `path`, optional `string`: target directory path, relative to `workspaceDir` or absolute. Defaults to `workspaceDir`.

- `glob`, optional `string`: slash-normalized glob pattern matched against paths relative to `path`, such as `**/*.test.ts` or `src/**`.

- `depth`, optional `number`: positive integer capping recursion depth below `path`. Defaults to `1` without `glob`, and defaults to full subtree traversal with `glob`.

- `limit`, optional `number`: maximum entries returned. Defaults to `200` and clamps between `1` and `1000`.

Execution rules for `list_files`:

- Missing `path` targets end with `fatal` status and guidance from [`path-hint.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/path-hint.ts), matching [`read-file.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/read-file.ts). Passing a regular file path instructs the model to call `read_file` instead.

- Entries print one per line relative to `path`, using forward slashes from [`model-visible-path.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/internal/model-visible-path.ts). Directories end with a trailing `/`.

- Results sort deterministically in lexicographic byte order so repeated calls produce identical text.

- Walks skip `.git/` and honor `.gitignore` rules inside the walked root by default. Naming an ignored directory directly in `path` still inspects that directory so build outputs stay reachable.

- Traversal tracks visited directory count alongside `limit`. Hitting either cap stops the walk cleanly and appends a count note advising a narrower `path` or `glob`.

### `search_files` specification

`search_files` searches text files for regular-expression or literal matches under a directory or within one file.

- `pattern`, required `string`: non-empty JavaScript `RegExp` pattern, or literal substring when `literal` is `true`.

- `path`, optional `string`: directory or single file to search, relative to `workspaceDir` or absolute. Defaults to `workspaceDir`.

- `glob`, optional `string`: glob filter restricting candidate file paths relative to `path` during directory searches.

- `literal`, optional `boolean`: when `true`, matches `pattern` as exact literal text instead of a regular expression. Defaults to `false`.

- `limit`, optional `number`: maximum matching lines returned. Defaults to `100` and clamps between `1` and `500`.

Execution rules for `search_files`:

- Invalid regular expressions or wrong argument types fail at once with a correction note before touching the filesystem.

- Candidate files are walked in lexicographic byte order, skipping `.git/` and `.gitignore` matches unless `path` names one file directly.

- Each candidate file is scanned incrementally in fixed chunks via `readRange` on [`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts). The scanner checks `ctx.signal` between chunks so user aborts stop right away.

- If a file's first chunk contains a `NUL` byte, directory walks skip the file as binary. Single-file calls reject binary input with guidance instead.

- Per-file scanning stops at 8 MiB, matching `READ_FILE_SCAN_CAP_BYTES` in [`read-file.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/read-file.ts). A per-call total byte cap across visited files prevents huge repositories from stalling a turn.

- Directory matches render as `relative/path:line: content`, and single-file matches render as `line: content`. Trailing `\r` bytes on CRLF lines are stripped.

- Rendered lines truncate past 500 characters with a `... [line truncated]` marker. One minified line cannot exhaust `maxOutputLength`.

- Output self-trims to `maxOutputLength` with headroom reserved before [`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/environment.ts) runs truncation, preserving trailing match counts. Zero matches return `[no matches]` with `completed` status.

### Traversal, symlinks, and secret-store guards

Both tools run every filesystem read through `ctx.fs`, defined as `ToolFs` in [`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts) and wired in [`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/environment.ts).

The harness Node process itself runs unconfined. In an unconfined Session, where `confineSpawn` is absent or leaves the helper `argv` unchanged, `ctx.fs` runs in-process via `localFsPort`.

Whenever an OS sandbox is active on the Session under [PRFC-0009](./PRFC-0009-sandbox.md#reference-level-explanation), `confineSpawn` rewrites the helper `argv`. `environment.ts` then routes `ctx.fs` through the sandboxed [`fs-worker.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-worker.ts) child process across `sandbox-bwrap`, `sandbox-seatbelt`, `sandbox-wsl`, and `sandbox-dsh`.

Sandbox read masks, WSL drive mappings, and `describeFsError` diagnostics in [`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts) therefore apply uniformly across all read-only file tools.

One unified symlink and secret-store rule applies across both `localFsPort` and `fs-worker.ts`:

- `FsDirent` in [`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts) and [`fs-worker.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-worker.ts) adds `isSymbolicLink?: boolean` so regular files and directories require no extra RPC call.

- Before walking, the tool resolves the canonical inspection root via `ctx.fs.realpath`. When `readdir` reports a symlink on either backend, the walk resolves it with `ctx.fs.realpath` and `ctx.fs.stat`.

- Broken or cyclic links raising `ENOENT` or `ELOOP`, out-of-root targets, and links revisiting an ancestor directory are skipped without error. Under `fs-worker.ts`, OS sandbox read masks continue to block masked paths.

- Both tools share `SECRET_BASENAMES` in [`read-file.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/read-file.ts) for `.vault.toml` and `.project_config.toml` across lexical names and `realpath`. Direct calls against a secret store are refused, and walks skip them silently so credentials never leak.

### Prompt-cache prefix stability

Upstream providers serve cached prefixes only while requests repeat the exact byte prefix from the start. That prefix orders model ID, tools, fast-mode parameters, system prompt, prompt-affecting parameters, and messages.

`list_files` and `search_files` preserve within-Session cache continuity in three ways:

- `listTools` in [`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/environment.ts) reads assembled `ToolConfig` without consulting `approvalMode`. Mid-session switches across `read-only`, `allow-all`, `always-ask`, and `deny-all` never mutate tool definitions.

- Neither tool uses `forModel` or conditional argument stripping in [`agent-state.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/agent-state.ts), keeping schemas fixed across model classes.

- Deterministic path sorting ensures identical workspace queries produce identical tool outputs across turns.

Adding two built-in definitions adds roughly 300 to 450 static prefix tokens for Agents on the new kernel generation. The implementation PR must report exact deltas from [`prompt-cache-invariants.test.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/test/prompt-cache-invariants.test.ts) and [`prompt-cache-lifecycle.test.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/test/prompt-cache-lifecycle.test.ts).

### Agent State rollout, HMR compatibility, and AMSP

`tools.builtin` in `system_config.yaml` is the single source of truth for an Agent's built-in tool schemas in [`agent-state.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/agent-state.ts).

- `BUILTIN_TOOL_FACTORIES` in [`registry.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/registry.ts) registers `list_files` and `search_files`. `Environment` exposes them only when the Agent's `tools.builtin` list includes their entries.

- `defaultBuiltinTools` in [`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts) adds both entries. `KERNEL_VERSION` in [`kernel-history.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/kernel-history.ts) advances and appends the old `tools` hash to `KERNEL_SUPERSEDED_TAB_HASHES`, plus `prompt` if prompt guidance moves.

- `applyKernelUpdate` in [`kernel-update.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/kernel-update.ts) advances `tools.builtin` when an Agent's `tools` tab still matches a superseded default. It preserves `tools.mcpServers` and customized tabs, and leaves hand-edited `tools` tabs untouched.

- Hot updates under [PRFC-0015](./PRFC-0015-agent-state.md#reference-level-explanation) keep `AgentState` unchanged. In-flight Tasks finish on their existing Session object, and new contexts assemble from the updated registry.

- AMSP and Trace records under [PRFC-0018](./PRFC-0018-amsp.md#reference-level-explanation) remain unchanged. Both tools use existing `tool_call`, `partial_tool_call_output`, `tool_call_output`, and `approval_decision` records.

## Invariants
[invariants]: #invariants

### Read-only inspection stays side-effect-free and confined

> Whatever path a call inspects, [read-only inspection tools](./PRFC-0042-readonly-inspection-tools.md#guide-level-explanation) never mutate state or spawn shells, and obey the [sandbox policy](./PRFC-0009-sandbox.md#reference-level-explanation) and [inspection root](./PRFC-0042-readonly-inspection-tools.md#guide-level-explanation).

Read-only auto-approval rests on two promises: the call cannot alter the host, and it cannot cross Session boundaries. Every read flows through the Session confinement seam while skipping out-of-root symlinks and secret stores.

Breaking this property would turn read-only auto-approval into a write or credential-leak path.

### Read-only approval suffices for codebase navigation

> Under [read-only approval mode](./PRFC-0042-readonly-inspection-tools.md#guide-level-explanation), an Agent can list directories, match paths, search text, and read files without any read-write tool.

Directory listing, path matching, content search, and file reading are all needed to inspect an unfamiliar repository. Requiring a read-write tool for any step stalls interactive read-only Sessions and breaks unattended ones.

Keeping all four steps in the read-only tier preserves the purpose of this RFC.

### Approval switches preserve the session tool prefix

> Switching a Session's approval mode never alters the [session tool prefix](./PRFC-0042-readonly-inspection-tools.md#guide-level-explanation) exposed to the model.

Users often review code in read-only mode and switch the same Session to allow edits afterward. Approval mode decides whether a call runs automatically or awaits confirmation, not which tools exist.

Mutating the tool list on an approval toggle would invalidate the upstream prompt cache for the whole conversation.

## Drawbacks
[drawbacks]: #drawbacks

- **Larger static tool prefix**: two new built-in entries add roughly 300 to 450 prefix tokens per new context on updated Agents. Even with prompt caching, the first request of each context pays cache-write or uncached input cost.

- **Tool choice overlap under `allow-all`**: when `exec_command` is auto-approved, models can search via `search_files` or via shell `rg`. System-prompt guidance must steer routine lookups to dedicated tools and keep `exec_command` for builds and pipelines.

- **Harness-maintained traversal logic**: core must maintain `.gitignore` filtering, symlink cycle prevention, binary detection, and chunked regex scanning across all host platforms.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Two tools instead of three**: [Issue #1961](https://github.com/Prism-Shadow/penguin-harness/issues/1961) asked about adding `list_dir`, `glob`, and `grep`. Directory listing and globbing both return paths under a root.

  Combining them into `list_files` with optional `glob` and `depth` saves one full tool schema and duplicated `path` and `limit` fields. Content search stays in `search_files` because regex inputs and line hits differ from path listing.

- **Dedicated tools over shell allowlisting**: classifying `exec_command` calls like `ls`, `find`, or `rg` as read-only breaks across `bash` and `pwsh`.

  Command substitution, redirection, `find -exec`, `rg --pre`, and workspace binaries make static shell parsing unsafe as an approval gate.

- **Core tools over sandboxes or plugins**: OS sandboxes in [PRFC-0009](./PRFC-0009-sandbox.md#motivation) are missing on several hosts and start off on fresh installs.

  External MCP servers require per-Agent setup, add subprocess startup latency, and bring verbose schemas that enlarge the prompt prefix.

- **`kernel_version` smart-merge instead of silent config injection**: rewriting existing `system_config.yaml` files at startup would break user-owned `tools.builtin` lists in [`agent-state.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/agent-state.ts).

  Advancing `KERNEL_VERSION` in [`kernel-history.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/kernel-history.ts) upgrades unedited `tools` tabs on request while respecting trimmed Agents.

- **Doing nothing**: `Approve read-only` stays unusable without an OS sandbox. Interactive users hit confirmation prompts on every search, and unattended `read-only` Sessions cannot explore repositories at all.

## Prior art
[prior-art]: #prior-art

- **[pi-mono](https://github.com/badlogic/pi-mono)**: `@mariozechner/pi-coding-agent` keeps four default coding tools: `read`, `bash`, `edit`, and `write`. It also ships built-in read-only `grep`, `find`, and `ls` tools for read-only modes and subagents without `bash`.

  PenguinHarness closes the same gap and folds `ls` plus `find` into `list_files` to save schema tokens.

- **[Gemini CLI](https://github.com/google-gemini/gemini-cli) and [OpenCode](https://github.com/sst/opencode)**: both separate read-only directory, glob, and content-search tools from shell execution. Structured read-only tools remove repetitive shell approval prompts and avoid `find` or `grep` flag mismatches across Windows and macOS.

- **[Codex CLI](https://github.com/openai/codex)**: relies on OS-level read-only sandboxing via `Seatbelt` and `Landlock` so models run `rg` and `ls` inside the shell. PenguinHarness already supports that flow via its `Read Only` preset in [PRFC-0009](./PRFC-0009-sandbox.md#reference-level-explanation).

  Built-in read-only tools cover hosts where no OS sandbox backend can mount.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Exact ignore-file rules**: v1 must decide whether to read `.gitignore` and `.git/info/exclude` only, or `.ignore` files too. It should also confirm omitting `include_ignored`, since `path` can target ignored directories directly.

- **`fs-worker` batching granularity**: with `isSymbolicLink` on `FsDirent` in [`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts), non-symlink entries need no extra RPC in [`fs-worker.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-worker.ts).

  Implementation will check whether `readdir` and `readRange` RPC calls suffice on WSL2 trees, or warrant one batched read-only op.

- **Compaction tool gate**: [`compaction-tool-gate.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/internal/compaction-tool-gate.ts) currently restricts compaction reads to `read_file`. Implementation will decide whether `compactionToolGate` stays on `read_file` alone in v1, or also admits `list_files` and `search_files`.

- **Exact prompt-cache token delta and prompt wording**: the implementation PR will settle the one-line system-prompt hint in [`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts) for `list_files` and `search_files`. It will report the exact token delta from [`prompt-cache-lifecycle.test.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/test/prompt-cache-lifecycle.test.ts).

## Future possibilities
[future-possibilities]: #future-possibilities

- **Zero-shell research Agents**: Agent profiles can set `tools.builtin` to `read_file`, `list_files`, and `search_files` alone. Parent Agents can then delegate codebase research to subagents that cannot run commands or edit files in any mode.

- **Lightweight symbol outline mode**: future trace reviews may show models reading many full files after `search_files`. An optional symbol or heading outline mode could then be weighed against its prompt-prefix token cost.

---

## Changes

### v1.0.0

- Initial version (draft, native to this repository).
