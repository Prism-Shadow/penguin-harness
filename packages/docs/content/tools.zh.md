---
title: 工具与审批
description: 内置工具如何运行在同一套执行契约之下，每次调用如何经过审批、在 Trace 中留下审计记录，以及 MCP Server 如何接入。
---

PenguinHarness 刻意只提供一套极简的内置工具集。专用文件工具（`read_file` / `edit_file` / `write_file`）负责精确的读取和编辑，因为带行号的输出和精确字符串替换，比手写 `sed` 单行命令更可靠。Shell（`exec_command`）则是其他一切的通用兜底：运行程序、搜索、安装依赖。留下来的每个工具，都配得上它在 schema 上占用的 Token。

Environment 让每一次工具调用都走同一套共享契约，并集中处理收尾。本页先讲这套契约，之后依次介绍：各工具的配置字段、7 个内置工具和它们的后台行为、记录在 Trace 中的逐次调用审批，以及如何自定义工具集、添加 MCP Server。

## 执行契约

每个内置工具都实现同一个 `BuiltinTool` 接口（`packages/core/src/environment/tools/types.ts`）：

```ts
interface BuiltinTool {
  name: string;
  definition: ToolDefinitionConfig;
  detachable?: boolean; // has a background form a running call can be moved to (exec_command, run_subagent)
  execute(
    args: Record<string, unknown>,
    ctx: ToolExecutionContext,
  ): AsyncGenerator<AmspRecord, ToolResult | void>;
}

interface ToolExecutionContext {
  workspaceDir: string;
  toolCallId: string;
  signal?: AbortSignal;
  detachSignal?: AbortSignal; // fires when the host asks this call to continue as a background task
  approve?: ApproveFn; // forwarded to tools that spawn child Sessions (approval inheritance)
}

interface ToolResult {
  status?: ToolStatus; // the tool's self-reported result status (lowest priority, see below)
  note?: string; // terminal marker appended outside the output budget (e.g. exit code)
  images?: string[]; // data-URL images, appended after the text output
}
```

工具本身只产出 `partial_tool_call_output` 增量，收尾由 Environment 集中处理：

- 流式分帧（start / stop），以及 `tool_call_id` 的全程传递；
- 超时控制，以及输出超过 `maxOutputLength`（默认 16000 字符）后只保留头部和尾部的截断；
- 结果 `status` 的优先级：用户中断 > 超时 > 工具抛错 > 工具自报。用户中断让调用以 `aborted` 结束，输出为已产出的内容加上中断提示；超时或抛错让调用以 `fatal` 结束；
- 输出永不为空：调用既没有产出文本也没有 note 时，用 `[no output]` 代替；
- `note`（例如退出码）和图片不计入输出预算、直接追加在末尾，因此截断长输出也不会丢掉终止标记。

截断时预算一分为二，头部窗口实时流出。收尾时，Environment 会发出 `[output truncated: kept first H and last T of C chars]` 标记，随后跟上尾部窗口。这个总数 `C` 能帮模型判断[恢复文件](#过长输出恢复)值不值得读。如果输出超过头部窗口、但在预算之内结束，收尾时会原样刷出，不加标记。

工具和 Environment 都不会向引擎抛异常。错误会转成模型能读懂、能据此作出反应的 `tool_call_output` 消息。参数不符合工具要求的调用会以 `fatal` 结束，全部输出就是一份纠错指南：

- 错在哪里；
- 实际收到的参数名，并指出哪些是未知的；
- 从 schema 复述出来的工具参数；
- 一次正确调用应有的结构。

只凭这份输出，就足以修好这次调用。消息结构见 [AMSP 记录](/amsp-records)。

### 过长输出恢复

Agent Session 中的工具文本超过 `maxOutputLength` 时，模型、Web App 和 CLI 收到的仍是同样的头部和尾部窗口、带计数的截断标记和终止标记。「用户可见输出等于模型可见输出」这条流式不变量保持不变。

在这个可见上限之外，Environment 会追加一条简短的归档状态或路径 note，并保存一份归 Session 所有的恢复文件。文件里保存单次调用归档预算内的精确原文，超出部分则是限定大小的头部和尾部窗口。它是 Environment **收到的完整文本**：命令会话或子 Agent 会话这类生产者，可能已经在自己有限的未读缓冲区里，把溢出内容替换成了 `[... N chars of earlier output dropped ...]` 标记，在那之前丢失的文本，归档无法找回。

普通的多行归档，Agent 用现成的 `read_file`（`offset` / `limit`）读取。要读字节尾部或超长行，它会构造针对性的 shell 命令，比如 `rg` 或 `tail`；没有专门的取回工具。

note 里带一个普通绝对路径，总是括号内的最后一个元素。在 Windows 上路径使用正斜杠：`exec_command` 经 Git Bash 运行，Node 的 fs API 也接受正斜杠，所以同一种写法在 JSON 工具参数和 shell 命令里都能用。POSIX 路径原样保留，Session 路径本来就是普通绝对路径（从不带 `\\?\` 前缀），因此更换分隔符不会丢失任何内容。和其他路径一样，里面有空格时，在 shell 命令中要加引号。

core 为模型拼出的每一条路径都遵循同一写法规则：

- 系统提示词中的 App Data Dir / CWD 行；
- `[attached image/file: …]` 行；
- 目标模式的 goal 文件行（SDK 里的 `modelVisiblePath`）。

| 属性 | 恢复文件的行为 |
| --- | --- |
| 位置 | `scratchpad/<session-id>/truncated-tool-output/`，位于 Session 之下 |
| 创建 | 只在实际发生截断后才创建 |
| 权限 | 平台支持时设为私有 |
| 单次调用大小 | 最多 8 MiB；生产环境的字节上限还要再低 1 字节，保证 `read_file` 始终低于 8 MiB 的扫描上限 |
| 更大的输出 | 限定大小的头部和尾部窗口，中间带有明确的缺口标记 |
| 配额 | 只按单次调用计：Session 没有总字节数或文件数配额；并发捕获时，每次捕获各自最多保留一次调用的预算 |
| 生命周期 | 跨 Task、运行时销毁和 Session 恢复都可读，直到显式删除 Session 才随整个 scratchpad 一起移除；归档没有单独的清理机制 |

> [!WARNING]
> 恢复文件里是 Environment 收到的未经脱敏的工具文本。如果工具不小心读到凭据或其他敏感数据，磁盘上的本地副本会从可见窗口扩大到整个归档预算。

Trace 不会再存一份这些内容，但会记录展示给模型、Web App 和 CLI 的同一个绝对 Session 路径，这会暴露宿主的数据根目录布局。

归档写入失败不会改变原工具的 `status`。可见 note 和 stderr 警告只带一个简短的错误码（stderr 上另有工具名），从不带路径，也不带原始错误信息。

## 配置字段

每个工具由一个 `ToolDefinitionConfig` 描述：

| 字段 | 含义 |
| --- | --- |
| `name` | 工具名，与模型的 `tool_call.name` 对应 |
| `description` | 交给模型的工具描述 |
| `parameters` | 参数的 JSON Schema |
| `permission` | `"r"` 只读 / `"rw"` 读写 |
| `forModel` | `"vision"` / `"text-only"`：按 Session 模型的类别选用。省略表示对所有模型可用。没有内置条目设置它，因为 `read_file` 要同时服务两类模型 |
| `timeoutMs` | 单次调用超时（毫秒），默认 120000；`<=0` 表示禁用 |
| `maxOutputLength` | 输出长度上限（字符）；`<=0` 表示禁用 |
| `call_description` | 针对 `parameters` 中声明的 `description` 调用参数的逐工具开关（开启时必填）。缺省表示保留；`false` 则在组装时从 schema 中移除这个属性和它的 `required` 条目 |

## 内置工具

内置工具共 7 个，通过 `packages/core/src/environment/tools/registry.ts` 组装：

| 工具 | 权限 | 超时（ms） | 用途 |
| --- | --- | --- | --- |
| `exec_command` | rw | 120000 | 在 Workspace 中执行 shell 命令（有 bash 的环境通过 `bash -lc` 执行），流式输出 stdout/stderr |
| `input_command` | rw | 120000 | 通过 `process_id` 操控命令会话：写入 stdin、发送 Ctrl-C、轮询输出，或终止会话（`kill: true`） |
| `read_file` | r | 60000 | 读取文本文件，返回带行号（`cat -n`）的窗口，按 offset/limit 分页；或读取图片（路径或 URL）返回图片内容；对纯文本模型，由 `vision_model` 用文字描述图片 |
| `edit_file` | rw | 30000 | 在已有文件中精确替换字符串，并回显变更的 diff |
| `write_file` | rw | 30000 | 创建或覆盖整个文件，必要时自动创建父目录 |
| `run_subagent` | rw | 600000 | 把一个自包含的子任务委托给同一 Workspace 中的子 Agent |
| `input_subagent` | rw | 600000 | 轮询后台子 Agent、在运行中向它插话、停止它当前这次运行，或用后续 Prompt 继续对话 |

已有 Agent 保存的 `tools.builtin` 列表与写入时完全一致；设置界面可以编辑条目，但不会新增。因此：

- 在这套工具集出现之前创建的 Agent，不会自动获得后续新增的工具（例如文件工具）和新增的参数（`run_in_background`、`kill`、`abort`）。
- 已删除工具（`kill_command`、`kill_subagent`、`read_image`、`describe_image`）的条目不再参与组装。模型调用这类工具，会得到标准的未知工具错误。
- 在 `read_file` 支持图片之前保存的条目，仍保留旧的描述和超时，尽管背后的实现已经能读取图片。

要采用当前的定义，需要手动编辑 Agent 的 `system_config.yaml`，并从 `packages/core/src/state/default-config.ts` 的默认配置中复制相应条目。Agent 设置页上的**更新内核**只有在 **工具** 标签页不存在、或仍是未经编辑的旧默认值时才会重写这份列表；**还原为默认配置**则会始终重写，但会把整个配置一并重置。见[内核更新](/configuration#内核更新)。

### 调用描述

命令类和子 Agent 类工具（`exec_command`、`input_command`、`run_subagent`、`input_subagent`）都接受一个 `description` 参数：由模型撰写的一句话，说明这次调用正在做什么，CLI 和 Web App 会在调用执行期间显示这句话。

这个参数在 `system_config.yaml` 中声明为每个条目 `parameters` 里的一个普通 `description` 属性，因为工具 schema 完全存放在可编辑的配置里。它在配置中是 **必填** 的，因此凡提供这个参数的工具，模型总会给出值。前端可以从 schema 直接确定调用的展示形式，而不必在参数流式传来的过程中猜测；同时要求模型最先输出这个参数。

每个条目的 `call_description` 字段控制整个功能。字段缺省表示保留；`call_description: false` 会在组装时从 schema 中移除这个属性及其 `required` 条目。这个变更只发生在内存里，YAML 文件本身不会改动。

文件工具不接受这个参数，因为它们的 `file_path` 已经说明了调用在做什么。

### 命令会话

`exec_command` 先在前台等待。如果命令在 `yield_time_ms` 内没有结束，就转入后台，调用返回目前的输出和一个 `process_id`；此后由 `input_command` 操控。设置 `run_in_background: true` 后，`exec_command` 跳过前台等待：调用立即返回 `process_id`；进程退出时，结果会以一条自动用户消息的形式送达（参见[后台完成回报](#后台完成回报)）。

带 `kill: true` 的 `input_command` 可以终止以任一方式启动的会话。进程是真实的操作系统对象，终止就是真的销毁，因此「终止」是访问工具的一个参数，而不是一个独立的工具：

```text
exec_command(cmd)
  ├─ finishes within the foreground window (yield_time_ms, default 60000)
  │        ──► full output (+ an exit-code or signal note when it failed)
  ├─ still running ──► backgrounds, returns output so far + process_id
  │                  │
  │  input_command(process_id[, chars]) ──► write stdin / send Ctrl-C / poll
  │                  └─ loop until the command exits
  └─ run_in_background: true ──► returns process_id immediately
                     └─ on exit: completion report arrives as a user message
     input_command(process_id, kill: true) ──► SIGTERM the process group (SIGKILL after a grace period)
```

正常退出的命令不附加任何注记。非零退出会附加 `[exit code: N]`，因信号终止会附加 `[terminated by signal S]`；两种情况都以 `completed` 结束调用，因为退出状态是命令的结果，不是工具的失败。`fatal` 留给工具自身的失败：超时、spawn 出错、抛出异常。

工具参数（显式键）：

```ts
// exec_command
{
  cmd: string;             // required: the shell command to run (also accepted as `command`; the schema names only `cmd`)
  workdir?: string;        // working directory; defaults to the Workspace root, relative paths resolve against it
  yield_time_ms?: number;  // foreground wait; default 60000, minimum 250, capped below the tool timeout
  run_in_background?: boolean; // true = return process_id immediately; completion arrives as a user message
  description: string;     // required while call_description is on: one sentence shown to the user while the call runs, emitted first
}

// input_command
{
  process_id: string;      // required: the command-session id returned by exec_command
  chars?: string;          // characters for stdin; send "\u0003" alone to deliver Ctrl-C; empty = poll only
  kill?: boolean;          // true = terminate: kill the whole process group, return undelivered output, remove the session
  yield_time_ms?: number;  // wait; defaults 250 for writes, 110000 for empty polls (one poll waits out most builds; pass a smaller value to peek)
  description: string;     // required while call_description is on
}
```

**Shell：** 只要有 bash，命令就通过 `bash -lc` 执行，系统提示词会告诉模型当前使用的是哪个 shell。`PENGUIN_SHELL`（可执行文件名或路径）在所有平台上都能覆盖这个选择。否则按以下顺序挑选 shell：

- POSIX 上：先找 PATH 中的 `bash`，再找常见的 bash 绝对路径，然后是 `$SHELL` 登录 shell，最后是 `sh`。
- Windows 上：先找 PATH 中非 WSL 启动器的 `bash`（例如 Git for Windows），然后是内置的 MinGit bash，然后是 `pwsh`，最后是 `powershell`。

**Ctrl-C：** 在 POSIX 上，Ctrl-C 向会话的进程组发送 `SIGINT`，中断前台命令。Windows 无法向通过管道连接的子进程发送控制台信号，因此 Ctrl-C 在这里变成硬杀整个命令会话树（`taskkill /t /f`）：前台命令及其启动的所有子进程一并终止，而不只是中断前台命令。

### 文件工具

`read_file` / `edit_file` / `write_file` 是 harness 自己的代码，但它们的每一次文件系统效果——stat、读取、原子写入、列目录、解析符号链接，以及 `read_file` 下载图片 URL——都经一个文件系统端口执行。相对路径以 Workspace 为基准解析，也允许绝对路径。符号链接会解析到它指向的文件：读取、编辑和写入都作用于目标文件，链接本身仍是链接。`read_file` 拒绝读取机密存储 `.vault.toml` 和 `.project_config.toml`：无论文件位于哪个目录、路径是否经过符号链接，都按文件名匹配。

在被[沙盒](/settings#沙盒)封禁的 Session 里，这个端口是一个助手进程，由包裹命令的同一个 confiner 包裹：harness 以内联程序启动一个 Node 进程（`node -e …`，只用内置模块，因此无需随 bundle 分发任何文件），策略与范围（Workspace 与 Session 的 scratchpad）与命令相同，工具的各项操作以 JSON 行经它的 stdin / stdout 往返。文件工具能做的于是与命令完全一致：约束 Session 命令的后端同样约束它们，屏蔽路径也不例外，下载遵守网络档位。每个 Session 一个助手：在第一次受封禁的文件操作时启动、此后复用，Session 的策略改变或助手崩溃后重新启动，调用被中止时被杀掉（沙盒可能正卡住这次操作），随 Session 一起结束。被拒绝的写入以内核的权限错误返回，工具点明是沙盒所为，让模型换一条路再试：

```text
Failed to write "/etc/hosts": EROFS: read-only file system, open '/etc/hosts' — refused by this session's sandbox, which does not allow that here.
```

WSL 后端下，助手在发行版内运行，初始化时已把 `nodejs` 装进发行版：Windows 盘符路径在进入时映射为 `/mnt/<盘符>` 的写法，返回时还原。在 `nodejs` 加入软件包列表之前初始化的发行版需要重新初始化。没有沙盒时（SDK 或 CLI 独立运行，或沙盒关闭），端口就是 harness 进程本身，文件工具与 shell 工具一样以用户的完整权限运行。

`edit_file` 和 `write_file` 在服务器进程内按文件串行执行，串行键取文件的真实路径，因此符号链接与其目标算作同一个文件。并行编辑同一文件时，会依次应用各次修改；如果前一次编辑已经移除了某个 `old_string`，后续编辑将匹配失败，而不是覆盖前面的修改。其他进程的写入不受这把锁约束。

`read_file` 除文本外还能读取图片。魔数或扩展名表明是图片的文件走图片分支，`file_path` 中给出的 http(s) URL 也一样；URL 只能用作图片来源。格式只按文件字节（魔数）判定：不超过 5MB 的 png、jpeg、gif 或 webp 才会被读取，其余格式（如 SVG、HEIC 照片、改了扩展名的网页）一律拒绝，并提示先转换为 PNG 或 JPEG。扩展名和响应的 content-type 都不决定格式。

返回什么取决于 Session 模型的 vision 标志：

- 支持图片的模型会直接拿到图片内容，文字输出只有一行，给出格式和字节大小，例如 `image/png, 123.4 kB`。供应商随后拒绝这次请求时，引擎会去掉图片重发（见[可重试失败与致命失败](/agent-loop#可重试失败与致命失败)），并在工具输出中留下一句固定说明，写明图片已去掉；供应商的报错原文经重试输入的 `[request_error]` 行到达模型（见[自动重连](/agent-loop#自动重连)）。
- 纯文本模型则由 Project 的 `vision_model` 回答 `prompt`（默认是一段详细描述），以工具文字输出的形式流式返回。图片本身不会进入这个 Session 的历史。视觉模型拒收图片时，工具输出会附上同样的原因与建议。未配置 `vision_model` 时，在纯文本 Session 中读取图片会失败，并提示用户到模型设置中选择一个。参见[模型与供应商](/models)。

走哪个分支由 `VisionDescriberService` 决定；SDK 只在纯文本 Session 时才向 Environment 注入它，因此一条配置（不带 `forModel`）即可同时服务两类模型。支持图片的模型拿到的 `read_file` 不带 `prompt`：组装时在内存中把这个参数从 schema 里移除，与 `call_description: false` 移除 `description` 的做法相同，YAML 文件本身不会改动。

```ts
// read_file — cat -n style output (line number, tab, content) for text; overlong single lines
// are truncated, and binary content that is no supported image (NUL bytes) is rejected with
// advice to use the shell. An image (or an http(s) URL) returns image content or a text
// description instead, and ignores offset/limit.
{
  file_path: string;       // required: absolute, or relative to the Workspace; an http(s) URL for an image
  offset?: number;         // 1-based line to start from; default 1
  limit?: number;          // max lines returned; default 2000 — a trailing note points at the continuation
  prompt?: string;         // text-only models only: a question about an image, answered by the vision_model; default: a detailed description
}

// edit_file — the file must exist; old_string must occur exactly once (or set replace_all);
// success echoes "Replaced N occurrence(s)" plus a git-style unified diff of the changed
// regions (one hunk per site, nearby sites merged; replace_all storms are capped at a few
// hunks plus an "…and N more replacements" note).
{
  file_path: string;       // required
  old_string: string;      // required: exact text to replace, including whitespace/indentation
  new_string: string;      // required: must differ from old_string
  replace_all?: boolean;   // replace every occurrence; default false
}

// write_file — creates parent directories as needed; reports "Created" vs "Overwrote" with
// lines/bytes. An overwrite also shows a small unified diff against the previous content,
// or a one-line +X/−Y summary when the change is large.
{
  file_path: string;       // required
  content: string;         // required: full file content; an empty string creates an empty file
}
```

### 子 Agent

`run_subagent` 把一个能用单条 Prompt 完整描述的子任务交给子 Agent。它的两阶段流程与命令一致：前台窗口期（默认 60000ms，即 1 分钟）过后，子 Agent 转入后台并获得一个 `subagent_id`。此后它与 `run_in_background` 启动的任务一样自行运行：完成时以一条自动用户消息送达，审批请求直接交给用户。模型无需轮询；用 `input_subagent` 空轮询只能看到中间输出，发消息则可以插话。

`input_subagent` 覆盖四种操作：

1. `prompt` 为空表示轮询：最多等待 `yield_time_ms`，返回子 Agent **最近一次完整回复**，即对它上一次发言的幂等快照，而不是增量式的逐段取回。
2. 子 Agent **运行中**时发送的 `prompt`，会在运行途中注入一条插话消息。这与用户在主会话中插话是同一机制：消息会在子 Agent 的下一步以 `[user_steering]` 到达，记入子 Agent 的 Trace 时发送者标记为 `parent_agent`。
3. 子 Agent 空闲时发送的 `prompt`，会在同一 Session 中开启一轮后续对话。
4. `abort: true` 只停止子 Agent **当前这次运行**。Session 保留下来，仍可插话和继续对话；配合 `prompt` 使用，则中断当前运行并把它引向新的方向。

**发消息从不等待子 Agent 的工作。** 带 `prompt` 的调用在消息送达后立即返回，并用一行说明发生了什么：已作为插话排队、已开始后续一轮，或已中断并改道。消息所在的这一轮结束时，会以一条自动用户消息送达完成通知；这一轮里子 Agent 的审批请求直接交给用户。只有 `prompt` 为空的轮询会等待，因此 `yield_time_ms` 只对轮询生效。等待较久的轮询可以像其他耗时调用一样[转入后台](/chat#把工具调用转入后台)。

设置 `run_in_background: true` 后，启动调用跳过前台窗口，立即返回 `subagent_id`；与窗口结束后一样，模型发起的每一轮结束时，都会以一条自动用户消息送达完成通知。从面板启动的轮次、以及经显式 abort 结束的轮次则保持静默（参见[后台完成回报](#后台完成回报)）。

子 Agent **没有对应的 kill 操作**。与主 Agent 的 Session 一样，子 Agent 的 Session 永不销毁。释放一个空闲 Session 只是腾出它的槽位；已释放的 `subagent_id` 再次收到消息时会**自动复活**，模型和面板共用同一条恢复路径。

Web App 的子 Agent 面板用**与主对话相同的输入框**（子 Agent 变体）操控选中的子 Agent，包含：

- 消息正文；
- Skill 和斜杠 Skill 命令；
- 思考等级选择器，从子 Session 的下一次 LLM 请求起固定它的思考等级；
- 上下文环，显示子 Agent 自身的用量；
- 模型锁定徽标；
- 审批模式选择器，修改的是父 Session 的模式，因为子 Agent 的审批正是按这个模式判定。

无论子 Agent 处于什么状态，消息都是发给它的用户输入：运行中就是插话，空闲时就是一轮后续对话，Session 已释放时就是**复活**。复活子 Agent 时，服务器会恢复子 Session（连同它自己的历史、模型和 Workspace）并重新接管，对话就这样继续下去。操作按钮的停止形态只中止子 Agent 当前这次运行。这一切都通过与 `input_subagent` 相同的核心通道完成；面板上的运行中标记跟随的是服务器端子 Agent 的实时状态，而不是对话记录。

```ts
// run_subagent
{
  prompt: string;          // required: the complete subtask (all context + the exact final output expected)
  agent_id?: string;       // the child Agent; defaults to the current Agent
  model_id?: string;       // the child Session's model, paired with provider; omit both to inherit the parent Session's model
  provider?: string;       // the provider group model_id belongs to; required whenever model_id is given
  thinking_level?: string; // "low" | "medium" | "high" | "xhigh" | "max"; omit to inherit the parent Session's level
  yield_time_ms?: number;  // foreground wait; default 60000
  run_in_background?: boolean; // true = return subagent_id immediately; completion arrives as a user message
  description: string;     // required while call_description is on
}

// input_subagent
{
  subagent_id: string;     // required: the background Subagent id returned by run_subagent
  prompt?: string;         // steering interjection while the child runs; a follow-up round while it is idle; empty = poll only
  abort?: boolean;         // stop the child's CURRENT run (session kept; the aborted round sends no completion report); with a prompt: interrupt and redirect
  yield_time_ms?: number;  // how long an empty poll waits (default 10000); a call with a prompt returns at once
  description: string;     // required while call_description is on
}

```

- 深度上限为 1：子 Agent 不能再派生另一个子 Agent。
- 子 Session 跟随父 Session，而不是 Project 的默认值：模型（除非 `model_id` / `provider` 另有指定）和 Workspace 都取自父 Session。
- 思考等级同样跟随父 Session，除非 `thinking_level` 另有指定（成本低的机械性子任务用低等级，困难的分析用高等级）。子 Session 从创建起就继承父 Session 的等级；父 Session 没有显式设置时，继承的则是它当前上下文开启时的等级。父 Session 在对话中途设置的等级不会向下传递。
- 子 Session 继承父 Agent 的审批回调，因此审批模式跟随父 Session。
- 子 Session 拥有自己的 Trace，父 Session 通过一个 `subagent` 指针事件与它关联。子 Agent 的消息带 `origin` 标签流回父 Session 的消息流。参见 [Session 与 Trace](/sessions-and-traces)。

### 后台完成回报

用 `run_in_background: true` 启动的任务、前台窗口结束时仍在运行的 `run_subagent`，以及用户在 Web App 中从调用卡片[转入后台](/chat#把工具调用转入后台)的运行中调用，完成时都会以一条**由 harness 注入的用户消息**报告。模型无需轮询。

用户转入后台的调用，会在自己的结果里说明这一点。这条提示告诉模型不要再过问这项工作（不要轮询、不要输入），转去做别的工作或结束本轮。用户把它转入后台，正是为了让模型别再跟进；完成通知会自行送达。

消息以一个 `[background_task_done]` 标记块开头（包含 kind、id、status 和一行细节），随后是执行的内容和输出，上限 4000 字符：命令取尚未送达输出的末尾；子 Agent 则取它最近一次完整回复的结尾。成功完成的子 Agent 的报告末尾附有复用提示：相关的后续工作用 `input_subagent(subagent_id="…", prompt=...)` 交给同一个 Session，以保留它的对话历史；在窗口内跑完的 `run_subagent` 结果、以及看到运行完成的轮询，也附有同样的提示。Web App 把这个块显示为可折叠的通知。消息的 `text` 载荷带有 `sender: "harness"`，在 Trace 中以此与真人输入区分（参见 [AMSP 记录](/amsp-records)）。

报告何时送达取决于 Session 的状态：

- **Task 正在运行：** 报告搭乘下一个轮次边界送达。已经在流式输出的最终回复不会错过它；Task 会再多走一轮来作出反应。
- **Session 空闲：** 托管服务器会启动一个新 Task 来承载报告。SDK 嵌入方可以通过 `Session.onBackgroundNotice` / `takeBackgroundNotices` 订阅，或者让报告前置到下一次运行的开头。

以下情况不发送报告：

- 通过 `input_command` 的 `kill` 终止的命令：那次调用自身的结果已经说明了结局；
- 经显式 `abort` 结束的子 Agent 轮次：发起 abort 的调用方会直接读到结局；
- 用户从子 Agent 面板发起的轮次：这是用户与子 Agent 自己的对话。回答文本会留在面向模型的缓冲区里，供下一次轮询使用。报告只覆盖**模型发起的轮次**：`run_subagent` 的那一轮（直接在后台启动，或窗口结束时转入后台），以及 `input_subagent` 的消息开启或插话的轮次。

**停止不等于失败。** 有意终止的命令报告 `status: stopped`，标记块里会直白地写明：没人要求就不要重启它。有意为之的停止包括：

- 用户在 Web App 进程列表里按下**停止**按钮；
- 外部发来的停止信号（`SIGTERM` / `SIGINT` / `SIGHUP`），例如在同一进程组的终端里按 Ctrl-C、执行 `pkill`，或 supervisor 关闭开发服务器；
- harness 自己强制执行的停止，例如容量驱逐或空闲回收。

对话确实需要知道：它启动的开发服务器已经停了。如果写成 `failed`，读起来就像一次崩溃，而对崩溃的开发服务器，合理的反应是重新启动，这恰恰推翻了刚刚有人要求的停止。`failed` 只留给无人要求的结果：spawn 错误、非零退出、硬杀，以及 OOM kill、segfault 这类故障信号。

后台子 Agent 的生命周期独立于启动它的调用：

- **中止：** 中止范围属于它自己。针对单次运行的 `abort` 只结束一轮；Session 本身只在父 Session 结束时才结束，即便曾因容量压力释放过，也仍可复活。
- **消息：** 通过发起它的 Session 实时流式传到前端，走的是与前台窗口相同的带 origin 标签的通道。
- **审批：** 由发起调用自己的审批回调处理，回调会一直挂载。因此 `allow-all` 方式启动的子 Agent 可以无人值守运行；即使失败，也会以 `status: failed` 报告收尾，而不是让子 Agent 无限期等待。

### 后台会话上限

| Session 类型 | 上限 | 驱逐策略 |
| --- | --- | --- |
| 命令会话 | 64 | 满员时优先驱逐已退出的会话；否则终止并驱逐最近最少使用的会话 |
| 子 Agent 会话 | 8 | 只驱逐已完成的会话，绝不驱逐运行中的会话；没有空间时直接拒绝创建 |

## 审批

每个完整的 `tool_call` 都恰好对应一次审批决策：

```ts
type ApprovalDecision = "allow" | "deny" | "forbidden"; // "forbidden" = the command policy's veto
// `context.reason` is set when a command-policy `ask` rule matched: the call needs a person.
type ApproveFn = (
  toolCall: AmspRecord<ToolCallPayload>,
  context?: { reason?: { kind: "policy"; rule: string } },
) => Promise<ApprovalDecision>;
```

| 入口 | 行为 |
| --- | --- |
| SDK | 每次调用 `session.run` 时传入 `approve`。若不注入，引擎默认拒绝所有调用，因此无人值守时不会有任何操作获得批准。带着 `context.reason` 到来的调用命中了 `ask` 规则，应交给人决定，而不是按模式作答；忽略第二个参数的回调会像对待其他调用一样决定它 |
| CLI | `--approve` 有四种模式：`allow-all`（默认）、`deny-all`、`read-only`、`always-ask`。`read-only` 自动批准 `permission: "r"` 的工具，其余交给人工处理。这个标志设置 CLI 所驱动的服务器端 Session 的审批模式；不设置时，运行在 Agent 命令里的 CLI 会继承调用方 Session 的模式 |
| Web / Server | 同样四种模式，按 Session 各自设置。每次决策都从数据库重新读取模式，因此改动立即生效。工具的 `r` / `rw` 取自运行上下文的工具集，因此权限改动在下一次轮换（压缩）时生效。人工决策通过 API 传入 |

[命令策略](/configuration#命令策略)打开后位于审批模式之上；Project 配置里没写 `enabled = true` 时它是关闭的。`action: deny` 的规则把命中的调用当场以 `forbidden` 拒绝，不询问任何人；`action: ask` 的规则把命中的调用带着策略原因交给审批回调，服务端在 `deny-all` 以外的所有模式下都把它交给人决定（`deny-all` 下仍拒绝），所以即使在 `allow-all` 下，`gh pr merge` 也会停下来等人点一下。服务端把这样的调用作为普通的 `approval_request` 推送，附带 `reason: { kind: "policy", rule }`，Web App 的审批卡片会以一行弱化文字写明是哪条规则。无人值守的 Session（组织的工位与工单）无人可问，会当场拒绝这类调用。

已安装的 pre-tool-use 钩子先于审批回调生效。钩子返回 `deny` 会直接拒绝调用，返回 `allow` 会直接批准，两者都不询问；但命令策略对它所匹配的调用依然说了算：命中 `deny` 规则的调用保持禁止，命中 `ask` 规则的调用仍交人决定，哪怕钩子已经放行。参见 [Pre-tool-use 钩子](/agent-loop#pre-tool-use-hook)。

被拒绝的调用会收到一条合成的 `aborted` `tool_call_output`，供模型据此作出反应。文案会指明决策方：

| 决策方 | 输出 |
| --- | --- |
| 人工或审批模式（`deny`） | `Tool call denied by user.` |
| 命令策略（`forbidden`） | `Tool call denied by policy.` |
| pre-tool-use 钩子 | `Tool call denied by the <hook> hook[: <reason>].` |

因此，命中策略绝不会在文案上显得像人工取消。参见 [ApproveFn](/interfaces#approvefn)。每次决策都会以 `approval_decision` 事件写入 Trace，策略否决记录为 `forbidden`，因此 Trace 就是一份完整的审计记录。审批发生在 [Agent 运行循环](/agent-loop)的工具执行阶段。

**子 Agent 审批。** 父任务结束时，绝不会自动拒绝子 Agent 的审批。服务器会为它运行的每个 Session（包括 CLI 驱动的 Session）挂上一个与 Session 同生命周期的兜底审批出口。子 Agent 的审批请求只要既没有活跃的轮询窗口，也没有让它留在后台运行的那次调用挂上的出口，就会直接上报给用户，父 Session 空闲时也一样。父任务结束或停止时，只处理**主** Session 的待审批请求；带 `origin` 标记的子 Agent 审批会一直待定，卡片也一直留在屏幕上，直到用户作出决定。从不调用 `Session.setSubagentApprovalFallback` 的 SDK 嵌入方仍然只在轮询窗口内审批：子 Agent 的请求会一直等到 `run_subagent` 或 `input_subagent` 调用处于活跃状态。Session 会用自己的命令策略包住兜底出口，所以落到这里的子 Agent `ask` 命中会带着原因到达宿主的回调，仍然交给人决定。

## 自定义工具集

`system_config.yaml` 中的 `tools.builtin` 数组声明工具集，每一项都采用相同的 `ToolDefinitionConfig` 结构。它**整体替换默认工具集，而不是与默认值合并**。省略这一节，即保留完整的默认工具集；一旦写了这一节，默认列表就不复存在，保留的每个工具都必须给出完整定义，包括 `parameters` 的 JSON Schema，因为工具的 schema 完全来自配置。

在 Web App 的 Agent 设置 → 工具中，可以为每个内置工具选择「只读」或「可读写」权限，并在确认后删除工具。删除会立即保存，其他未保存的参数会保留。被删除的工具不再供该 Agent 使用；新会话立即采用，已有会话在下一次重建上下文后采用。删除全部工具会保留空工具列表，不会恢复默认工具。

`tools.mcpServers` 存放 MCP Server 的配置，下一节详细介绍。另见[配置参考](/configuration)。

```yaml
tools:
  # Writing builtin replaces the default toolset wholesale (this example deliberately
  # keeps a minimal single-tool set).
  builtin:
    - name: exec_command
      description: Run a shell command in the workspace.
      permission: rw
      # Optional per-tool toggle: false filters the `description` call argument
      # (declared in parameters.properties) out of the schema (missing = kept).
      call_description: false
      timeoutMs: 120000
      maxOutputLength: 16000
      # parameters: the complete JSON Schema is required (see the default definition
      # in packages/core/src/state/default-config.ts); elided here.
  mcpServers: []
```

## MCP Server

`tools.mcpServers` 的每一项都是 `{ name, config }`，插件安装的条目另带 `plugin`（见[技能与插件](/skills#插件中的-mcp-server)）。`name` 会成为工具名的前缀：必须以字母或数字开头，且只能包含字母、数字、`_` 和 `-`；名称重复的条目直接跳过。`config` 描述传输方式，支持三种：

- `stdio`：本地进程（`command` / `args` / `env` / `cwd`）。进程环境变量由 SDK 的安全继承默认值和条目的 `env` 合并而成，`env` 优先。与命令子进程不同，MCP Server 进程**不会**拿到 Agent 的整个 Vault：Server 需要的任何变量都要列在条目的 `env` 里，其中的机密写成 [Vault 引用](#vault-引用)。`cwd` 默认为当前 Session 的 Workspace。该进程与命令一样在 Session 的[沙盒](/settings#沙盒)下启动：同一个 confiner 改写它的 argv，没有后端能实施的策略会让该 Server 连接失败，而不是脱离封禁启动。在 Agent 设置里测试连接时，进程同样在当前的沙盒设置下启动。
- `http`：Streamable HTTP，当前规范的远程传输方式（`url` / `headers`）。
- `sse`：旧式 HTTP+SSE 传输方式，为尚未迁移的 Server 保留（`url` / `headers`）。

`transport` 字段可以省略：有 `command` 的条目推断为 `stdio`，有 `url` 的条目推断为 `http`。`sse` 必须始终显式声明。

三种传输方式共享以下可选字段：

| 字段 | 含义 |
| --- | --- |
| `connectTimeoutMs` | 连接与工具发现的时间预算，默认 10000 |
| `timeoutMs` | 这个 Server 每个工具的执行超时；未设置时使用 Environment 默认值 |
| `maxOutputLength` | 这个 Server 每个工具的输出上限；未设置时使用 Environment 默认值 |
| `permission` | `auto` / `r` / `rw`，默认 `auto`；见[权限映射](#权限映射) |
| `exposure` | `direct` / `on-demand`，默认 `direct`；见[按需 Server](#按需-server) |
| `description` | 一句话说明 Server 的用途；只有按需 Server 的说明会给模型看 |
| `enabledTools` | 工具名列表：Agent 只有这些工具可用。未设置时全部可用 |
| `disabledTools` | 工具名列表：Agent 不能使用这些工具，写在 `enabledTools` 里的也不例外 |

这里的 `connectTimeoutMs`、`timeoutMs` 和 `maxOutputLength` 必须是正数，取值小于等于 0 的条目无效。两个列表里写 Server 自己的工具名，不带 `mcp__` 前缀。`headers` 会附加到发往这个 Server 的每一个 HTTP 请求上，SSE 流也不例外，因此可以携带 `Authorization` 这类认证头。

```yaml
tools:
  mcpServers:
    - name: filesystem
      config:
        command: npx
        args: ["-y", "@modelcontextprotocol/server-filesystem", "."]
    - name: linear
      config:
        transport: http
        url: https://mcp.linear.app/mcp
        headers: { Authorization: "Bearer ${LINEAR_API_KEY}" }   # read from the agent's Vault
        permission: r        # auto (default) | r | rw
    - name: github
      config:
        url: https://api.githubcopilot.com/mcp/
        headers: { Authorization: "Bearer ${GITHUB_TOKEN}" }
        exposure: on-demand  # direct (default) | on-demand
        description: GitHub issues, pull requests and code search
        disabledTools: [delete_repository]
```

### 按需 Server

直接提供的 Server 会把每个工具的定义放进每一次请求，工具一多，还没开始做事就占掉大量上下文。设为 `exposure: on-demand` 后，无论有多少个这样的 Server，模型只多出两个工具：

- `mcp_search {query?, server?, limit?}` 查找工具，返回说明和参数 schema。只给 `server`、不给 `query` 时，列出该 Server 的工具。
- `mcp_call {server, tool, arguments}` 运行其中一个工具。

模型通过名称和 `description` 认识按需 Server，它们写在 `mcp_search` 的工具说明里。请在这里写清 Server 擅长什么，模型据此决定是否搜索。每行最多 250 个字符，整个列表最多 4,096 个字符。超出时先缩短说明，最后才省略名称。

与直接提供的 Server 相比，有这些不同：

- **连接。** 任何上下文都不会等待按需 Server。只有搜索需要一份还没人读过的工具列表，或第一次调用工具时，它才会连接。对于一无所知的 Server，一次搜索最多等 30 秒，并会写明哪些没有搜到。
- **工具列表。** 两个工具的定义只取决于配置。Server 连接、断开或工具有变时，它们都保持不变，提供商的提示词缓存因此一直有效。
- **记住的列表。** PenguinHarness 服务端在内存中保留每个 Agent 各 Server 最近一次的工具列表，之后的 Session 直接在其中搜索，不必连接。这份列表的有效期是 30 分钟；地址、命令或凭据改变，或对已保存的条目测试连接，都会让它立即作废；空列表从不保留。在记住的列表里没有搜到，或按 `server` 列出工具时，会改为询问 Server 本身，每个上下文对每个 Server 最多一次。这时若连不上，答复会给出记住的内容并写明这一点。调用始终以实时列表为准。
- **审批与钩子。** 调用按它指名的工具判断：看该 Server 的 `permission` 和该工具的标注。`mcp_search` 为 `r`。`mcp_call` 会在审批之前连接 Server，因为只有实时列表能说明工具会做什么。以 `r` 放行的调用，如果在发出时 Server 已把该工具标为可写，就会被拒绝；再次调用时重新判断。钩子看到的名称是 `mcp__<server>__<tool>`，参数是该工具自己的参数，与直接提供的 Server 相同。
- **限制。** Server 的 `timeoutMs` 和 `maxOutputLength` 对它的调用生效。

参数不符合工具的 schema 时，调用会被拒绝并附上 schema，不会到达 Server。超过 5,000 个字符的 schema 在搜索结果里会缩短；用工具名搜索并设 `limit: 1`，可以看到更多内容。

没有写 `exposure` 的条目就是直接提供，以后的版本也一样，也不会有什么替它补上这个字段。重新安装插件时，它的条目会保留 Agent 上的 `exposure`、较严的 `permission` 和 `enabledTools`，以及两边停用的全部工具；其余内容以插件为准。

### Vault 引用

条目 `config` 中的任意字符串值（请求头、`env` 的值、参数、`oauth` 字段）都可以写 `${KEY}`，`KEY` 遵循 Vault 的键名规则：以字母或 `_` 开头，其后只能是字母、数字和 `_`。Server 连接时，每个引用都会替换为 Agent 的 Vault 中同名键的值。`system_config.yaml`、配置 API 和 Trace 里始终只有引用；送到 Server 的也只有条目引用的那几个键，Vault 的其余内容不会给它。这条规则对每个条目都成立，无论是你手写的，还是插件安装的。

- `url` 的主机部分不能使用引用：Vault 决定发给 Server 什么，而不决定连接哪个 Server。无论 URL 怎样书写主机，判断都按连接时解析地址的方式进行。路径或查询参数中可以使用。
- 替换只做一次：本身含有 `${…}` 的 Vault 值不会再被解析。
- 连接测试只为与 Agent 上已保存条目完全一致的条目填入引用。新的或改动过、又引用了 Vault 的条目既不填值也不连接，测试会提示先保存：否则任何能测试条目的人都可以把 Vault 中的值发往自己指定的地址。
- Server 可能复述它收到的内容：写在工具结果里，在拒绝请求时引用请求行或请求头，或打印到 stderr。在模型读到的所有工具结果和工具定义、警告以及 Trace 的连接结果里，条目引用的 Vault 值都会换回对应的引用。不足六个字符的值保持原样：它们算不上机密，替换反而会打乱文本。除错误信息外，不超过 16 个字母的纯小写单词和不超过 10 位的纯数字（如 `postgres`、`54321000`）也保持原样。工具的输入 schema 里只处理描述、标题、默认值和示例；用来检查调用的值（如 `enum`）保持不变。替换能识别一个值的常见写法（原文、百分号编码、JSON 转义），但 Server 总能换成别的写法。
- `${PLUGIN_ROOT}` 不是 Vault 键。安装插件的 Server 时，它会替换为插件包所在的目录。
- Vault 补不全引用的 Server 不会被连接，而是按「待设置」跳过；它的警告和连接结果会列出缺少的键名，从不包含值。这些键写进 Vault 后，该 Server 在 Agent 的下一个模型上下文连接。
- 带 `config.oauth` 的条目表示该 Server 用 OAuth 登录；替换之后仍没有 `Authorization` 请求头、Agent 也没有登录时，它按「需登录」跳过，见 [MCP 登录](#mcp-登录)。同时接受 token 的 Server，可以写成 `Authorization: Bearer ${KEY}`。

已有条目的某个值里若写着字面的 `${…}`，同样会被当作引用读取；在 Vault 有这个键之前，该 Server 按「待设置」跳过。

### MCP 登录

`http` 或 `sse` Server 可以要求 OAuth。Project owner 在 Agent 的 [MCP Server 列表](/agents#登录-mcp-server)里，或用 [`penguin agent mcp login`](/cli#penguin-agent-mcp) 让 Agent 登录。条目里什么都不必写：返回 401 的 Server 会指明它的登录服务。可选的 `oauth` 块用于这还不够的情况：

| 字段 | 含义 |
| --- | --- |
| `scopes` | 要申请的权限，取代 Server 指明的权限 |
| `client_id` | 登录服务不接受自动注册时，在那里手动注册的应用 |
| `client_secret` | 该应用的密钥，写成 `${KEY}` 引用。必须同时写 `issuer` |
| `issuer` | 要使用的登录服务，无论 Server 指明哪一个；有 `client_secret` 时必填，密钥不会发往其他服务 |

- 登录属于 Agent，不属于某个人：这个 Agent 的所有 Session 都使用它，无论由谁发起。
- 凭据绑定到条目的名称和 URL。修改 URL 后 Agent 需要重新登录；旧凭据会被删除，不会发往新地址。
- 条目自带 `Authorization` 请求头时以它为准，不使用登录。
- 过期的 access token 会自动续期。登录服务终止登录时，该 Server 按「需登录」跳过，直到 owner 重新登录。如果服务拒绝的是应用本身（例如密钥已更换），请在条目中改正 `client_id` 和 `client_secret`：登录会保留，并会再次尝试。登录服务没有响应时，登录会保留，稍后再试。
- [按需 Server](#按需-server) 始终以当时登录的账户使用：登录之后，下一次 `mcp_search` 或 `mcp_call` 在同一上下文中就能用；退出登录之后，原账户能看到的工具不再出现在搜索结果里。没有登录时，两者都会说明需要 owner 登录，其他 Server 照常应答。
- 登录缺少某项权限时，Server 可能拒绝调用。这次调用会失败，并在消息中指明缺少的权限；owner 可以在列表中授予。
- 地址为 `http://` 的 Server，只有在本机或内网中才能登录，否则 access token 会以明文传输。其他情况下登录会被拒绝：请改用它的 `https://` 地址。经[代理](/settings#代理选项)访问时，以名称书写的内网 Server 也需要 `https://`：名称由代理解析，PenguinHarness 无法判断地址是否属于内网。不需要登录的 Server 仍可使用 `http://` 地址。
- Server 为登录指明的地址必须使用 `https`，并且不能指向内网，除非 Server 自己就从那个网络应答。
- 凭据保存在服务器的数据库中，不在 Vault、Agent 目录或导出文件里。导入或复制到另一台服务器的 Agent 需要在那里重新登录。API 响应、Trace 和工具结果都不包含凭据。

> [!WARNING]
> Agent 的命令能读取服务器用户能读的一切，包括这个数据库：`read_file` 会拒绝读取它，shell 不会。沙盒的预设不改变这一点。见[安全](/security#磁盘上存了什么)。

### 连接与工具发现

- 连接是**惰性**的。创建 Session 立即返回；第一次 `run()` 会并行连接所有 Server，并一次性完成工具发现。
- 这段等待以一对 `mcp_connect_begin` / `mcp_connect_end` 事件流式发出：前端据此显示「连接中」状态，结束事件携带总体状态和每个 Server 的结果。完整的工具定义随后以 `tool_list_ready` 事件发出（见 [AMSP 记录](/amsp-records)）。在 Trace 中，这三个事件都落在这次运行的输入之后，属于新的一轮。
- 连接期间中断会**取消**这次连接，下一次 `run()` 会连接尚未连上的 Server。
- 两种建立连接的方式都支持：先尝试 `initialize` 握手；Server 拒绝握手时，改用 2026-07-28 版协议。
- 发现的工具是模型上下文的一份快照。Server 通知工具列表有变（`tools/list_changed`）时，当前上下文不受影响，下一个上下文采用新列表。
- 压缩开启下一个上下文时，连接方式未变的 Server 保留现有连接。是否改变只看传输字段和它们引用的 Vault 值：修改 `permission`、`timeoutMs`、`maxOutputLength` 或描述会直接生效，不会重启 Server。已移除或连接方式改变的 Server 会断开，所有没有连接的 Server 都会连接。连接事件对只在有 Server 需要连接时才出现，而 `tool_list_ready` 总是会发出（见[上下文压缩](/agent-loop)）。
- Server 中途断开（进程退出，或不再认得这个会话）后，会在下一次调用它的工具时或下一个上下文重新连接。断开时正在执行的调用会立即失败，并且**不会重新发送**，因为它可能已经生效。只有 Server 的回答表明调用没有执行时才会再发一次：会话已过期，或被拒绝的凭据已经更换。
- Server 连不上或条目无效时，只会在 stderr 上输出一条警告并跳过。**Session 绝不会因此阻塞。** 按「待设置」或「需登录」跳过的 Server 从不会被连接，它的连接结果是一次失败，错误码为 `mcp_needs_setup` 或 `mcp_sign_in_required`。条目没有 `Authorization` 请求头而 Server 返回 401 时，错误码也是 `mcp_sign_in_required`。
- 发现的工具以 `mcp__<server>__<tool>` 的形式加入扁平的工具命名空间。全名不符合 LLM 工具名规范（字母、数字、`_` 和 `-`，最多 128 个字符），或者 Server 重复列出的工具，会跳过并给出警告。其余工具与内置工具一样，走相同的[执行契约](#执行契约)（超时、截断、中断）和[审批](#审批)流程。

### 权限映射

- 默认的 `permission: auto` 下，Server 标注为 `readOnlyHint: true` 的工具视为 `r`，`read-only` 审批模式会自动批准这类工具；其余一律视为 `rw`：标注只是不可信的提示，所以默认从严。
- 把条目的 `permission` 设为 `r` 或 `rw`，会覆盖这个 Server **所有**工具的标注。许多 Server 从不设置 `readOnlyHint`，全部工具因此落在 `rw` 上，设置这个字段正是处理这类 Server 的办法。
- `permission` 固定这个 Server 每个工具上报的等级，而读取这个等级的审批模式有且只有一个。`read-only` 模式下，`r` 工具自动批准，`rw` 工具需要人工确认。`allow-all`、`deny-all` 和 `always-ask` 从不参考这个等级，所以在这三种模式下，把条目标成 `rw` 不会增加任何提示。
- 除此之外，这个键不起任何作用。它不会给 Server 加沙箱，也不限制其工具运行时的实际行为；它既不发送给 Server，也不与 Server 做比对，Server 保留传输层赋予它的全部能力。把实际能写入的 Server 标成 `r`，等于让 `read-only` 模式失去本应弹出的确认。

### 结果与关闭

- 文本块合并进输出文本，图片块以图片形式附带（data URL）。
- 音频和二进制资源变成占位行；文本资源贡献自身的文本；`resource_link` 变成 `[resource: <uri>]` 加上其描述；未知块类型变成 `[unsupported content type: <type>]`。
- 合并后的文本为空时，`structuredContent` 序列化为 JSON。
- Server 报告 `isError` 时，调用以 `status: "fatal"` 结束，内容为 Server 的错误文本；若 Server 未发送错误文本，则为 `[tool reported an error with no message]`。
- 结果不符合工具的输出 schema 时照常显示，并在后面附上一条简短的警告，整体仍受输出上限约束。
- 工具在调用过程中要求输入（elicitation 或 sampling）时，调用失败并说明原因：PenguinHarness 不支持这类请求。
- Server 的单条消息上限为 16 MiB。超过上限时连接会断开，调用失败。
- Session 结束时（`Environment.dispose`）会关闭所有 MCP 客户端，stdio 子进程也随之退出。
