# PRFC-0044 Session tool orchestration with CodeMode

[中文版](PRFC-0044-codemode.zh.md)

- Feature Name: `codemode-sandbox`
- Start Date: 2026-11-29
- Category: Harness / Agent
- Related: [PRFC-0001 Module](./PRFC-0001-module.md), [PRFC-0002 HMR](./PRFC-0002-hmr.md), [PRFC-0003 Plugin](./PRFC-0003-plugin.md), [PRFC-0009 Agent Sandbox](./PRFC-0009-sandbox.md), [PRFC-0015 Agent State](./PRFC-0015-agent-state.md), [PRFC-0018 AMSP and Agent API](./PRFC-0018-amsp.md), [PRFC-0019 RSI Toolkits](./PRFC-0019-rsi-toolkits.md), [PRFC-0020 Agent Workbench](./PRFC-0020-agent-workbench.md), [PRFC-0021 Distro Channels](./PRFC-0021-distros.md), [PRFC-0022 RFC Invariant](./PRFC-0022-rfc-invariant.md), [PRFC-0024 CLI Modules](./PRFC-0024-cli-modules.md)

## Summary
[summary]: #summary

CodeMode serves an Agent already working on a task. The model writes the predictable steps in JavaScript and handles pagination, iteration, joins and filtering in one invocation. Intermediate results pass directly between tool calls. The model receives the findings, evidence locations and incomplete items it needs for its next decision. Even a one-off script can save a model round trip spent reading an intermediate payload and constructing the next call.

The model can call the built-in `codemode({ code })` directly or submit a script with `penguin codemode` from its own Session terminal. The host of that run provides the same tools, approvals, budgets and result format. A saved script can accept an optional JSON object, `input`, so the next invocation changes only its parameters. A companion Skill teaches usage on demand. CodeMode defaults to off.

### Non-goals

A Workflow can use one CodeMode invocation as a step. The script combines tools and processes data within that invocation. Workflow owns the following responsibilities:

- Creating, scheduling and managing subagents. Scripts cannot call `run_subagent` or `input_subagent`.
- Coordinating work across Agents, resolving task dependencies and collecting results.
- Persisting task progress across invocations, scheduling subsequent steps, retrying failed tasks and resuming interrupted workflows.

For example, a Workflow can pass report paths from several Agents to a script that reads the reports and deduplicates findings by issue ID. The Workflow decides which reports are still missing, which tasks to retry and when to publish the combined findings.

## Motivation
[motivation]: #motivation

Consider an Agent investigating which evaluation cases regressed after a change. Reading two sets of per-case results, joining on `(case_id, run)` and selecting score drops and gaps can all be specified up front. Once the model sees the exceptions and their `session_id` values, it can decide which Trace to read. A question answered by one file read is simpler to handle with a direct `read_file` call.

Penguin already has Session-level tool permissions, MCP connections, approvals and Traces. A script should be able to reuse them. The existing `penguin browser exec` command shows how to submit a script from a file or standard input. CodeMode applies that convention to Session tools. The browser command continues to handle page actions. [CLI Modules](./PRFC-0024-cli-modules.md#guide-level-explanation)

External results help select evaluation workloads. Pydantic measured a 58% average cost reduction across eight models on long tasks and a 21%–38% cost increase on three of five small tasks with five items. A preprint on MCP with three open-weight models reported a 70%–90% reduction in token use and found that sensitivity to return-shape hints on handwritten Python stubs varied by model. Penguin's JS tool contracts and savings still need measurement in Harbor. [Pydantic benchmark](https://pydantic.dev/articles/why-code-mode-is-the-future) · [Beyond Plain MCP](https://arxiv.org/abs/2611.19123)

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Enabling CodeMode in a Session

The Agent's `agent_state/system_config.yaml` accepts the setting below. An omitted setting or explicit `"off"` keeps the existing model-facing catalog and prompt and leaves the built-in `codemode` tool out of that catalog. With `"on"`, the model keeps its direct tools and gains `codemode`. The host re-checks the effective setting at execution time for both entry points and before applying a reviewed file plan. When CodeMode is off before admission, the host allocates no `execution_id` and starts no worker: a CLI execution exits 1 with `codemode_disabled` on stderr and empty stdout, and a built-in `codemode` call that still reaches the host receives a `fatal` `tool_call_output` with code `codemode_disabled` and no `execution_id`. Include this Skill's metadata in the model prompt only when both CodeMode and the existing Skill prompt setting are enabled. Child Sessions use their own effective configuration, tool permissions and subagent depth limit.

```yaml
codemode:
  mode: "on"
```

### Two ways to submit the same JS

| Entry point | Who supplies the script | Who executes it |
| --- | --- | --- |
| Built-in `codemode({ code, input })` | The model submits the JS body and may omit `input` | The host of the current Session |
| `penguin codemode --file <path>` or `penguin codemode -` | The Agent's CLI reads the source from a local UTF-8 file or standard input | The same Session host |

Run the PowerShell commands below in the Agent's current Session terminal. A relative `--file` path resolves from the caller's working directory. Relative paths inside tool calls resolve from the Session workspace. `-` reads script source from standard input to EOF and `--json` selects the result format. Execution fails promptly if the CLI cannot bind to the current active run. `penguin codemode --help` works on its own.

```powershell
penguin codemode --file ./node-requirements.js --json
Get-Content -Raw -Encoding utf8 ./node-requirements.js | penguin codemode - --json
```

The JS below checks the Node versions declared by packages in the PenguinHarness workspace. Pass the body as the built-in tool's `code` or save it as `node-requirements.js` for the CLI. Omitting parameters checks the three packages in the example. Results follow the input order. A `node: null` entry means no version requirement was declared. Read failures have their own entries.

```js
const packages = input.packages ?? ["core", "cli", "desktop"];
if (!Array.isArray(packages) || !packages.every(pkg => typeof pkg === "string" && /^[a-z0-9-]+$/.test(pkg))) {
  throw new Error("Expected package directory names in input.packages");
}
const results = await Promise.allSettled(packages.map(async (pkg) => {
  const file = await tools.read_file({ file_path: "packages/" + pkg + "/package.json" });
  if (file.kind !== "text" || file.truncated) return { pkg, issue: "incomplete_read" };
  const manifest = JSON.parse(file.content);
  return { pkg, node: manifest.engines?.node ?? null };
}));

return results.map((result, i) => {
  if (result.status === "fulfilled") return result.value;
  if (result.reason instanceof SyntaxError) return { pkg: packages[i], issue: "invalid_manifest" };
  return { pkg: packages[i], issue: result.reason?.code ?? "read_failed" };
});
```

Scripts support top-level `await` and `return`. On completion, `output` carries a bounded JSON value and defaults to `null` when the script omits a return value. If the script fails after some calls have completed, the result also lists those completed calls; a call left unawaited at normal completion is reported as a `detached_promises` warning and cancelled. Only the findings for the three packages reach the model in this example. The current Session supplies the available tools and their return types. When a step needs model interpretation or a user choice, return the relevant evidence. For file changes, await `tools.edit_file` or `tools.write_file` to stage them. When the script finishes, the Web App shows every affected file and the complete diff in one approval. **Approve and apply** applies that batch. An accepted edit declaration inside the script means it has been staged.

### What belongs in `input`

A one-off script can put known parameters directly in its source. Once a script is proven and only its parameters change, the built-in can reuse the same JS with `{ code, input: { packages: ["cli"] } }`. The CLI accepts a small object through `--input-json` or an existing UTF-8 JSON parameter file through `--input-file`. The two commands below are equivalent when the file contains `{"packages":["cli"]}`.

```powershell
penguin codemode --file ./node-requirements.js --input-json '{"packages":["cli"]}' --json
penguin codemode --file ./node-requirements.js --input-file ./packages-to-check.json --json
```

`input` carries values known at invocation time, such as two evaluation identifiers and a threshold. The script retrieves the detailed records through the current Session's authorized tools and processes them in the sandbox. Copying a full report into `input` after the model has read it has already consumed that context. Once the script returns a few `case_id` or `session_id` values or paths, the next turn can read the evidence at those locations.

### Companion Skill outline

Ship one Skill named `codemode` through Penguin's installed-Skill discovery and on-demand loading mechanism. Its description helps the Agent recognize batch reads, paginated queries and joins. Its body needs to teach three things.

- **When to write JS.** Orchestrate when the loop condition, the arguments for the next call and the stopping condition can be stated in advance. Use a direct tool for a single query. Return evidence to the model when the next step requires interpretation or a trade-off.
- **Which entry point to use.** Call the built-in for one-off orchestration. A verified script can ship with the relevant Skill. The Agent can run it again from its Session terminal and change only `input`. A few identifiers can be passed directly.
- **What to return.** Return the findings, evidence IDs or paths, and any denied, failed or truncated items. Parallelize independent reads. Sequence dependent operations and writes with side effects. Use the returned location when a later turn needs to investigate one item.

The Skill teaches usage. The Session catalog at runtime determines tool names, arguments, return fields and eligibility to execute.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 1. How both entry points reach the same Session

The built-in obtains the Session from its tool call. The CLI registers a PRFC-0024 command with key `codemode` and bilingual help, reads the source and optional parameters on the caller's side, and submits a `CodemodeRequest` to the current run. Both entry points invoke one executor on the host. Submitting a script creates no new Session or additional model request. [CLI Modules](./PRFC-0024-cli-modules.md#guide-level-explanation)

- **Routing and authorization.** Agent subprocesses already receive `PENGUIN_PROJECT_ID`, `PENGUIN_AGENT_ID` and `PENGUIN_SESSION_ID` for routing. The host verifies Project access, Session ownership and the run's caller identity from trusted context. A CLI request must also demonstrate its origin in this run and enclosing tool call, for example through a host-issued short-lived credential or equivalent trusted channel. A general `PENGUIN_API_TOKEN`, caller-supplied IDs and values in `input` cannot establish that origin. The first-release CLI submits scripts only to its own active run.
- **Executing in the originating run.** The CLI uses the run's catalog, approval callback, cancellation signal and execution phase. A call from `exec_command` can enter the executor while the command is waiting, avoiding a queue behind the turn waiting for it. The outer shell invocation still undergoes ordinary approval. Tool processes started inside CodeMode inherit host-tracked ancestry. The host refuses re-entry from the same CodeMode call chain.
- **Returning a result.** After admission the host allocates an `execution_id` and the shapes below apply. The built-in places a `CodemodeResult` in its paired `tool_call_output`. CLI `--json` writes one JSON object of the same shape to stdout and sends diagnostics to stderr. The default display is human-readable. `completed` exits 0, and `aborted` or `fatal` exits 1. Invalid arguments, such as supplying both a file and `-`, exit 2. Pre-admission refusal exits 1, reports the stable code and a displayable sentence on stderr, leaves stdout empty and allocates no `execution_id`. Ctrl+C in the CLI cancels that execution. A disconnected CLI does not automatically resubmit a script.
- **When CodeMode is off.** An omitted `codemode.mode` or `mode: "off"` omits the built-in from the model-facing catalog. The host still re-checks that effective setting at execution time and before applying a file plan. Pre-admission refusal allocates no `execution_id`, emits no `codemode_begin` or `codemode_end`, and starts no worker: the CLI exits 1 with `codemode_disabled` on stderr and empty stdout, and a stale built-in `codemode` call receives a `fatal` `tool_call_output` carrying `codemode_disabled` without an `execution_id`.

In the CLI select exactly one script source, a file or standard input. Parameters may be omitted or supplied via either `--input-json` or `--input-file`. Both entry points accept only a JSON object for `input`, default it to `{}` when omitted and expose a read-only view for this execution. Both file options resolve within the caller's file access scope and honor protected-path rules. IDs and paths supplied as parameters are data. Using them to fetch records in the script still undergoes ordinary Session tool approval. Before starting a worker the host validates the type and serialized UTF-8 length of `input` against the 512 KB limit defined in this RFC. Invalid JSON, a wrong root type, oversized input or conflicting parameter sources cause CLI exit 2 before admission. The built-in reports an argument error. Neither dispatches a child call.

```ts
type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

interface CodemodeRequest {
  code: string;
  input?: { [key: string]: JsonValue };
}

interface CodemodeCallSummary {
  tool_call_id: string;
  tool: string;
  status: "ok" | "error" | "denied" | "cancelled";
  duration_ms: number;
}

interface CodemodeResult {
  execution_id?: string;
  status: "completed" | "aborted" | "fatal";
  output: JsonValue;
  output_truncated: boolean;
  files_applied?: number;
  completed_calls?: CodemodeCallSummary[];
  warnings?: { code: string; message: string }[];
  error?: { code: string; message: string };
}
```

`output` carries the returned JSON value. An absent top-level return maps to `null`. Any other value that cannot be represented losslessly as JSON finishes with `invalid_result`. Above the context budget, the host returns a valid JSON preview with `output_truncated: true`. Exceeding the hard limit finishes with `fatal` and `result_too_large`. Cancellation or refusal of the outer call yields `aborted`. An uncaught script error yields `fatal`. Both failure statuses carry `output: null` and an `error` with a stable code and a displayable message. A failed execution also carries a bounded `completed_calls` summary of the calls that finished before the failure. The summary tells the model which calls already completed so it can avoid repeating them; because it carries no arguments or raw intermediate payloads, it cannot replace re-reading their results. Independent submissions get distinct execution IDs.

`detached_promises` is not a failure. A script that returns while an unawaited call is in flight finishes with `status: "completed"`, its normal `output`, and a `warnings` entry with code `detached_promises`. The host cancels the outstanding calls, records them as `cancelled`, and the sidecar preserves that fact; these cancelled calls do not appear in `completed_calls`. Stable error codes used by `CodemodeResult.error` and nested rejections include `codemode_disabled`, `invalid_result`, `result_too_large`, `stalled_promise`, `approval_denied`, `approval_unavailable`, `plan_stale`, `plan_incomplete`, `sandbox_fault` and `worker_exited`; `detached_promises` is the corresponding warning code.

Given the package manifests in the example, either entry point should produce the following result. `cm_example` stands for the ID allocated to this execution.

```json
{
  "execution_id": "cm_example",
  "status": "completed",
  "output": [
    { "pkg": "core", "node": ">=24" },
    { "pkg": "cli", "node": ">=24" },
    { "pkg": "desktop", "node": null }
  ],
  "output_truncated": false
}
```

### 2. Sandbox, async calls and execution budgets

Each execution gets a fresh QuickJS-NG WASM instance in `node:worker_threads`. The host may reuse the compiled WASM module and workers. A script has ordinary JS computation and the explicitly injected Session interface. Filesystem, shell and MCP operations still run through the Session's Environment under the existing Agent Sandbox and Vault boundaries. The worker starts with an empty environment. Scripts cannot access the host filesystem, network, module loader or environment variables. [Agent Sandbox](./PRFC-0009-sandbox.md#what-gets-confined)

The script body runs inside a strict async function. Error locations map back to the submitted body. On a `tools` call the worker checks argument bytes before posting a message and returns `deferred.handle` from `vm.newPromise()` to the script. When the host replies, the worker settles that Promise and advances the script with `vm.executePendingJobs()`. Concurrent reads may finish out of order. File plan review starts after the VM has finished. [quickjs-wasi async API](https://github.com/vercel-labs/quickjs-wasi#promises-and-async-host-functions)

The host delivers cancellation into the VM, not only to the worker thread. A shared interrupt flag is polled by the QuickJS interrupt handler; if the worker does not exit within 100 ms, the host terminates it and releases the slot only after exit. A worker that exits before the script settles converges to `worker_exited` instead of leaving the execution pending. Reusing a worker starts a fresh VM and prelude: no pending Promise, sandbox state snapshot, tool closure or script state survives between executions. After the script starts and after each host reply (that is, after every VM drain), if the script still waits on a Promise while no tool call is pending and the VM has no timers or I/O, the execution fails with `stalled_promise` instead of waiting for the 300-second deadline.

The prelude (the bootstrap script inside the VM) freezes its built-ins (tools, console and discovery helpers) and exposes tools through a null-prototype object. The host validates every cross-thread message shape, runs the VM with a bounded heap and stack so out-of-memory and deep recursion surface as catchable script errors, and discards engine diagnostics written to inherited file descriptors instead of mixing them into host output. Model-visible stacks are normalized to `Name: message` frames with sandbox-internal frames removed and host paths redacted.

| Budget | Proposed default | Enforcement |
| --- | --- | --- |
| Instance memory and active JS time | 256 MiB and 30 seconds | The host watches active execution slices. If the worker survives an interrupt for 100 ms, terminate it. Release its slot only after exit |
| Script execution time | 300 seconds | Tool I/O, runnable JS and queuing count. File review takes place after the worker returns |
| Active and parked workers | 4 and 32 per process, respectively | Waiting releases the active quota. Parking and reacquisition are bounded, with a capacity error on exhaustion. Deployments can lower limits to fit available memory |
| Tool bridge | 200 calls per execution, at most 8 in flight | Limit arguments to 512 KB and a single tool result to 2 MiB. Queued work, approvals and dispatch honor Session cancellation |
| Source and output | 256 KiB of source, 16 MiB hard result limit, 10,000 estimated tokens of context | Check source before preprocessing and serialized payloads before crossing threads. Debug output has a separate 256 KiB character and 100,000-item limit and goes only to execution diagnostics |

Ordinary Environment tools default to 120 seconds and 16,000 characters. The shared executor owns the outer CodeMode clock and output budget. Both entry points must override those wrapper defaults. Nested tools retain their own timeouts and permissions. If the script ends with an unawaited tool Promise still in flight, the host cancels outstanding calls and returns a `detached_promises` warning on the completed result. Effects that have already occurred remain in place. The host does not replay the script.

The worker entry and WASM are offline assets of the executing host. The host bundled with the CLI, Server, Desktop (currently `asar: false`), HMR updates and remote-machine packages all need to resolve them. Load them on the first execution, not at host startup. A bundled or self-updating host keeps an in-memory copy so replacing the install directory cannot break a running Session. Acceptance runs a real read from a Windows archive, a POSIX archive and a packaged desktop build. Compatible HMR hands live Sessions and pending approvals over to the new module tree. Disposal of the owning Environment, an incompatible update or host shutdown cancels calls and releases workers. [Agent State](./PRFC-0015-agent-state.md#guide-level-explanation) · [Distro Channels](./PRFC-0021-distros.md#guide-level-explanation)

### 3. Tool catalog and structured results

Registration, direct calls and scripted calls use the Session's resolved tool definitions. `tools` is keyed by the actual tool ID. Names containing hyphens or other special characters use `tools["…"]`. `ALL_TOOLS` lists every script-visible tool as `{ name, description }`. `searchTools(query)` ranks the same catalog and returns names and summaries. `describeTool(name)` returns the parameter and result declarations in `.d.ts` form on demand. Discovery and invocation use the same names. Disabled tools, direct-only tools and `codemode` itself are excluded. The v1 catalog contains only the Session's permitted `read_file`, `edit_file` and `write_file` tools. `run_subagent` and `input_subagent` remain direct calls without script projections.

Structured results and permission to invoke a tool are separate decisions. Ordinary calls keep their streamed output. The host projects command and MCP results only when a caller explicitly requests structured data. Building the script catalog never runs a command or connects to an MCP server.

- `exec_command` and `input_command` report bounded output, truncation and process state. A running process supplies a `process_id` for subsequent interaction.
- An MCP result with `isError` set to true signals failure. On success, prefer `structuredContent` when present. Otherwise preserve the block array in order, strip binary payloads and keep text blocks separate.

Scripts receive only the image kind and MIME type when reading an image. The Agent uses a direct `read_file` call for image interpretation. The script declaration omits `prompt`.

```ts
interface SessionTools {
  read_file(args: { file_path: string; offset?: number; limit?: number }): Promise<
    | { kind: "text"; content: string; truncated: boolean; nextOffset?: number }
    | { kind: "image"; mimeType: string }
  >;
}
```

| Tool | Result available to the script |
| --- | --- |
| `read_file` | Text has no line-number prefix. Paging or clipping by the tool sets `truncated`, with `nextOffset` when paging can continue. An image returns its kind and MIME type. In the first release, use the existing direct image-read tool to show an image to the model |
| `edit_file`, `write_file` | Return `{ planned: true }` after validating and staging the new content. Validation failures reject the Promise |

Keep the existing fields of the AMSP wire `ToolDefinition`. Code-facing `outputSchema` and visibility metadata stay in local `ToolDefinitionConfig`.

Generate declarations with stable sorting and whitespace, escape external descriptions, and guard local `$ref` resolution. The compiler uses one fixed mapping: `const` renders as a literal and `enum` as a union of literals; `anyOf` and `oneOf` become `|`, and an `unknown` branch makes the whole union `unknown`; `allOf` becomes `&`, dropping `unknown` branches; a single `items` schema becomes `Array<T>` and `prefixItems` becomes a tuple; `integer` renders as `number`; object properties sort by name; `additionalProperties` becomes an index signature; tool and global descriptions become escaped JSDoc, while property descriptions become `//` comments. Unrepresentable types render as `unknown`.

- **Per-declaration budget.** An inlined input declaration is capped at 16,000 characters and renders as `unknown` beyond that. `describeTool` uses a separate, larger cap and marks a truncated result.
- **`$ref` budget.** A declaration expands at most 32 local `$ref`s; a cycle or an exhausted budget renders as `unknown`.
- **Inline selection.** Allow up to 3,000 estimated tokens for stable declarations of commonly used tools. Fill the budget by namespace in round-robin order, cheapest declaration first in each round. When a group's next declaration does not fit, drop that group and keep filling the remaining groups; mark a partially listed namespace `(some tools not listed)` and a fully omitted one `(tools not listed)`.
- **Guidelines.** Each declaration carries its tool's prompt guidelines. `describeTool` returns both declaration and guidelines for tools omitted from the inline budget.
- **Discovery and errors.** An unknown `tools.<name>` access fails with the closest matches and a hint to use `ALL_TOOLS`, `searchTools` or `describeTool`; it never falls through to a later "not a function" error.
- **Exposure, not activity.** Inline declarations are selected by exposure, not by the active tool set, so a model-side tool search that loads a tool does not rewrite the codemode description.

First-release `on` retains direct tools, so their visible schemas must be counted when estimating prompt cost. Reconnecting MCP and searching tools must not rewrite static definitions already sent in the conversation.

### 4. Approval and cancellation of nested calls

Both entry points submit the outer `codemode` call to the current run's approval path as a read-only operation. While preparing a plan, the worker can call `read_file` when the Session already permits that read. A read that needs a person returns `approval_unavailable`; the Agent can request the read separately before preparing the plan. The current filesystem remains the source for `read_file`.

The host validates and collects concrete `edit_file` and `write_file` operations. Each operation passes the Session policy and pre-tool hooks with its validated arguments. A hook denial or failure blocks the operation. The reply to a staged write is `{ planned: true }`. Ordered edits to one file are composed in memory. Shell and MCP tools require a reviewable description of their effects before they can join the CodeMode catalog.

After a successful script return, the host releases the Worker. If there are file changes, it sends one approval for the full diff, including removals and new files. Only a reviewer that can display the entire plan may answer the request. The batch needs explicit approval even in `allow-all`. No available reviewer returns `approval_unavailable`; refusal returns `approval_denied`. Failed scripts discard staged changes. A script with detached calls cannot submit a file plan.

Approval binds the exact previewed paths and contents. Before applying, the host checks the effective CodeMode setting and each target path, original content and mode against the preview. Turning CodeMode off while the plan is waiting returns `codemode_disabled`, and a changed target returns `plan_stale`. Individual files are replaced atomically. If an I/O error or cancellation interrupts the apply phase, `files_applied` reports how many files were written. Cancellation also withdraws a pending review. Compaction keeps its direct file handoff and declines CodeMode.

Clients explicitly opt in to file plan review. An ordinary approval callback alone cannot enable it. Reviewers keep approval delivery active between `codemode_begin` and `codemode_end`. The batch uses the existing approvals resource and has its own ID, linked to the enclosing tool call. Readers can replay the approval decision from the main Trace. [AMSP and Agent API](./PRFC-0018-amsp.md#guide-level-explanation)

### 5. Tracing, recovery and acceptance

Each admitted submission gets an `execution_id` and an `entrypoint` of `tool` or `cli`. Nested calls each have a `tool_call_id` and link through `parent_tool_call_id` when an enclosing tool call exists. `origin` always identifies only the chain of child Sessions.

| Source | Model messages in the main Trace | Execution attribution |
| --- | --- | --- |
| Built-in tool | The actual model `codemode` call and its paired, compact result | Link to that outer `codemode` call |
| Agent invoking the CLI from a shell | The actual model `exec_command` call and its output | Link to the shell call. The CLI emits only the final result and bounded diagnostics to its caller |

The main Trace records lightweight `codemode_begin`, `codemode_end` and approval decisions for model replay, status and decision history. The actual nested tool names, redacted arguments, timings and bounded output previews go to `<agentDir>/traces/<yyyy-mm-dd>/<sessionId>.codemode/<execution_id>.jsonl`. AMSP streaming uses the existing raw `event_msg` envelope. Full export, cleanup and fork must handle sidecars and their sensitive data. A single-file main JSONL import can only display the summaries and decisions it contains. A failed execution's paired result also carries the bounded `completed_calls` summary; it is redacted and capped like the sidecar previews, but a single-file import cannot reconstruct the sidecar from it. The summary is payload-free and remains an outer-orchestration record, so it does not relax Context isolation. Subagent usage is counted once in the owning Session. [AMSP and Agent API](./PRFC-0018-amsp.md#amsp) · [RSI Toolkits](./PRFC-0019-rsi-toolkits.md#guide-level-explanation)

A process interruption can leave a begin record without an end. Recovery shows an interrupted execution. Files already written remain on disk. Local variables expire with the invocation. Later turns use a returned `case_id`, `session_id` or path to read the relevant evidence through authorized tools. An `execution_id` identifies an execution record and cannot retrieve a live JS object.

First-release acceptance covers the following observable behaviors.

1. **Two entry points, three sources of code.** Run the manifest example in the same Session through the built-in, a CLI file and standard input. First omit `input`, then send the same object as a built-in argument, through `--input-json` and through `--input-file`. Compare `output`, terminal status, truncation and nested approvals, including success and partial denial. Execution IDs can differ. An invalid argument type, conflicting input sources or input over 512 KB must not dispatch child calls.
2. **Permissions and termination.** With CodeMode off or omitted, verify the built-in stays out of the catalog, both entry points refuse before admission with `codemode_disabled` and no `execution_id` (empty stdout on the CLI and a `fatal` built-in `tool_call_output`), and turning the setting off during a run or while a file plan awaits review also refuses with `codemode_disabled`. Also cover cross-Project access, missing trusted binding to the active run, CLI re-entry, a legacy approval client, full-diff approval, refusal, stale targets and Session cancellation. Refused tools must not execute. Compatible HMR preserves answerable approvals. Disposing the Environment closes all pending decisions.
3. **Traces and distribution.** An execution ID finds the nested calls for either entry point. Intermediate file contents stay out of model history, a single-file import replays the main conversation, and offline distributions can complete the same read.
4. **Context and runtime efficiency.** In Harbor, compare direct calls and CodeMode with the same model, tools and inputs. Report single reads, batch filtering and paginated joins separately. Check the findings and evidence item by item before comparing tool-output bytes reaching the model, input tokens, model requests and elapsed time. A 30% reduction in input tokens for batch workloads is a target to test. Measure tool-call count and elapsed time directly.

#### Exercising the first release with two Penguin evaluations

An Agent wants to know which cases regressed in this version. It can write the JS on the first occasion. Once the comparison ships with an evaluation Skill, reuse the same `compare-runs.js` with different `input` values. The script resolves the baseline and candidate identifiers to per-case results readable by this Session.

```json
{ "baseline": "run-41", "candidate": "run-42", "minScoreDrop": 5 }
```

Check the benchmark, model configuration and expected case and repeat counts before joining on `(case_id, run)`. For two successful cells, compare `baseline.score - candidate.score`. At or above `minScoreDrop`, return the case, both scores and the available `session_id` values. Report failed, missing, duplicate and unreadable records separately. If only aggregate scores are available, report the missing per-case evidence. Never average an incomplete matrix. [RSI evaluation contract](./PRFC-0019-rsi-toolkits.md#evaluation-contract)

| `case_id` | `run` | Baseline score | Candidate result | Expected at a threshold of 5 |
| --- | ---: | ---: | --- | --- |
| `C1` | 1 | 90 | 85 | Return a drop of 5 and both evidence locations |
| `C1` | 2 | 90 | 88 | This repeat falls below the threshold |
| `C2` | 1 | 80 | `failed` | Preserve `failure_code` and leave the score unknown |
| `C3` | 1 | 73 | Missing | Identify the gap on the candidate side |

The model can select the first run of `C1` and use its `session_id` to read the relevant Trace before explaining the cause. Acceptance requires both entry points to identify the same regressions, failures and gaps, with every available piece of evidence locatable. Measure output reaching the model and elapsed time at equal correctness.

## Invariants
[invariants]: #invariants

Per [PRFC-0022](./PRFC-0022-rfc-invariant.md#invariants), the six properties below are permanent concept-level invariants independent of implementation files. Changing any of them requires retiring it by name in a revision of this RFC and bumping the document version.

### Capability confinement

> Regardless of the underlying sandbox runtime, [the embedded code sandbox](./PRFC-0044-codemode.md#2-sandbox-async-calls-and-execution-budgets) still holds no implicit host authority, and every external side effect occurs solely through session-authorized tool bridges.

The tool interfaces injected for the current Session determine which external resources the script can access. The Agent Sandbox provides OS-level confinement for commands and file operations. These layers constrain script computation and tool execution respectively. [PRFC-0009](./PRFC-0009-sandbox.md#what-gets-confined)

### Fail-closed nested approval

> Whether a tool call originates from a direct turn or a nested script, every nested tool invocation through [the two-tier approval gate](./PRFC-0044-codemode.md#4-approval-and-cancellation-of-nested-calls) still traverses the session security policy, pre-execution checks, and human approval boundary in full, and fails closed whenever approval authority is missing or a decision cannot be obtained.

Code orchestration must never act as a bypass around session approval modes or project security policies, nor allow scripts to evade review via dynamically constructed arguments or self-recursion. Failing closed ensures wiring errors or unexpected states can never silently degrade into auto-approval.

### Context isolation and lossless replay

> No matter how many nested tool calls an orchestration script performs, raw nested arguments and intermediate outputs that the script did not select for its result still never enter the main session's [AMSP](./PRFC-0018-amsp.md#amsp) model message stream, and main-session model history remains losslessly reconstructible from main-trace model messages alone.

Both code mode's token compression and lossless replay of main-session AMSP model messages depend on strict separation between outer orchestration records and inner execution records. Mixing nested calls into the main session's AMSP model message stream would re-inflate context and break `tool_call` / `tool_call_output` pairing on replay.

### Subagent origin purity

> When a subagent invokes CodeMode, the [AMSP](./PRFC-0018-amsp.md#amsp) envelope origin chain still identifies only subagent session hops and never carries tool-level nesting identifiers.

Tool-level parent attribution and subagent session hierarchy are orthogonal and represented by separate fields. Preserving single-purpose origin semantics ensures routing, approval attribution, cost accounting, and trace lookups remain unambiguous across arbitrary nesting combinations.

### Error convergence

> Whether a sandbox script triggers a syntax error, runtime exception, out-of-memory fault, preemption timeout, bridge limit, or nested approval denial, every failure still converges into structured [AMSP](./PRFC-0018-amsp.md#amsp) records and never escapes the core engine boundary as an uncaught exception or destabilizes the host process.

In a multi-session host supporting in-process hot updates ([PRFC-0003](./PRFC-0003-plugin.md#hot-updates)), one faulty or hostile script must never crash the server or leave torn traces. Converging all sandbox failures into protocol records lets the model recover while keeping host and HMR lifecycles clean.

### Deterministic contract serialization

> While a session's effective tool catalog and exposure mode remain unchanged, the static declarations emitted by [the tool contract compiler](./PRFC-0044-codemode.md#3-tool-catalog-and-structured-results) still stay deterministic, and runtime progressive discovery never mutates static tool definitions in place.

Byte-deterministic serialization and immutable static tool surfaces are prerequisites for reusing upstream prompt caches across turns. Non-deterministic ordering or in-place tool-list edits would forfeit cache hits and undermine code mode's cost savings.

## Drawbacks
[drawbacks]: #drawbacks

- Orchestration takes script authoring, reading declarations and handling partial failure. A short task may consume more tokens. The first release defaults to off and retains direct tools when enabled.
- Starting the same script from an Agent's shell can add an `exec_command` approval and introduces the terminal's own output limit. If the shell first returns a `process_id`, use `input_command` to read from that same process until it exits. The built-in is a better fit for batch reads in conversation. Compare the two execution results before shell formatting.
- Applying several files can stop partway through an I/O failure or cancellation. Check the applied-file count and filesystem before retrying.
- Each built-in needs to keep its structured results and declarations in sync. Release checks must catch differences between fields a tool returns and the declaration the model reads.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

| Decision | Reason |
| --- | --- |
| Share a Session executor between the built-in and CLI | Tool catalogs, context and approval authority belong to the live Session. Using the same path gives a script the same decisions in conversation and at the terminal |
| Use a QuickJS-NG WASM worker | WASM can ship offline with the Node host. The worker supports cancellation and fault isolation. `isolated-vm` adds native ABI maintenance, `node:vm` lacks the required isolation boundary, and an additional container would duplicate Agent Sandbox deployment work |
| Prepare file changes before review | The user can inspect the complete diff and approve the exact batch. The Worker is released before the review starts |
| Access tools by their actual names in JS | Built-ins and MCP share a calling convention. Bracket notation handles special characters and keeps errors, approvals and Traces easy to match to the catalog |

## Prior art
[prior-art]: #prior-art

- Penguin browser automation combines a command, file or standard-input script submission, and an Agent Skill. CodeMode adopts its CLI conventions. Browser scripts operate on a page and CodeMode scripts orchestrate the current Session's tools. [CLI Modules](./PRFC-0024-cli-modules.md#guide-level-explanation)
- Cloudflare and Anthropic demonstrate models writing code to call tools, handling data in the execution environment and returning only the needed results. The Penguin-specific design work concerns Session identity, approval and Trace attribution. [Cloudflare Code Mode](https://blog.cloudflare.com/code-mode/) · [Anthropic on code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp)
- `quickjs-wasi` provides a host Promise bridge. Penguin must supply Session authorization, cancellation and resource accounting. External evaluation results and their scope appear in Motivation. [quickjs-wasi](https://github.com/vercel-labs/quickjs-wasi)
- pi CodeMode (`@earendil-works/pi-codemode` v1.0.4) runs model-written JavaScript in a QuickJS-WASM worker with only an explicitly injected tool surface (`tools`, `ALL_TOOLS`, output and discovery helpers, `store`/`load`, and configured globals) and no implicit host access (filesystem, network, timers or module loader). This revision borrows its interrupt delivery through a shared flag and VM interrupt handler, immediate failure of a Promise that can never settle, frozen prelude built-ins with host-side message validation, bounded declaration compilation with a per-tool cap, `$ref` budget and namespace round-robin selection, and lazy loading of the worker and WASM with an in-memory copy for self-updating installs. It records the storage shape for branch-scoped `store`/`load`, committed only on success, as future work. It also records what not to copy: script-controlled timeouts or output budgets, a fail-open hook path, base64 image injection, and tool-name rewriting that lets a declaration identifier diverge from the audited tool ID.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

1. Which Harbor workloads consistently reduce tool-output bytes reaching the model at equal correctness? Real Traces should establish the boundary between a single read and a batch workflow.
2. How should active worker count, parking limits and output budgets vary on desktops and in memory-constrained containers? Measure the defaults in actual distribution artifacts.
3. Which short-lived credential or trusted channel between the Agent subprocess and Session host fits local and remote deployments? Implementation must check its binding against the upstream authorization proposal and verify cross-Session refusal, expiration when the run ends and inheritance of call ancestry. [Authorization proposal #1875](https://github.com/Prism-Shadow/penguin-harness/pull/1875)
4. Should `completed_calls` remain the only failure-side recovery channel, or should a future `text()` API also preserve a bounded `partial_output`? Each option needs an AMSP pairing and sidecar redaction rule.
5. Which Penguin providers support grammar-constrained tool input for raw JavaScript, and what is the fallback contract when a provider does not?
6. Should branch-scoped `store`/`load` ship in v1.1? Stored values need approval, export and fork rules before they become a contract.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Tool exposure and MCP admission.** Evaluate `only`, deferred MCP exposure and `auto_enable_mcp_threshold`. MCP tools join the CodeMode catalog in a later revision once they have a reviewable effect description and on-demand admission alongside PRFC-0047, without eagerly connecting non-direct servers during catalog construction. Adopting `only` requires keeping the direct file handoff available to compaction. Count only inlined declarations and schemas still directly exposed when estimating the prompt budget. pi separates the active tool set from the exposure mode, lists only non-direct tools in `on`, and keeps deferred MCP connections in a separate bounded `mcp_servers` prompt section; adopting `only` should reuse that separation and the exposure-based listing rule in [§3](#3-tool-catalog-and-structured-results).
- **Cross-invocation result references.** A result reference identifies data only. Workflow retains the task state. The first release reads again by returned identifier. If a real workload produces expensive intermediate data that cannot be retrieved selectively, evaluate references with an explicit scope, quota and lifetime. Branch-scoped `store()` and `load()` would additionally need a write-permission contract, an atomic commit with the successful terminal state and restoration at the fork point. pi demonstrates the storage shape: a successful script appends `codemode-store` custom entries, and each branch replays only its own writes. Penguin still needs the approval, export and fork rules above.
- **Script syntax and output.** Consider erasable TypeScript or `image(ref)` if needed. An image reference must come from an approved read within this execution. Path inputs, if supported, must pass the same read approval. Grammar-constrained raw JavaScript input is a provider capability, not a contract; keep the JSON string path as the fallback.
- **Independent terminals.** Submission from an independent terminal using `--session <id>` is a separate future decision that needs explicit concurrent-write, cancellation and caller-identity semantics.

## Changes

### v1.0.0

- Initial draft defining the active Agent's CLI and built-in entry points, optional `input`, evidence lookup by identifier, companion Skill outline, per-call approval and Trace attribution. Workflow owns task scheduling and subagent coordination. A package-manifest example checks entry-point parity and a two-evaluation comparison tests context use and runtime efficiency.
- Added after the pi CodeMode review: failure-side `completed_calls`, `detached_promises` as a completion warning, a stable error-code list, VM-level interrupt delivery, stalled-Promise detection, prelude hardening, lazy worker/WASM loading, declaration compilation rules, fail-closed post-execution hooks, final-argument approval snapshots, sequential nested-call ordering, and nested usage attribution.
- Recorded pi CodeMode v1.0.4 in Prior art, including the patterns deliberately not adopted; failure results keep `output: null` but expose a bounded completed-call summary, and a reused worker must start from a fresh VM and prelude.
