---
title: Session 与 Trace
description: 六层运行模型、磁盘上的数据布局、只追加的 Trace 如何写入，以及 Session 如何从中恢复。
---

PenguinHarness 的全部运行时数据都存放在本地文件系统上。配置是可编辑的文件，历史是只追加的 **Trace**。本页逐层定义运行模型和磁盘上的数据布局，然后说明 Trace 如何同时充当历史记录、恢复来源和统计来源。

## 运行模型

运行模型分六层：Project → Agent → Workspace → Session → Task → Request。

| 概念 | 定义 |
| --- | --- |
| Project | 组织 Agent 的顶层单位；持有模型和凭证配置；在多用户 Web 部署中，用户与 Project 多对多 |
| Agent | 执行主体；有且仅有一个 Agent State（一个持久化目录）；一个 Agent 可以服务多个 Workspace |
| Workspace | 一次运行的工作目录，也是模型唯一能看到的文件范围；显式指定的 `workspaceDir` 必须已经存在，未指定时会创建临时 Workspace `workspaces/tmp-<8hex>` |
| Session | 同一（Agent、Workspace）下的一段连续对话；Workspace 在 Session 创建时锁定，模型在创建时选定、之后可在会话内切换（见[会话内切换模型](#会话内切换模型)）；id 形如 `session-YYYY-MM-DD-HH-mm-ss-<8hex>` |
| Task | 由一个 Prompt 启动的一个执行目标；由一个或多个连续 Request 组成 |
| Request | 一次 LLM API 调用：输入上下文和工具定义，输出流式结果 |

各层如何协同工作，见[架构总览](/architecture)。Request 如何在 Task 内推进，见 [Agent 运行循环](/agent-loop)。

## 数据目录

数据根目录由环境变量 `PENGUIN_HOME` 指定，默认为 `~/.penguin/data`。顶层只放服务端自己的文件与目录（`web.db`、`server.lock`、`bin/`、`logs/`、`plugins/`、`machines/`、`app/`、`run/` 等），每个 Project 都是 `projects/` 下的一个目录。目录布局统一定义在 `packages/core/src/state/paths.ts` 中：

```text
<root>/projects/<project>/
├── .project_config.toml          # Project-level models & credentials (hidden file, 0600)
└── agents/
    ├── system_agent/             # the system Agent, host of the App Center's system apps
    └── <agent>/
        ├── agent_state/              # system_config.yaml, AGENTS.md, .vault.toml,
        │                             # tools/, skills/, hooks/, schedule/
        │   ├── memory/               # Memory: user/ plus one directory per Workspace,
        │   │                         # each with its own MEMORY.md index
        │   └── workbenches/          # one folder per workbench: source, ui/, state.json
        ├── agent_state.git/          # bare git repository the server writes: workbench versions
        ├── workbench-builds/         # what each workbench's compiled output was made from, written by the server
        ├── app/                      # workbench folders beside the Agent State: data/<workbench>/
        │                             # (exported with the workbench's data) and cache/<workbench>/;
        │                             # data/benchmark/ holds the Self-Evolution Workbench's
        │                             # Benchmarks, one directory per Benchmark
        ├── traces/
        │   └── <yyyy-mm-dd>/<sessionId>_<index>.jsonl  # 001..999、1000…
        ├── scratchpad/               # temp files, one subdirectory per Session id (e.g. pasted images)
        ├── shared_env/               # shared interpreter/tool environments (virtualenvs, pipx,
        │                             # caches) the Agent creates on demand — a system prompt
        │                             # convention, not a path the code creates, so tooling is
        │                             # installed once for any task; project dependencies stay
        │                             # in the project
        ├── workspaces/               # temporary Workspaces (tmp-<8hex>)
        └── snapshots/                # Agent State version snapshots
```

工作台的运行时文件（Unix socket、管道、锁）另放在 `<root>/run/<project>/<agent>/<workbench>/`，每一级是其 id 的 10 位哈希，使 socket 路径不超过 Unix socket 路径的 103 字节上限。它们从不导出，随所属的工作台、Agent 或 Project 一并删除。 从插件安装的工作台还可以存放由该应用所有副本共用的文件：本服务器上位于 `<root>/app/{data,cache}/<plugin>/<workbench>/`（状态在 `<root>/run/server/` 下），这台电脑上本 OS 用户的位于 `~/.penguin/machine/`（或 `PENGUIN_MACHINE_HOME`）。两者都不导出，也不随工作台删除。

2026 年 11 月之前的数据根把 Project 直接放在顶层（`<root>/<project>/`），Benchmark 放在 `<project>/benchmarks/`。新版本第一次启动时、开始服务之前把它们移到新位置，并在每个旧位置留一个链接，移动前记录下的路径（Trace 里的、仍开着的对话里的）照样指向同一批文件。链接保留到 1.0。那次移动把 Benchmark 放进了系统 Agent 的 `app/data/benchmark/`；如今它们属于默认 Agent 的自进化工作台：带有这个工作台的版本第一次启动时，把它们移进 `agents/default_agent/app/data/benchmark/`，原处同样留一个链接（见[升级之后](/self-evolution-workbench#升级之后)）。名为 `projects` 的 Project 会让迁移停下：服务端不启动，提示里写明如何用上一个版本处理这个 Project。

各配置文件的字段见[配置参考](/configuration)。

## Trace 设计

Trace 是只追加的 JSON Lines 文件，每行是一条 AMSP 记录，详见 [AMSP 记录](/amsp-records)。历史只追加，从不原地修改。

- 一个 Trace 文件对应一个完整的模型上下文。压缩产生新的上下文段时，写入器切换到新文件，索引依次递增：`_002`、`_003`……
- 记录的内容：`session_meta`、完整的 `model_msg`，以及所有 `event_msg`。
- 不记录的内容：
  - 流式的 `partial_*` 片段。片段结束后，由生产方追加完整消息。
  - 带 `origin` 标记的嵌套消息。子 Agent 的消息写入子 Session 自己的 Trace。父 Trace 只在派生子 Agent 的位置保留一条 `subagent` 指针事件，记录子 Session 的 id。
- `request_begin` 与 `request_end(status)` 成对出现，界定一个 Request。重放时以 `request_end.status === "completed"` 判定该轮是否已提交。`request_begin` 还记录该 Request 发出时的思考等级（`thinking_level`），轨迹观测据此定位等级切换的位置；重放不读取它。
- `task_begin` 与 `task_end` 成对出现，界定一个 Task：一次 Prompt 的执行，加上随后 stop 钩子的 `hook` 记录；goal 的每一轮各是一个 Task，手动压缩与模型切换则不是。这对记录由 Session 自己写入：
  - `task_begin` 先于该 Task 写下的一切记录（含其输入），一个 Task 由它开头。Session 的第一个文件仍以 `session_meta` 开头。
  - Task 记录从不开启新文件。Task 以一次已完成的压缩收尾时，它的 `task_end` 以及下一个 Task 的 `task_begin` 追加在旧文件的 `compaction_end` 之后；新文件由下一个上下文的第一条消息开启。因此 Task 中途发生压缩时，它结束所在的文件晚于开始所在的文件。
  - 一个 `task_begin` 之后、下一个 `task_begin` 或 Trace 末尾之前没有 `task_end`，表示该 Task 没有走到终点：进程退出（运行中的进程里失败的 Task 仍以 `abort` 与 `task_end` 闭合）。Session 正在运行时，末尾那一个即进行中的 Task。
  - 在这对记录出现之前写下的 Trace 不带它们，读端照旧从用户的 Prompt 推导 Task 边界；Trace 从不回写。
- 主 Session 的 `session_meta` 在写入时也推入输出流，只推一次，此后不再发送。写入发生在三个时刻：
  - 新 Session 的第一条消息把它写在第一个文件开头，先于该 Task 的 `task_begin`；
  - 压缩开启的新上下文在新文件开出时写入它，即压缩之后第一条要写入的记录之前。压缩结束了上一个 Task 时，Task 记录不开新文件，所以它落在下一个 Task 的 `task_begin` 之后、该 Task 的输入之前；
  - 模型切换开启的上下文同样如此：它的文件随下一条消息开出时写入，位于下一个 Task 的 `task_begin` 之后、其输入之前。切换本身以一条点名目标模型的 `session_update` 作为最后一条记录上流（见[会话内切换模型](#会话内切换模型)）。

  之后需要它的读端读取 Session，或读取完整历史，其中带有每个文件开头的 `session_meta`。见 [AMSP](/amsp)。
- 追加在写入器内部串行执行。并发生产者（模型流、并行的工具执行）写出的记录严格一条接一条落盘，每条都是一整行、中间不断开。数 MB 的记录（比如 base64 图片的 Data URL）绝不会因并发追加而撕裂；文件轮转也绝不会把一条记录切成两半。
- 每条记录都用一次 `write(2)` 追加，不用 `fs.appendFile`：后者会把超过 512 KiB 的负载拆成多次底层写入。因此进程异常退出最多截断最后一条记录，绝不会从中间撕开一条。
- Session 恢复继续写入已有文件之前，写入器会先探测文件尾部。如果上一次崩溃留下了断行（结尾没有换行符），下一条记录前会先补一个换行符，断行就不会吞掉之后追加的记录。
- 磁盘拒绝写入的记录（磁盘已满、没有权限）不会丢弃。写入器把它和它在文件中的位置留在内存里（占用的内存没有上限），然后继续：之后的每条记录照常尝试写入，放得下的立即写入磁盘。只有文件开头的 `session_meta` 必须最先写入：磁盘拒绝它期间，后面的记录也一并留在内存里，因为缺少它的文件无法继续。每条缺少的记录的位置上会先写入一条负载类型为 `record_unsaved` 的 `event_msg`，约 100 字节，因此记录的位置不会改变。可用空间不足 64 KB 时不写这一条，补上缺少的记录后，后面的记录会顺延。写入器每三秒尝试补上缺少的记录。后面还没有写入别的内容时，直接追加；否则先复制文件，把记录放回原来的位置，替换 `record_unsaved` 事件，再用副本替换原文件，因此读取时不会看到错误的顺序；副本没有写成时，隔它所用时间的五倍再试，最长 15 秒。两种方式都会在磁盘上留出 4 MB，供后续记录使用。全部写入之前，Session 保持加载，对话中会说明有一部分没有保存以及原因，关闭页面前会先询问。服务器结束时仍留在内存里的内容会丢失；更新后的新版本无法接管正在运行的 Session、只能将它们停止时也一样。两种情况下都会做最后一次尝试。此时 `record_unsaved` 事件会保留，在记录写入之前创建的分叉中也会保留；对话会在那里显示一行字，说明缺少一部分内容。删除 Session 或它的 Agent 时，仍留在内存里的内容一并丢弃。

实现见 `packages/core/src/trace/writer.ts`。

### Trace 开头示例

下面是一个示意性的 Trace 开头，每行一条记录。注意顺序：

- Task 的 `task_begin` 最先写入，位于文件的 `session_meta` 之后。
- 用户输入先写入，之后才是与它一起发送的 `request_begin`。
- [User-prompt hook](/agent-loop#user-prompt-hook) 的回答紧跟在用户输入之后：每个 context 一条带 harness 标记的 user 文本，失败的钩子则是一条 `hook` 事件。
- 首次运行时，工具集以 `tool_list_ready` 事件跟在输入之后；如果配置了 MCP Server，在这之前还有一对 `mcp_connect_begin` / `mcp_connect_end`。`session_meta` 不携带工具定义。

```jsonl
{"timestamp":"2026-07-18T03:10:22.531Z","type":"session_meta","payload":{"session_id":"session-2026-07-18-11-10-22-3f8a1c2d","provider":"deepseek","model_id":"deepseek-v4-pro","model_context_window":1000000,"system_prompt":"…","agent_state":"/home/u/.penguin/data/default_project/agents/default_agent/agent_state","workspace":"/home/u/work"}}
{"timestamp":"…","type":"event_msg","payload":{"type":"task_begin"}}
{"timestamp":"…","type":"model_msg","payload":{"type":"text","role":"user","text":"Create hello.txt"}}
{"timestamp":"…","type":"event_msg","payload":{"type":"tool_list_ready","tools":[…]}}
{"timestamp":"…","type":"event_msg","payload":{"type":"request_begin","thinking_level":"medium"}}
{"timestamp":"…","type":"model_msg","payload":{"type":"tool_call","role":"assistant","name":"exec_command","arguments":"{\"cmd\":\"printf hi > hello.txt\"}","tool_call_id":"call_0"}}
{"timestamp":"…","type":"event_msg","payload":{"type":"approval_decision","decision":"allow","tool_call_id":"call_0"}}
{"timestamp":"…","type":"event_msg","payload":{"type":"token_usage","session":{…},"request":{…}}}
{"timestamp":"…","type":"event_msg","payload":{"type":"request_end","status":"completed"}}
{"timestamp":"…","type":"model_msg","payload":{"type":"tool_call_output","role":"user","output":"[no output]","tool_call_id":"call_0","status":"completed"}}
```

### 截断的工具输出

工具输出超过 `maxOutputLength` 时，Trace 记录的是模型、Web App 和 CLI 看到的内容：保留的开头部分、截断标记，以及恢复文件在 Session 中的绝对路径。归档文本不会在 Trace 里再存一份。

这条路径会暴露宿主的数据根目录布局。它跨 Task、跨 Session 恢复始终有效：未经脱敏的恢复文件就存放在该 Session 的 scratchpad 里，而删除 Session 会把 scratchpad 和恢复文件一并删除。因此重放 Trace 之后，既还原了模型看到的内容，也留下一个可用的指针，方便后续追问。

## Session 恢复

Trace 是恢复的唯一事实来源，不存在需要保持同步的独立 Session 数据库。`resumeSession` 的工作流程如下：

1. 找到这个 Session 索引最大的 Trace 文件。没有自己记录的文件会被跳过：创建它的进程在写入第一条记录之前就结束了。缺少 `session_meta` 的文件同样会被跳过，旧版本在磁盘已满时可能留下这样的文件：其中的内容仍会显示，对话从它之前继续。
2. 从文件里的 `session_meta` 读取运行时配置：
   - Workspace（在 Session 的整个生命周期内不可变），以及这个上下文所用的模型（文件末尾有模型切换的 `session_update`、其后没有请求时，取该记录所记的模型：切换已完成，新文件尚未开出）；
   - 该上下文开启时使用的系统提示词。
3. 把已提交的历史重放进一个全新的 LLM 上下文。
4. 重建补发内容（未送达的工具输出、中断标记），以及轮次和 Token 计数器。
5. 继续向同一个 Trace 文件追加。

> [!NOTE]
> 思考等级不记录在 `session_meta` 里，恢复时重新确定：先看 Session 是否钉住了等级，其次是 Agent 配置，最后是 Project 默认值。

### 前提与保证

恢复要求 Workspace 仍然存在，并且模型仍然配置在 Project 中。

恢复保证结构上的合法性：

- 只重放已提交的轮次，`tool_call` / `tool_call_output` 配对保持完整。
- 不完整的模型输出（思考、文本）允许丢失。

### 损坏的文件

- 容忍并忽略进程异常退出留下的末尾截断行。
- 文件中间的损坏行（例如在写入器实现追加串行化之前就已损坏的文件里）直接跳过，并在 stderr 输出诊断信息。所有能解析的记录都会保留。

见 `packages/core/src/trace/resume.ts`。

### 压缩完成之后

如果最新的 Trace 文件以一次已完成的压缩结尾，这个上下文已整体关闭，恢复时从一个空上下文开始。`compaction_end` 之后的 Task 记录不计：在一个 Task 结束、下一个 Task 的第一条消息写入之前重启，仍能在这里找到摘要。

summarize 模式下，恢复后会重建 `[context_summary]`，并把它加在恢复后的第一条输入之前。使用早期尖括号 `<summary>` 形式的旧 Trace 仍然能够识别。

这个空上下文的开启方式与压缩开启的上下文相同：整体按当前 Agent State 组装（提示词、工具集、vault 和运行设置），而不是沿用已关闭文件里记录的提示词。见[上下文压缩](/agent-loop)。

尚未关闭的上下文则不同：它沿用所在文件记录的提示词。工具、Environment 和 vault 只能来自当前 Agent State，因为 Trace 不记录任何可执行配置。

## 会话内切换模型

活跃对话工具栏里的模型选择器在同一个 Session 内切换模型。切换是一次上下文轮换：

1. 先用当前模型压缩上下文，并且总是 summarize 模式，即使 Agent 的 `compaction.mode` 是 `discard`：摘要是带到新模型上的唯一记录。这个请求就是一次普通的压缩请求——当前模型、系统提示词、工具集和参数都不变，只追加一条用户消息——因此延续服务商已缓存的前缀，目标模型的任何信息都不会进入这个请求。
2. 下一个上下文在目标模型上开启。切换向当前 Trace 文件追加一条点名目标模型的 `session_update`，并把它作为最后一条记录推入输出流，不开新文件。下一个上下文的文件与任何压缩之后一样随下一条消息开出：下一个 Task 的 `task_begin` 写在旧文件里，随后新文件开出，开头依次是目标模型的 `session_meta`、连接事件对（如有）与 `tool_list_ready`、摘要，然后才是输入；这条 `session_meta` 在写入时上流，位于 `task_begin` 之后。连续切换、或切换后没有后续消息，都不会留下多余的文件。

这次压缩是普通的 `manual` 压缩：`compaction_begin` / `compaction_end` 事件对上没有任何字段记录模型。没有完成任何一轮的上下文没有内容可总结，切换既不发请求，也不记录事件对。刚压缩过的上下文把手中的摘要交给下一个上下文。首个请求失败或被停止的上下文除切换的 `session_update` 外不再追加任何记录：它开启时所带的摘要（如有）在新文件开出时再写一次到其开头，其余待发的输入只带文本，且只在内存中带过去。切换不会把图片带进新上下文。

拿不到摘要时，切换改为参照 `/model`，交接 Trace 路径：压缩以完成或被中断之外的方式结束（服务商不可用、超时或网络错误、重试后仍被限流、凭据被拒、上下文长到无法总结），或者当前模型已不可用（已从 Project 配置中移除，或缺少凭据），都属于这种情况；不可用的模型不会收到任何请求。下一个上下文随后在目标模型上开启，以一条整条为 `[model_switch_from]` 块的用户消息代替摘要：它写明本 Session、被离开的上下文的 Trace 文件绝对路径（运行该 Session 的机器上的路径）、Workspace 和原来的模型组合，并告诉模型需要历史时去读这个文件，以及该对话更早的文件。这条消息的写法与带法都和摘要相同：它紧跟 `session_update` 上流，在新文件开出时写在开头。它指向的文件保持原样。其余待发的输入只带文本。

只有你中断压缩时，Session 才保持原模型。目标必须在 Project 配置中且能构造出来（凭据齐全），否则切换在发出任何请求之前就被拒绝。从未运行过的 Session 没有上下文可压缩：直接切换，不写入任何内容。服务器停机期间模型变得不可用的 Session 仍然可以切换：服务器只为这次切换恢复它。

切换之后、下一条消息之前重启的 Session 从被离开的文件恢复：其后没有 `request_begin` 的 `session_update` 使该文件的上下文视为已关闭，下一个上下文开在该记录所记的模型上（连续切换时取最后一条）。开头是摘要；当前模型不可用时，是重新生成的 `[model_switch_from]` 块；切换自身的压缩拿不到摘要时，是由该文件重建的就地交接说明（见[取不到摘要时](/agent-loop#取不到摘要时)），这是与实时切换唯一的差别，实时切换以 `[model_switch_from]` 块开头；从未得到回应的上下文，则是它开启时所带的文本，加上未得到回应的文本。切换在 `session_update` 写下之前中断时，丢失的只是这次切换，摘要不丢：Session 恢复在原模型上，摘要待发。新文件开出之后（包括旧版本在切换时提前开出的文件），其中的摘要仍被认作该上下文开启时所带的摘要：在完成第一轮之前再次切换，无论其间是否重启，它都会写到下一个文件的开头。

选择器的用法见[切换模型](/chat#切换模型)。

## 换模型开新会话（/model）

在 Web App 中，`/model` 命令新开一个 Session 在另一个模型上延续对话，本对话保持不变。它用与 `/agent` 交接相同的方式进行：

1. 选择模型后，先暂存在输入框中。
2. 发送时，通过普通的 Session 创建 API 在同一个 Agent 下创建新 Session。新 Session 使用所选模型和来源 Session 的 Workspace，因此文件仍然可以访问。
3. 第一条消息以 `[model_switch_from]` 来源块开头，后面跟着用户输入的内容。这个块记录来源 Session 的 id、它最新 Trace 文件的绝对路径、Workspace，以及原模型的成对引用。

历史不会注入新上下文。有些模型在重放历史时要求思考负载和 `fidelity` 逐字节一致，这一点无法跨模型满足。所以模型需要更早的上下文时，会自行读取来源 Trace 文件（JSONL，每行一个消息信封）；见[字段保真](#字段保真)。来源 Session 和它的 Trace 保持原样。命令的用法见[切换模型](/chat#切换模型)。

## 字段保真

每条内容消息都携带一个不透明的供应商 `fidelity` 负载：思考签名、阶段标签、加密的推理内容等数据。Trace 原样保存这个负载，也原样发回。

- 有些模型要求重放历史时逐字节一致。
- 任何改写都会破坏兼容性。

Trace 直接存储原始记录而不采用后处理格式，这是原因之一。

## 可观测性

每一次审批决策、中止、压缩和 Token 用量都会以事件形式写入 Trace：

| 情形 | 事件 |
| --- | --- |
| 审批决策 | `approval_decision` |
| 中止 | `abort` |
| 压缩 | `compaction_begin` / `compaction_end` |
| Token 用量 | `token_usage` |

Web App 的 Trace 视图和用量、成本统计都来自这份数据，不存在第二个事实来源。

两者的计价规则也相同：按 Project 当前为该模型设置的价格，并按每个请求自身时间戳所处的时段档位计费。因此，一个 Trace 文件中各轮成本加起来，等于对话头部和成本中心为同一批请求显示的金额。见[对话](/chat)和[成本中心](/usage)。

审批机制本身见[工具与审批](/tools)。

### 跨部署迁移 Trace 文件

- **导出：** 在对话的 Trace 面板中，**导出**会把选中的文件原样下载为 JSONL。
- **导入：** 在[设置](/settings#导入-trace) → **通用**中，**导入 Trace** 会把文件添加到你选择的 Project 和 Agent，成为一个新对话。文件最大 14 MB。

如果文件的 session id 已在本安装的任何位置存在，导入即失败，因此导入的文件总是成为新 Session 的 001 号文件。
