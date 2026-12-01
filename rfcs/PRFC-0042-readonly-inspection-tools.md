# PRFC-0042 Built-in Read-Only Workspace Inspection Tools

[中文版](PRFC-0042-readonly-inspection-tools.zh.md)

- Feature Name: `readonly-inspection-tools`
- Start Date: 2026-11-30

## Summary
[summary]: #summary

This RFC adds two compact built-in tools with `permission: "r"` to the default built-in tool catalog: `list_files` and `search_files`.

Today `read_file` is the only built-in workspace tool marked read-only. Under `read-only` approval mode, listing directories or searching code forces the Agent into `exec_command`, which carries `permission: "rw"`.

`list_files` provides bounded directory listing and path globbing. `search_files` provides bounded literal and regular-expression content search.

Both tools execute strictly through the Session filesystem boundary and effective [sandbox policy](./PRFC-0009-sandbox.md#guide-level-explanation), enforce the `.vault.toml` and `.project_config.toml` secret-store guard, and never spawn shells.

Tool schemas stay static across mid-context approval changes, and existing Agents with explicit `tools.builtin` lists adopt both tools opt-in through the `kernel_version` smart-merge workflow.

## Motivation
[motivation]: #motivation

### `read_file` alone lacks bounded directory and content discovery

PenguinHarness ships seven default built-in tools: `read_file`, `edit_file`, `write_file`, `exec_command`, `input_command`, `run_subagent`, and `input_subagent`.

Only `read_file` carries `permission: "r"`. The other six built-in tools all carry `permission: "rw"`.

`read_file` requires a target file path up front (offering nearest-directory hints only after a path miss). Without built-in read-only directory listing, globbing, or text search, default Agents have no dedicated discovery tools.

### Default discovery steps block or fail under `read-only` approval

Users select `Approve read-only` (`approvalMode: "read-only"`) so an Agent can inspect code before making edits, including on machines where no OS sandbox backend is active.

Because no read-only discovery tool ships in the default catalog, Agents without external search plugins fall back to running `ls`, `find`, or `rg` through `exec_command`.

Because `exec_command` carries `permission: "rw"`, every shell search pauses an interactive Session for manual confirmation.

Unattended `read-only` Sessions, such as organization desks and tickets, have no human responder to approve prompts. Those Sessions deny `exec_command` at once and cannot list directories or search files through built-in tools.

### OS sandboxes and external plugins leave a default gap

When an OS sandbox backend is active under [PRFC-0009](./PRFC-0009-sandbox.md#guide-level-explanation), the `Read Only` preset pairs read-only confinement with `allow-all` approval so confined shell searches run without manual prompts.

However, the sandbox switch starts off on fresh installs, and restricted container or Windows hosts may lack a sandbox backend capable of enforcing OS-level read-only shell confinement. Leaving workspace search to external MCP servers or plugins requires extra per-Agent setup and verbose schemas.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Concepts

- **Read-only inspection tools**: the built-in workspace tools marked `permission: "r"`, namely `list_files`, `search_files`, and `read_file`. Together they cover path discovery, content search, and windowed file reading without shell execution.

- **Inspection root**: the resolved target directory or file a single `list_files` or `search_files` call inspects, defaulting to `workspaceDir`. Whether the inspection root itself may be read is governed by the Session's effective [sandbox policy](./PRFC-0009-sandbox.md#guide-level-explanation) (plus the secret-store guard), while directory traversal never follows symbolic links outside that call's canonical inspection root.

- **Symbolic link handling**: both the local filesystem backend (used only when the Session's effective policy is unconfined) and the confined filesystem worker resolve links inside the executing filesystem namespace under the same rules.

  Walks skip broken or cyclic links, out-of-inspection-root targets, and already-visited canonical directories without error while obeying [PRFC-0009](./PRFC-0009-sandbox.md#guide-level-explanation) masked paths.

- **Read-only approval mode**: the `approvalMode: "read-only"` Session setting. Under default tool permissions, it auto-approves `permission: "r"` calls while routing `permission: "rw"` calls (and unknown permissions) to manual confirmation or unattended denial.

- **Session tool prefix**: the ordered provider-facing tool definition list assembled when a model context opens. Changing `approvalMode` mid-context leaves that list byte-identical so the prefix remains eligible for upstream prompt-cache reuse.

### Browsing a repository in `read-only` mode

Suppose a user opens an unsandboxed Session on a default Agent, selects `Approve read-only`, and asks for top-level packages and `TODO` comments.

1. The Agent calls `list_files` with `depth: 2` at the Workspace root. Because `list_files` has `permission: "r"`, the harness approves it automatically and returns sorted paths.

2. The Agent calls `search_files` with `pattern: "TODO"` and `glob: "packages/**/*.ts"`. It receives deterministic `path:line: text` matches without spawning a shell or prompting the user.

3. The Agent calls `read_file` with `offset` and `limit` on matched files to read surrounding lines and write its review.

4. When the user switches the Session to `allow-all` for `edit_file`, the open context's Session tool prefix does not change, preserving upstream prompt-cache eligibility across the toggle.

### Adopting the tools on new and existing Agents

Newly created Agents receive `list_files` and `search_files` in their seeded `system_config.yaml` `tools.builtin` list, and minimal configs that omit `tools.builtin` entirely inherit the default built-in list as usual.

Existing Agents that explicitly store `tools.builtin` keep their on-disk `system_config.yaml` unchanged after upgrading; nothing rewrites user-owned Agent configuration silently at startup.

Such an existing Agent adopts the new tools when its owner runs **Update kernel** on an unedited `tools.builtin` list (preserving `tools.mcpServers` and other tabs), adds the entries manually, or runs **Restore default configuration** (which resets the Agent's whole configuration to defaults).

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Built-in tool surface and schema discipline

Every word in the built-in tool catalog sits near the front of every LLM request prefix. This RFC adds two focused tools rather than three, and neither tool's parameter schema declares a model-written `description` property.

Like `read_file`, `edit_file`, and `write_file`, both tools expose explicit target fields (`path`, `glob`, and `pattern`) that frontends render directly in tool cards and approval previews (including the default Workspace when `path` is omitted).

Neither tool sets `forModel`, so vision and text-only models assemble the exact same schema. Both default to `permission: "r"`.

### `list_files` specification

`list_files` lists directory entries or matches file paths by glob under an inspection root.

- `path`, optional `string`: target directory path, relative to `workspaceDir` or absolute. Defaults to `workspaceDir`.

- `glob`, optional `string`: slash-normalized glob pattern matched against paths relative to `path`, such as `**/*.test.ts` or `src/**`.

- `depth`, optional `number`: positive integer capping recursion depth below `path`. Defaults to `1` without `glob`, and defaults to full subtree traversal with `glob`.

- `limit`, optional `number`: positive integer maximum entries returned, clamped to a bounded range.

Execution rules for `list_files`:

- Non-object JSON arguments or invalid parameter types fail validation before touching the filesystem. Missing `path` targets end with `fatal` status and bounded nearest-directory path hints (staying within the Session's readable boundary and omitting secret-store names). Passing a regular file path instructs the model to call `read_file` instead.

- Entries print one per line relative to `path` using forward slashes, and directories end with a trailing `/`.

- Results sort deterministically over the observed snapshot so identical directory states produce identical output order.

- Walks skip `.git` directories/worktree pointers and honor `.gitignore` rules inside the walked root by default. Naming an ignored directory directly in `path` still inspects that directory so build outputs stay reachable.

- Traversal bounds total inspected entries, visited canonical directories, and output length alongside `limit`. Hitting any cap stops the walk cleanly and appends a partial-coverage note stating why listing stopped and advising a narrower `path` or `glob`.

### `search_files` specification

`search_files` searches regular text files for regular-expression or literal matches under a directory or within one file.

- `pattern`, required `string`: non-empty regular-expression pattern, or literal substring when `literal` is `true`.

- `path`, optional `string`: directory or single regular file to search, relative to `workspaceDir` or absolute. Defaults to `workspaceDir`.

- `glob`, optional `string`: glob filter restricting candidate file paths relative to `path` during directory searches.

- `literal`, optional `boolean`: when `true`, matches `pattern` as exact literal text instead of a regular expression. Defaults to `false`.

- `limit`, optional `number`: positive integer maximum matching lines returned, clamped to a bounded range.

Execution rules for `search_files`:

- Non-object JSON arguments, invalid parameter types, or unsafe/invalid regular expressions fail at once with a correction note before touching the filesystem; regex matching executes in bounded time per line/chunk so pathological patterns cannot stall the host event loop past tool cancellation or timeouts.

- Candidate files are walked in deterministic order, admitting only regular files (skipping FIFOs, sockets, and device nodes) and skipping `.git` and `.gitignore` matches unless `path` names that ignored file or directory directly.

- Each candidate regular file is scanned incrementally over logical UTF-8 lines (matching across chunk boundaries before any display clipping, with 1-based line numbers matching `read_file`) while checking per-call `AbortSignal` cancellation so an aborted search stops immediately without killing unrelated operations on a shared worker.

- If a file's initial probe contains a `NUL` byte, directory walks skip the file as binary; single-file calls reject binary input with guidance instead.

- Per-file byte caps, total inspected-entry caps, and aggregate scanned-byte caps prevent huge repositories or wide directories of empty files from stalling a turn.

- Directory matches render as `relative/path:line: content`, and single-file matches render as `line: content`, stripping trailing `\r` bytes on CRLF lines and truncating overlong display lines so minified bundles cannot exhaust the output budget.

- Output self-trims within the effective `maxOutputLength` while preserving a trailing coverage footer. Bare `[no matches]` with `completed` status is returned only when the target scope was searched exhaustively without hitting entry, per-file size, or aggregate byte caps; when any cap stops scanning early (even with zero matches found so far), the output explicitly reports partial coverage and the cap hit.

### Traversal, symlinks, and secret-store guards

Both tools execute strictly through the Session filesystem boundary under [PRFC-0009](./PRFC-0009-sandbox.md#guide-level-explanation).

Local in-process execution is used only when the Session's effective sandbox policy is completely unconfined. Whenever the Session requires sandbox confinement (including read masks, filesystem confinement, or restricted shell/WSL2 backends), operations execute inside the confined filesystem worker subprocess; if a Session requires confinement or path translation that no available backend can enforce, the call fails closed just like `read_file` and `exec_command`.

Executing bounded walks and searches inside the confined worker avoids `O(files)` cross-process RPC round-trips while keeping every path resolution, ignore-file read, and content read inside the confined namespace.

Both the local backend and the confined worker enforce identical traversal, `.gitignore`, regular-file-only, binary-skip, per-call `AbortSignal` cancellation, bounded error-hint, symlink, and secret-store rules:

- Before walking, the backend resolves the canonical inspection root inside the executing namespace and tracks visited directories by canonical identity (`realpath`) so broken or cyclic links (`ENOENT` / `ELOOP`), targets escaping the call's canonical inspection root, and symlink aliases to already-visited directories are skipped without error, while OS sandbox masked paths remain unreadable inside the confined worker.

- Inside the executing namespace, both backends enforce the case-insensitive secret-store guard for `.vault.toml` and `.project_config.toml` across lexical names and `realpath`: direct calls against either store are refused, and walks and path hints skip them silently.

### Prompt-cache prefix stability

Upstream providers serve cached prefixes only while requests repeat the exact byte prefix from the start, ordering model ID, tools, fast-mode parameters, system prompt, prompt-affecting parameters, and messages.

`list_files` and `search_files` preserve within-context cache eligibility in three ways:

- Within an open model context, tool assembly does not consult `approvalMode`, so mid-context switches across `read-only`, `allow-all`, `always-ask`, and `deny-all` never mutate provider-facing tool definitions (duplicate built-in names in config are deduplicated deterministically so schema exposure, permission lookup, and dispatch agree on one definition per tool name).

- Neither tool uses model-capability filtering (`forModel`) or conditional argument stripping, keeping schemas identical across vision and text-only models.

- Deterministic ordering produces repeatable outputs when inspecting an unchanged workspace snapshot.

### Agent State rollout, compaction gate, HMR, and AMSP

`tools.builtin` in `system_config.yaml` remains the source of truth for which built-in tool schemas an Agent exposes (falling back to the default built-in list only when `tools.builtin` is omitted).

- Default Agent seeding includes `list_files` and `search_files`, and **Update kernel** advances unedited `tools.builtin` lists while preserving `tools.mcpServers`, customized tabs, and hand-edited `tools.builtin` lists; default system-prompt guidance references discovery tools conditionally or degrades cleanly when an Agent omits them.

- Cross-Agent subagents inherit the root Session's sandbox policy and approval mode while evaluating tool permissions against the executing child Agent's effective tool definition.

- Context compaction keeps its existing summarization tool gate (`read_file` plus scratchpad-only `write_file` and `edit_file`) in v1 while leaving the open context's advertised tool schemas unchanged during summarization so the prompt-cache prefix stays warm.

- Hot updates under [PRFC-0015](./PRFC-0015-agent-state.md#reference-level-explanation) keep `AgentState` compatible: in-flight Tasks finish on their existing Session, and contexts assembled on updated `AgentState` instances pick up the registered tools when enabled in `tools.builtin`.

- Shipped AMSP and Trace envelopes (`tool_call`, live-only `partial_tool_call_output`, `tool_call_output`, and `approval_decision`) remain unchanged with zero new record types or fields.

## Invariants
[invariants]: #invariants

### Read-only inspection tools stay non-mutating and policy-bound

> Whatever path a call inspects, `list_files` and `search_files` never modify workspace or host files, make network requests, or spawn shells, and always obey the Session's effective [sandbox policy](./PRFC-0009-sandbox.md#guide-level-explanation), secret-store guard, and per-call [inspection root](./PRFC-0042-readonly-inspection-tools.md#guide-level-explanation).

Read-only auto-approval for workspace discovery rests on two promises: the call cannot alter inspected state or execute workspace code, and every filesystem read honors the Session's confinement seam (failing closed if required confinement is unavailable) while keeping directory walks inside the canonical inspection root and skipping `.vault.toml` and `.project_config.toml`.

Breaking this property would turn read-only discovery into a mutation or secret-store exposure path.

### Read-only approval suffices for codebase navigation

> On an Agent enabling the default [read-only inspection tools](./PRFC-0042-readonly-inspection-tools.md#guide-level-explanation) with their default `"r"` permission, an ordinary Session under [read-only approval mode](./PRFC-0042-readonly-inspection-tools.md#guide-level-explanation) can list directories, match paths, search text, and read files without invoking any read-write tool.

Directory listing, path matching, content search, and file reading are all needed to inspect an unfamiliar repository. Requiring a read-write shell tool for discovery stalls interactive read-only Sessions and blocks unattended ones.

Keeping all four primitives in the default read-only tier preserves the purpose of this RFC.

### Approval switches preserve the context tool prefix

> Within an open model context, switching a Session's approval mode never alters the [session tool prefix](./PRFC-0042-readonly-inspection-tools.md#guide-level-explanation) exposed to the model.

Users often review code in read-only mode and switch the same Session to allow edits afterward. Approval mode decides whether a call runs automatically, awaits manual confirmation, or is denied unattended — not which tools exist in the open context.

Mutating the tool list on an approval toggle would invalidate the upstream prompt cache for the rest of the context.

## Drawbacks
[drawbacks]: #drawbacks

- **Larger static tool prefix**: two new built-in entries enlarge the static tool-definition prefix on Agents that enable them, increasing first-turn prefix tokens on newly opened contexts.

- **Tool choice overlap under `allow-all`**: when `exec_command` is auto-approved, models can search via `search_files` or via shell `rg`. System-prompt guidance must steer routine lookups to dedicated tools and keep `exec_command` for builds and pipelines.

- **Harness-maintained traversal logic**: core must maintain `.gitignore` filtering, symlink cycle prevention, binary detection, and bounded-time regex scanning across all host platforms.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Two tools instead of three**: directory listing and globbing both return paths under a root.

  Combining them into `list_files` with optional `glob` and `depth` saves one full tool schema and duplicated `path` and `limit` fields. Content search stays in `search_files` because regex inputs and line hits differ from path listing.

- **Dedicated tools over shell allowlisting**: classifying `exec_command` calls like `ls`, `find`, or `rg` as read-only breaks across `bash` and `pwsh`.

  Command substitution, redirection, `find -exec`, `rg --pre`, and workspace binaries make static shell parsing unsafe as an approval gate.

- **Atomic built-ins alongside OS sandboxes, plugins, and CodeMode**: OS sandboxes ([PRFC-0009](./PRFC-0009-sandbox.md#motivation)) start off on fresh installs and cannot mount on every host, while external MCP servers require per-Agent setup and carry verbose schemas.

  Programmatic tool orchestration ([PRFC-0044](./PRFC-0044-codemode.md)) batches multi-step workflows in JavaScript, whereas `list_files` and `search_files` supply compact `permission: "r"` primitives (two tools, no `description` parameter) for single-step codebase navigation, unsandboxed `read-only` Sessions, and zero-shell research subagents without orchestration overhead; when CodeMode is active, orchestrated scripts can invoke both read-only primitives under the same Session sandbox policy, bounds, and attribution.

- **`kernel_version` smart-merge instead of silent config injection**: rewriting existing `system_config.yaml` files at startup would overwrite user-owned `tools.builtin` lists.

  Advancing `kernel_version` upgrades unedited `tools.builtin` lists on request while respecting trimmed Agents.

- **Doing nothing**: `Approve read-only` remains blocked on discovery without an OS sandbox or external plugin. Interactive users hit confirmation prompts on every shell search, and unattended `read-only` Sessions cannot explore repositories with built-in tools.

## Prior art
[prior-art]: #prior-art

- **`pi-mono` (`@mariozechner/pi-coding-agent`)**: keeps four default coding tools (`read`, `bash`, `edit`, and `write`) and ships built-in read-only `grep`, `find`, and `ls` tools for read-only modes and subagents without `bash`.

  PenguinHarness closes the same gap and folds `ls` plus `find` into `list_files` to save schema tokens.

- **Gemini CLI and OpenCode**: both separate read-only directory, glob, and content-search tools from shell execution. Structured read-only tools remove repetitive shell approval prompts and avoid `find` or `grep` flag mismatches across Windows and macOS.

- **Codex CLI**: relies on OS-level read-only sandboxing via `Seatbelt` and `Landlock` so models run `rg` and `ls` inside the shell. PenguinHarness already supports that flow via its `Read Only` preset in [PRFC-0009](./PRFC-0009-sandbox.md#guide-level-explanation).

  Built-in read-only tools cover unsandboxed `read-only` approval Sessions and hosts where no OS sandbox backend can mount.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Exact ignore-file scope**: implementation review will confirm whether `.ignore` files are read alongside `.gitignore` and `.git/info/exclude`, while keeping direct `path` targeting of ignored files and directories instead of a separate `include_ignored` parameter.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Zero-shell research Agents**: Agent profiles can restrict `tools.builtin` to `read_file`, `list_files`, and `search_files` with no `mcpServers` or shell hooks, allowing parent Agents to delegate codebase research to subagents with no command-execution or file-write tools.

- **Lightweight symbol outline mode**: future trace reviews may show models reading many full files after `search_files`. An optional symbol or heading outline mode could then be weighed against its prompt-prefix token cost.

---

## Changes

### v1.0.0

- Initial version (draft, native to this repository).
