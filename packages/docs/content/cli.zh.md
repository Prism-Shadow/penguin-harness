---
title: CLI 参考
description: 所有 penguin 命令和子命令的选项、默认值、输出结构与示例。
---

本页收录所有 `penguin` 命令。开头先说明 CLI 如何连接服务器，以及所有命令共享的约定；随后逐条介绍每个命令，各配一段概述、用法、选项表和示例。

CLI 以 npm 包 `@prismshadow/penguin-cli` 发布，命令名为 `penguin`。直接运行 `penguin` 会打印帮助。`-v, --version` 打印当前构建的一行标识信息，`penguin version --json` 则打印完整信息。启动时，CLI 会从工作目录加载 `.env` 文件。

CLI 是服务器的瘦客户端。所有面向会话的命令（`run`、`chat`、`tui`、`session`、`agent`、`project`、`cost`、`schedule`、`org`、`browser`）都向 PenguinHarness 服务器发送 HTTP 请求，并渲染返回结果。Task 在服务器上运行，Session 存放在服务器的索引里；CLI 创建的一切 Web App 都能看到，反过来也一样。只有 `config` 仍直接编辑 Project 的文件，`server` / `web` 则负责启动服务本身。

## 服务器连接

与本机服务器通信的 CLI 无需登录，只有改变 Agent 的对外暴露时例外（见 [penguin agent api](#penguin-agent-api)）。CLI 按以下顺序确定要连接的服务器，命中第一项即停止：

1. `--server <url>`：显式指定的目标。
2. `PENGUIN_API_URL`：同样指定目标，但取自环境变量。服务器驱动的会话会把它注入每个工具子进程，同时注入的还有 `PENGUIN_API_TOKEN`、`PENGUIN_PROJECT_ID`、`PENGUIN_AGENT_ID` 和 `PENGUIN_SESSION_ID`，这样 Agent 自己调用 `penguin` 时，请求就能到达运行它的那台服务器。
3. 数据根目录下存在活跃的 `server.lock`（数据根目录取 `PENGUIN_HOME`，否则为 `~/.penguin/data`）：CLI 接入正在运行的本地服务器。在 PenguinHarness 的终端或 Agent 的命令里运行的 `penguin`，经由那台服务器自己的 `<root>/bin/penguin` 启动；你没有设置 `PENGUIN_HOME` 时，它会填上这台服务器的数据根目录，所以连上的是它所在的服务器，而不是 `~/.penguin/data` 上的那一台。`penguin run` 和 `penguin chat` 会在开场横幅里写明所连的服务器。
4. 自动启动：CLI 在临时端口上拉起一个独立运行的本地服务器，等它就绪后接入。服务器输出写入 `<root>/logs/server-auto-<date>.log`。如果两个 CLI 同时抢着启动，落败一方的启动进程会退出，双方都接入先成功的那台。

服务器拿到端口就写下锁文件，在就绪之前对每个请求都回答「仍在启动」：在配置较低的机器上首次启动可能要一段时间。命令遇到仍在启动的服务器会等它就绪（最多两分钟），并在 stderr 上提示一行，随后照常发出请求。

CLI 使用本地 API token 认证。服务器每次启动都会把一个新 token 写入 `<root>/api-token`（仅所有者可读），CLI 以 `Authorization: Bearer` 的形式发送它。`PENGUIN_API_TOKEN` 优先于这个文件。CLI 只对回环地址目标读取这个文件，因此远程 `--server` 需要显式设置 `PENGUIN_API_TOKEN`。按设计，持有这个文件就等于持有管理员权限——能直接访问数据根目录的本地文件系统，本来就拥有同样的权限。`penguin server reset-admin-password` 依据的也是同一条规则。

少数修改只接受人的登录，例如改变 Agent 对外暴露的修改（见 [penguin agent api](#penguin-agent-api)）。服务器以 `403` `human_required` 拒绝携带 token 的这类请求，CLI 随即改用你通过 [`penguin auth login`](#penguin-auth-login) 或 [`penguin auth token`](#penguin-auth-token) 保存的登录把同一请求再发一次：登录存放在 `<root>/cli-session.json`，以会话 Cookie 发送。CLI 只对本机上的服务器这样做，只在登录的对象本身就是本机服务器时使用，且从不在 Session 内使用——那里的命令属于 Agent。其余请求一律只带 token。

## 全局约定

- 模型引用：模型的标识始终是 `(provider, model_id)` 这一对。`--model-id` 接收上游模型 id，`--provider` 接收模型所属的分组。CLI 从不推断、猜测或默认指定供应商。在 `run`、`chat` 和 `tui` 上，这一对参数整体可选：两个都传即可选择模型，两个都不传则使用 Project 的默认模型；只传一个是错误。
- Project 与 Agent 默认值：`--project-id` 依次回退到 `PENGUIN_PROJECT_ID`，再回退到 `default_project`；`--agent-id` 依次回退到 `PENGUIN_AGENT_ID`，再回退到 `default_agent`。在服务器驱动的会话里，这些环境变量指向会话所属的 Project 和 Agent。
- Session 引用：凡是接受 session id 的命令（`session log`、`session input`、`session rename`、`session subagents`、`run --session`、`chat --resume`、`tui --resume`），完整 id 或任何唯一的片段都有效；与某个 Session 完全一致的 id 优先于包含它的更长 id。`penguin session ls` 打印的 8 位十六进制尾部就是为此准备的简写。片段有歧义时报错，并列出所有候选。
- 默认使用最近的 Session：session id 可选的命令（`session log`、`session input`、`chat --resume`、`tui --resume`）在省略 id 时，指向 Agent 最近活跃的一个 Session（子 Agent 与公司模式的 Session 不计在内），由 `--agent-id` 指定是哪个 Agent（`session rename` 与 `session subagents` 先取调用它的 Session，见 [penguin session rename](#penguin-session-rename)）。`session log` 和 `session input` 会在 stderr 上用一行暗色的 `[latest]` 标注选中的 Session，目标始终明确，stdout 上的 `--json` 输出也保持可解析。如果这个 Agent 一个 Session 都没有，命令会打印一行提示指向 `penguin run` / `penguin chat`，然后以非零码退出。
- JSON 输出：`--json` 打印原始 JSON，取代渲染后的或表格形式的输出。
- 目标服务器：`--server <url>` 指定要连接的服务器。参见[服务器连接](#服务器连接)。
- 调用方上下文默认值：在 harness Agent 内部（`PENGUIN_SESSION_ID` 已设置）时，`run` 或 `chat` 创建的 Session 会从调用方 Session 的实时取值继承每一个未指定的字段：Workspace、模型对、审批模式和思考等级。`run_subagent` 对它派生的子 Agent 采用同样的继承，两个入口遵循同一条约定。对每个字段，显式传入的选项优先于调用方的值，调用方的值又优先于普通回退值。查找失败时打印一条暗色警告，并改用普通回退值。在 Agent 之外，行为不变：`--project-id` / `--agent-id` 仍按环境变量取默认值。
- 超时：`run`、`session input` 和 `session log -f` 上的 `--timeout <duration>` 限制等待时长，语义为软让出——相当于把 `exec_command` 的让出窗口模型搬到 CLI 上。到时后命令干净地脱离并退出，退出码为 0。Task 在服务器上继续运行，之后可以用 `penguin session input` 或 `penguin session log` 接上。可接受的值有 `30s`、`5m`、`2h`，或一个表示秒数的纯整数；其他值一律拒绝。`--timeout 0` 在消息送达后立即返回（`--json` 下为 `{sessionId, status: "running"}`），所以这个选项也覆盖「不等」的场景。不带此选项时，命令无限等待。对新建 Task 而言，惯常做法仍是 `run --background`：提交后不再等待，打印裸 session id 供脚本使用，Task 一创建就脱离。
- 参数错误：缺少参数、缺少必填选项、选项未知或命令拼错时，CLI 用界面语言打印一行错误、命令自身的用法，并提示查看 `--help`，然后以非零码退出。
- 数据根目录：`--root <dir>` 为直接读取数据根目录的命令指定根目录，涉及 `config`、`auth`、`version`、`server status` 和 `server stop`。相对路径相对工作目录解析。优先级：`--root`，然后是 `PENGUIN_HOME` 环境变量（服务器自己的 `penguin` 会在你未设置时把它设为该服务器的数据根目录，见[服务器连接](#服务器连接)），最后是 `~/.penguin/data`。

## penguin run

在服务器上创建一个 Session（或复用已有的），发送一条消息，流式渲染 Task 直到结束，打印统计行后退出。Task 完成时退出码为 0，中途中止或失败时为 1：请求彻底失败（`fatal`，或重试耗尽）以及压缩失败都会让 Task 未完成就结束。目标模式运行只有在目标结果为 `complete` 时才以 0 退出。

```bash
penguin run -m <message> [options]
```

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `-m, --message <message>` | 要发送的消息。必填。 | — |
| `--project-id <id>` | 要使用的 Project。 | `PENGUIN_PROJECT_ID`，否则 `default_project` |
| `--agent-id <id>` | 要使用的 Agent。 | `PENGUIN_AGENT_ID`，否则 `default_agent` |
| `--workspace <path>` | Workspace 目录。相对路径相对 CLI 的工作目录解析。目录必须存在于服务器所在的机器上；默认的本地部署中，服务器就在本机。 | 工作目录 |
| `--model-id <id>` | 要使用的模型的上游 id。需要配合 `--provider`。 | Project 的默认模型 |
| `--provider <group>` | 模型所属的供应商分组。与 `--model-id` 搭配时必填。 | — |
| `--approve <mode>` | 审批模式；见[审批模式（--approve）](#审批模式--approve)。配合 `--session` 时，以 PATCH 请求更新 Session 固定的审批模式。 | `allow-all` |
| `--thinking <level>` | 在 Task 开始前固定 Session 的思考等级（`none` / `low` / `medium` / `high` / `xhigh` / `max`）。从 Session 的下一次 LLM 请求起生效。 | Session 已固定的等级，否则用 Agent 配置 |
| `--session <sessionId>` | 复用已有的 Session（完整 id 或唯一片段），而不是新建。不能与 `--workspace` 或模型对同时使用。 | — |
| `--title <title>` | 为 Session 命名（手动重命名；自动生成的标题不会覆盖它）。配合 `--session` 时重命名被复用的 Session。标题规则同 [penguin session rename](#penguin-session-rename)。 | — |
| `--background` | 以 POST 提交 Task 后立即退出，打印 session id（`--json` 下为 `{"sessionId"}`）。Task 在服务器上继续运行；可用 `penguin session log -f` 跟踪。 | — |
| `--timeout <duration>` | 软让出的等待预算；见[全局约定](#全局约定)。不能与 `--background` 同时使用。 | 无限等待 |
| `--goal [budget]` | 目标模式：消息就是目标，服务器循环执行，直到目标达到终态。可选值是 Token 预算，例如 `500k`。 | — |
| `--json` | 打印最终的 `{sessionId, status, text}` 对象，取代渲染后的流。`status` 取 `completed`、`aborted` 或 `failed`；失败的 Task 另附 `error: {code, message}`，取自结束它的那条记录。`text` 拼接主 Session 的 助手文本消息，压缩摘要不计在内；运行继续到后台回报开启的 Task 时，`text` 取最后这个 Task 的文本。 | — |
| `--server <url>` | 目标服务器；见[服务器连接](#服务器连接)。 | — |

`run` 创建的每个 Session 都是 CLI 会话（`source: "cli"`），按规则归档：Web App 把它列在[设置 › 已归档对话](/settings#已归档对话)中，而不是 Agent 的对话之间，在那里取消归档后它会留在侧边栏。同样，取消归档之前，`penguin session ls` 只有加 `-a` 才显示它。`penguin chat` 创建的是普通对话。旧版评估 Skill 传入的 `--source benchmark` 仍被接受，但会被忽略并给出提示。

`--timeout` 到时后，`run` 打印目前已渲染的内容和一行暗色的仍在运行提示（附 session id），然后退出 0，不中止 Task。`--json` 下则打印 `{sessionId, status: "running", text}`。`--timeout 0` 在 POST 完成后立即返回，`--json` 下打印 `{sessionId, status: "running"}`，不含 `text`。对目标模式运行，最终 JSON 对象里的 `status` 就是目标结果。

`run` 返回 Agent 的最终答案。Task 完成时，若 Agent 以 `run_in_background` 启动的命令或子智能体还欠着回报，`run` 继续等待：回报开启 Session 的下一个 Task，`run` 一并渲染，直到 Session 不再欠任何回报才退出。退出码与 `--json` 的 `status` 取最后一个 Task 的结局。从不回报的工作（例如超过让位时间仍在运行的开发服务器）不会拖住 `run`。早于这一行为的服务器不会告知是否欠着回报，此时 `run` 仍在第一个 Task 结束时退出。

在审批提示处按 Ctrl-C 会拒绝这一次工具调用。`run` 等待后台回报期间没有 Task 在运行：此时按 Ctrl-C 立即结束等待，以已有的答案（最后一个 Task 的）返回，并按该 Task 的结局退出；后台工作继续运行，其回报稍后作为新的 Task 回到 Session。其他任何时候按 Ctrl-C 都会在服务器上中止 Task。

```bash
penguin run -m "Summarize the code structure of this directory"
penguin run -m "keep going" --session 402a2e24        # reuse a session by fragment
penguin run -m "long job" --background                # returns the session id immediately
```

## penguin chat

启动逐行交互式 REPL，每行输入都会启动一个 Task。传入 `--tui`（或直接运行 [`penguin tui`](#penguin-tui)）可打开原生终端界面。

```bash
penguin chat [options]
```

新的对话在你发出第一条消息时才创建 Session，而不是在启动时。在此之前，开场横幅显示这个 Session 将使用的 Agent、Workspace 和模型；这时离开对话（`/exit`、Ctrl-C、输入结束）不会在服务器上留下任何东西：没有 Session，没有 Trace，侧栏里也没有条目。第一条消息之前输入的 `/thinking` 与 `/switch-model` 决定 Session 创建时的设置，`/compact` 与 `/clear` 会说明还没有对话。如果创建 Session 失败，例如服务器没有运行或登录已失效，消息不会丢失：错误照常显示，消息回到输入行（从管道输入时，空行即重新发送），按回车即可再次发送。

新对话打开时会读取 Project 的模型表，检查 Session 将使用的模型。Project 没有默认模型、模型不在 Project 的模型里，或者没有任何 API key 能用于这个模型时，横幅下会有一行说明，并给出修复它的 `penguin config model` 命令，例如分组没有 key 时的 `penguin config model add --provider deepseek --api-key <key>`，以及服务器可以从中读取 key 的环境变量。第一条消息之前用 `/switch-model` 选的模型也会同样检查。第一条消息照常发出，服务器拒绝时 CLI 给出同样的命令。`penguin config` 修改的是它所在机器上的 Project，所以连接远端 `--server` 时，这行说明会提示到那台机器上执行。

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--project-id <id>` / `--agent-id <id>` | 要使用的 Project 和 Agent，同 `run`。 | 见[全局约定](#全局约定) |
| `--workspace <path>` | Workspace 目录，同 `run`。 | 工作目录 |
| `--model-id <id>` / `--provider <group>` | 模型对，同 `run`。 | Project 的默认模型 |
| `--approve <mode>` | 审批模式；见[审批模式（--approve）](#审批模式--approve)。 | `allow-all` |
| `--thinking <level>` | 固定 Session 的思考等级，同 `run`。 | Session 已固定的等级，否则用 Agent 配置 |
| `--resume [sessionId]` | 恢复一个 Session（完整 id 或唯一片段）。不带 id 时，恢复 Agent 最近的 Session。 | — |
| `--verbose` | 显示完整工具输出，而不是折叠长输出；见[工具输出折叠](#工具输出折叠)。 | 长输出折叠 |
| `--tui` | 打开原生终端界面，取代逐行 REPL。与 [`penguin tui`](#penguin-tui) 完全一致。 | — |
| `--server <url>` | 目标服务器；见[服务器连接](#服务器连接)。 | — |

使用 `--resume` 时，原 Session 已固定 Workspace 和模型，`--workspace`、`--model-id` 和 `--provider` 无法覆盖它们；要换模型，在恢复后的对话里使用 `/switch-model`。`--thinking` 仍然有效：它重新固定现有 Session，从下一次 LLM 请求起生效。在上下文中途更改等级会使供应商的上下文缓存失效，所以请先压缩。退出时，如果 Session 已有历史，REPL 会打印一条可直接复制运行的 `penguin chat --resume <sessionId>` 命令。

对话会显示其 Session 的每一次运行，不论由谁发起。恢复的 Session 可能仍在运行，例如启动其 Task 的终端已经关闭：对话先显示历史，再显示这次运行已有的内容，并跟随到运行结束，然后才给出提示符。对话停在提示符时，别处（Web App 或另一个终端）发起的运行也照此显示，连同它的输入。显示运行期间，输入即插话，Ctrl-C 中断，运行等待的审批在对话里询问，`/exit` 离开对话而运行继续。Session 压缩期间发出的消息排在压缩之后运行。接续正在进行的运行需要同一版本的服务端；服务端较旧时，对话以暗色一行提示，此后只显示历史和此后的实时输出。

在终端里，REPL 会用 OSC 133 语义提示符序列标记它的提示符，也就是 shell 为终端集成输出的那组序列：`> ` 提示符前后分别是 `A` 和 `B`，提交的 Prompt 开始一轮时是 `C`，该轮结束时是 `D;0`（出错结束时是 `D;1`）。支持这些序列的终端可以在提示符之间跳转、选中某一轮的输出；在自己的终端里运行对话的程序也能据此判断对话已回到提示符。其他终端会忽略它们；只有 stdin 与 stdout 都是终端且 `TERM` 不是 `dumb` 时才会输出。这些标记仅供参考：模型输出未经过滤就写到终端，同样可能含有这些序列。

### REPL 内命令

| 输入 | 行为 |
| --- | --- |
| Task 运行期间输入或粘贴的任意文本 | 运行中插话。按 Enter 发出，多行粘贴作为一条消息；文本会排队，在两轮之间以 `[user_steering]` 用户消息的形式送达模型，同时一个 `»` 确认符会回显这段文本。你输入时渲染暂停，流式输出不会覆盖这一行。如果 Task 先结束，文本会作为下一条普通 Prompt 发送：已按 Enter 的行立即发送，尚未按 Enter 的粘贴在下一次按 Enter 时发送。下列命令不会作为插话发出：在运行或压缩期间，除 `/exit` 和 `/quit` 外都会被拒绝，并用一行写明是哪条命令，之后需要重新输入。从管道输入时也是如此。 |
| `/goal[:<budget>] <objective>` | 对给出的目标运行目标模式。可选的预算是 Token 预算，例如 `/goal:500k`。Ctrl-C 会中止整个目标。见[目标模式](/goal-mode)。 |
| `/compact` | 立即压缩当前上下文。 |
| `/clear` | 原地开启一个全新的空白 Session，仍用同一个 Workspace 和模型，由你的下一条消息创建。旧 Session 保留在服务器上，之后可用 `--resume` 恢复。 |
| `/thinking` | 显示这个 Session 的思考等级：`--thinking` 或 `/thinking` 固定的等级，否则是 Agent 配置的等级。同时列出当前模型区分得开的等级；该等级不在模型的列表中时，注明它实际按哪一档生效。 |
| `/thinking <level>` | 固定 Session 的思考等级（`none` / `low` / `medium` / `high` / `xhigh` / `max`）；在第一条消息之前输入时，Session 创建时即固定为该等级。等级不会写回 Agent 配置。 |
| `/switch-model` | 显示这个 Session 当前的模型。 |
| `/switch-model <provider> <model_id>` | 在这个 Session 内切换模型。先用当前模型总结压缩上下文（Agent 的压缩方式为 `discard` 时也不例外），然后用新模型继续对话。当前模型不可用或压缩失败时，新模型拿到的是对话 Trace 文件的路径而不是摘要，并打印一行写明这个文件；你中断压缩则保持当前模型。还没运行过的 Session 不压缩，直接切换；第一条消息之前切换，则 Session 直接以目标模型创建。目标必须已在 Project 的模型配置中（`penguin config model list`）；两个参数以空白分隔，model_id 可以包含 `/`。 |
| `/verbose` | 在折叠和完整工具输出之间切换。 |
| `/exit`、`/quit` | 退出。 |

固定的思考等级属于软限制：从下一次请求起生效，即使处在上下文中途。回复会建议先运行 `/compact`，因为更改会使供应商的上下文缓存失效。更改之后派生的子 Agent Session 继承固定的等级。

### 工具输出折叠

长工具输出——比如 `exec_command` 的结果或 `read_file` 读出的整个文件——默认折叠，以免刷满屏幕。前 4 行实时流式显示。输出结束后，REPL 打印一个省略标记（`… (+N lines, /verbose for full output)`）和最后 4 行。不超过 9 行的输出会完整显示。

折叠只影响显示：模型、Trace 和 Web App 收到的始终是完整输出。输入 `/verbose` 或以 `--verbose` 启动，即可为后续输出关闭折叠。`--resume` 展示的历史同样按此折叠。`penguin run` 从不折叠输出，因为它的输出要供管道和嵌套 CLI 使用。

### Ctrl-C

Ctrl-C 的行为取决于 REPL 当时的状态：

| 状态 | 行为 |
| --- | --- |
| 等待工具审批 | 拒绝这一次工具调用。 |
| Task 运行中 | 中止当前 Task，回到输入。 |
| 输入缓冲区非空 | 清空当前输入。 |
| 空闲且缓冲区为空 | 显示退出确认（y/N）。 |

## penguin tui

启动全屏原生终端界面 (TUI)，与 PenguinHarness 服务器上的 Agent 交互式对话。`penguin tui` 是主命令，`penguin cli` 是别名，`penguin chat --tui` 打开的是同一套全屏界面。

该命令需要能处理控制序列的交互式终端 (TTY)：没有 TTY 或 `TERM=dumb` 时，它在 stderr 上报错并以退出码 1 退出。逐行交互式 REPL 继续由 [`penguin chat`](#penguin-chat) 提供，单次执行与脚本调用继续由 [`penguin run`](#penguin-run) 提供。

```bash
penguin tui [options]
penguin cli [options]
penguin chat --tui [options]
```

`penguin tui` 沿用 [`penguin chat`](#penguin-chat) 的全部选项（含 `--verbose`），默认值与 `--resume` 规则一致。

TUI 默认以全屏方式运行，输入框与底栏固定在底部，退出时恢复原来的终端屏幕。用鼠标滚轮或 `PageUp` / `PageDown` 只滚动对话记录；流式输出默认自动跟随底部，向上翻阅时不会把视图拉回底部，按 `Ctrl+Home` 跳到顶部，按 `Ctrl+End` 回到最新输出。当一轮对话超出视图顶部、且当前用户提示词（或插话消息）已完全滚出视野时，只要正文区还能保留至少三行，顶部就会固定显示一行该提示词；只要提示词仍有任意部分在视野内，这一固定行就不会出现。

默认情况下，Markdown 会随终端宽度自适应排版，模型提供思考内容时会默认显示。代码块（`ts`、`python`、`shell`、`json`、`diff`）以及工具标题、命令、路径、差异和输出采用线性时间高亮，展示前会清除不安全的终端控制序列并遮蔽工具文本中的常见密钥格式，遇到超长行或达到单帧时间预算时回退为纯文本。对工具文本中常见密钥格式的遮蔽仅属于尽力而为的展示脱敏，并不保护粘贴的提示词、对话记录或日志。设置 `NO_COLOR` 可关闭着色。菜单与选择器将选中项的详情固定显示在列表下方，键盘切换选项时列表行不会上下跳动。

工具调用显示精简摘要，只有连续成功的已识别读取、列表或搜索调用才会合并展示。命令以 `$` 开头；精简视图下，空间允许时指标会直接显示在简短命令旁。下方默认显示最近五行输出，失败时优先显示报错，有 diff 时优先显示关键改动行。支持颜色的终端会加上轻微底色，不支持时直接显示纯文本。审批仍留在独立的提示区里。按 `Ctrl+O`（或加 `--verbose`）展开或收起更多工具输出与详情，并把合并的调用逐条展开。按 `Ctrl+T` 显示或隐藏思考过程，按 `F1`（或输入 `/help`、`/hotkeys`）打开可滚动的快捷键与指标说明。

每次工具调用单独展示自身的状态与运行指标，与整轮任务的耗时分开（按 `Ctrl+O` 查看完整详情）。单个工具的运行耗时从批准后实际开始执行起算（不含参数流式生成和等待审批时间）。工具实时流式输出时，显示近 1 秒客户端收到的 UTF-8 输出速率（`B/s` / `KiB/s`）与距上次输出的时间，区分「未收到输出」（从未收到）与 `0 B/s`（曾有输出但当前停顿）及 `—`（未知）；历史回放或断线重连追赶期间不显示实时速率与实时输出间隔。当服务端在 `exec_command` 或 `input_command` 上附带可选的结构化 `command` 元数据时，状态行会展示进程退出码、终止信号或 `background` 后台接管（可用时附进程句柄和截断前字节数），缺失时按未知处理而不默认 `exit 0`。对已识别的搜索命令（`rg`、`grep`、`git grep`），无输出时的退出码 `1` 按中性样式显示为零匹配而非报错；文件与搜索结果计数仅在未截断且可确认时展示。耗时较长的轮次会单独显示耗时，复制成功或启动 Session 前选择模型时的临时提示会显示在控制行右侧。

### 首次启动与模型配置

空白对话打开 `penguin tui`，纯文本欢迎区显示 CLI 版本、当前模型（远程 `--server` 下带远程标记）和起始命令。发出第一条消息后，欢迎区收起为单行顶栏。未配置可用模型时，欢迎区会提示 `/login`、`/model` 或 `/default`，不弹出阻断窗口，也不写入服务器。

1. 运行 `/login`，或指定 `/login <provider>`、`/login <provider>/<model_id>`。选择**账号登录**即可在浏览器授权受支持供应商（SSH 或无界面主机支持链接与手动授权码）。也可选择 **API Key 或本地端点**，配置 API Key、**自定义 OpenAI 兼容端点**或**本机 Ollama（免密钥）**。
2. 输入密钥或保存前，先核对界面显示的服务器（本机或远程）、端点地址和作用范围（Project 供应商分组或单个模型）。
3. 仅在掩码输入框（显示为 `•`）中填入 API Key 与授权码。不要把 API Key 作为 `/login` 参数传入，CLI 本地不保存供应商密钥。
4. 使用 `/model` 或 `Ctrl+L` 为当前 Session 切换模型。要更改 Project 默认模型，可在 `/login` 后设为默认，或在 `/model` 中按 `Ctrl+S`（不切换当前会话）。也可运行 `/default [provider/model_id]`，确认后更新默认模型并在当前 Session 启用。
5. 运行 `/logout` 选中已保存的 Project API Key 并确认（默认取消），只清除该项，不改动服务端环境变量。

只有 Project 所有者能保存或清除 Project 凭证，或更改 Project 默认模型。

### 底栏与指标

子 Agent 活动显示在输入框上方，展示子 Agent 的任务与实时进度（附 `/tasks` 入口提示），下方底栏将身份信息、控制项与单独一行全局用量指标分开排列。在常规高度终端中，第一行左侧显示模型、思考等级与 Workspace 路径，右侧在可用时显示 Session 标题和本地 Git 分支；第二行左侧显示权限模式、待审批数、远程标记与状态，右侧显示上下文快捷键或临时提示；最后一行专门用于全局用量指标，不会被临时提示顶掉。较矮终端会把前两行合并到该单行用量指标上方，极矮终端或浮层模式下则折叠为单行（内联审批面板弹出时会替换整个输入框与底栏）。尚未收到用量数据时，最后一行只精简显示 `ctx—` 与 `$—`。空间允许时各指标分组之间以 `|` 分隔，缺失的次要指标通常直接隐藏而非以占位横线填满，终端较窄时还会按优先级隐藏次要细节（依次省略 `μ` / `p10` / `p95`、速度折线图、`R` / `W`，以及 `↑` / `↓` 与 `TTFT`），确保核心字段保持单行显示。

随时可按 `F1`（`/help`、`/hotkeys`）查看内置指标图例。界面中出现 `—` 时表示未知（绝不代表 `0`）：

- `↑`、`↓`、`R`、`W`：主 Session 累计 Token。`↑` 为总输入（`R` 缓存读取 + `W` 未缓存/缓存写入，`R + W = ↑`），`↓` 为输出（含推理）。
- `CH`（`上次 CH`）：仅按**最近一次**正常（非压缩）主请求计算的提示缓存命中率 `R / (R + W)`，不同于整场会话的累计均值。
- `ctx`：主 Session 当前上下文窗口占用（子 Agent 运行期间保持主会话数值）。压缩完成后在下次正常请求回报前以 `~` 标为估算，未知时显示 `ctx—`。
- `ctx ~… tok`（工具状态行）：由 Penguin Core 启发式规则估算的单次工具输出文本 Token 数，独立于底栏的主 Session `ctx`、供应商计费用量与当前留存上下文占比。估算不含图片和参数，随输出到达更新（最终结果文本可能不同），合并调用按 `Ctrl+O` 展开后逐条显示，状态行较窄时可省略。
- `$`、`$…+`、`未定价`（英文 `unpriced`）：服务端计价的 Session 总费用，在接入会话、进入空闲以及后台子 Agent 结束时刷新。费用**包含子 Agent** 及其他已记录的会话用量，运行中可能短暂滞后；`$…+` 表示部分计价，缺少价格时显示未定价；过长的极小服务端费用会压缩为 `<$0.001`（保留 `+`）以保持在 8 列以内。
- `TTFT`：最近一次正常主请求至首个非空流式有效载荷（含推理或工具参数）的延迟，已排除审批等待。不含流式增量的回放会省略 `TTFT`，不伪造首包延迟。
- `tok/s`、`上次 …/s`、`~`、`μ`、`p10`、`p95`、`n20` 与速度折线图 (sparkline)：单位为 `tok/s`、已排除审批等待的输出速度。实时流式阶段先按收到的 UTF-8 字节估算并显示 `~… tok/s`，完成后改用供应商回报的输出 Token；已完成请求的速度显示为 `上次 290/s`（单位 `tok/s`），估算值（如无流式增量的回放）显示为 `上次 ~50/s`。`μ`（均值）、`p10` / `p95`（累计满 20 次实测实时请求 `n20` 后显示）与折线图只统计已完成的实测实时请求，不计入估算回放。
- 符号约定：`~` 表示估算值或压缩后待更新上下文，`+` 表示部分计费，`—` 表示未知（区别于 `0`），`上次` / `last` 表示最近一次已完成请求而非当前流式解码。

### 会话生命周期

新对话在发出第一条消息时才在服务器上创建 Session。未发消息就离开界面，服务器上不会留下任何 Session 或 Trace。

TUI 作为瘦客户端接入服务器，连接规则见[服务器连接](#服务器连接)。Session 与运行中的 Task 归服务器所有，在 Web App 中同样可见。你也可以用 [`penguin session`](#penguin-session) 或 [`penguin chat --resume`](#penguin-chat) 查看并接续这些会话。

Task 运行期间要离开 TUI，可输入 `/exit`（或 `/quit`），或在草稿为空时按 `Ctrl+D`。空闲且草稿为空时，连按两次 `Ctrl+C` 也会离开。离开只断开本地连接，Task 仍在服务器上继续执行。之后可用 `penguin tui --resume` 重新接回，或用 [`penguin session log`](#penguin-session-log) 跟踪进度。

按 `Escape` 从不退出 TUI。它用于中断运行、取消补全或历史搜索、从嵌套设置选择器返回 `/settings` 或从任务详情返回 `/tasks` 列表、关闭弹层，在审批提示处只拒绝这一次工具调用。需要工具审批时，内联审批面板会暂时替换输入框与底栏（含运行提示），同时保留已有草稿。即使父会话处于空闲状态，TUI 仍会处理后台子 Agent 的审批请求。审批面板会将项目规则原因、模型说明与实际执行的完整命令及参数分开标注。

审批内容较长时，按 `PgUp` 或 `PgDn` 翻页查看末尾参数后再决定。可用方向键（或 `j`、`k`、`Tab`）加 `Enter` / `Space` 确认，也可按 `y` 允许，或按 `n`、`Escape`、`Ctrl+C` 拒绝。面板出现后的半秒内，用于选择和确认的按键不起作用，避免正在输入的文字误答审批；每按一次，等待就重新开始；只有同一个键一直重复时，才以五秒为限。对面板没有意义的文字也会开始等待，无论面板已经打开多久。这些按键也不会进入草稿。如果后面还有审批在等待，回答后面板会一直保留到下一个审批出现，最长一秒。面板关闭后的 0.7 秒内，`Enter` 不会发送草稿，除非你继续键入；其他按键立即可用。`Escape` 与 `Ctrl+C` 立即拒绝。审批期间 `Ctrl+O` 与 `Ctrl+T` 仍可展开查看，而 `Ctrl+D`、选择器、`/help` 与 `Ctrl+G` 暂不可用。

### 快捷键与命令

| 按键 | 作用 |
| --- | --- |
| `Enter` | 提交消息，或在 Task 运行期间插话。 |
| `Alt+Enter` | 将后续消息排入队列，待当前运行结束后发送。 |
| `Shift+Enter` | 插入换行（也支持 `Ctrl+J` 或行尾 `\`）。 |
| `Alt+Up` | 撤回最新一条排队消息到草稿，或调回上一条历史输入。 |
| `Escape` | 中断当前运行、取消补全或历史搜索、从 `/settings` 嵌套选择器或 `/tasks` 详情返回上一级、关闭弹层，或在审批时只拒绝这一次工具调用。 |
| `PgUp` / `PgDn` | 滚动对话记录（也支持鼠标滚轮，输入框与底栏保持固定）；审批内容较长时翻页查看末尾参数后再决定。 |
| `Ctrl+Home` / `Ctrl+End` | 跳到对话记录顶部（`Ctrl+Home`）或回到最新输出（`Ctrl+End`）。 |
| `Ctrl+C` | 清空草稿、取消历史搜索、中断运行、拒绝审批、关闭弹层，或空闲时连按两次离开。 |
| `Ctrl+D` | 草稿为空时退出并断开连接（审批期间忽略）。 |
| `Ctrl+G` | 暂停 TUI 并在 `$VISUAL` 或 `$EDITOR` 中编辑当前草稿。 |
| `Ctrl+L` | 打开模型选择器（列出可用对话模型与配置入口）。选中可用模型后按 `Ctrl+S` 可保存为 Project 默认模型，不切换当前会话。 |
| `Ctrl+P` / `Shift+Ctrl+P` | 在可用对话模型（或本次会话通过 `/scoped-models` 限定的子集）之间向前或向后轮换。 |
| `Shift+Tab` | 按当前模型列出的等级（至少两档）循环切换 Session 的思考等级；否则回退到全部六档（`none`、`low`、`medium`、`high`、`xhigh`、`max`）。 |
| `Ctrl+O` | 展开或收起更多工具输出与详情，并将合并的读取、列表或搜索调用逐条展开。 |
| `Ctrl+R` | 搜索本次运行已提交的提示词，并将选中内容放回草稿。 |
| `Ctrl+T` | 显示或隐藏模型提供的思考过程（有内容时默认显示）。 |
| `Ctrl+X` | 草稿为空且无弹层、输入框、审批或补全菜单时，将最新一条可见助手回复复制到本地剪贴板。 |
| `F1` | 打开或关闭可滚动的快捷键与指标说明浮层。 |
| `/` / `@` | 补全斜杠命令，或插入本地 Workspace 路径（远程 `--server` 下关闭）。 |

除 [REPL 内命令](#repl-内命令)（及已安装的插件输入模式）外，TUI 另提供配置、会话管理与交互式选择器命令。

| 命令 | 行为 |
| --- | --- |
| `/login [provider]`、`/login <provider>/<model_id>` | 打开模型与凭证配置（选择**账号登录**，或选择 **API Key 或本地端点**），按已知 `<provider>` 进入对应流程，或配置单个 `<provider>/<model_id>`。不要将 API Key 作为参数传入，仅在掩码输入框中填写。Task 运行期间不可用。 |
| `/logout` | 选择并清除 Project 配置中保存的单项 API Key（确认默认选中取消），不改动服务端环境变量。Task 运行期间不可用。 |
| `/default [provider/model_id]` | 选择或指定可用对话模型为 Project 默认模型（支持 `<provider>/<model_id>` 或 `<provider> <model_id>`，需确认）并在当前 Session 中启用。Task 运行期间不可用。 |
| `/model [provider/model_id]` | 打开当前 Session 的可用对话模型选择器（`Ctrl+L`），按 `Ctrl+S` 可保存为 Project 默认模型而不切换当前会话，也可从中进入 `/login`。选择器搜索和提交前的 `/model` 参数补全支持跨供应商与模型按词匹配。直接切换时需传入 `<provider>/<model_id>` 或 `<provider> <model_id>`，目标未配置时会转入 `/login`。Task 运行期间不可用。 |
| `/scoped-models [reset]` | 勾选本次 TUI 进程中参与 `Ctrl+P` 与 `Shift+Ctrl+P` 轮换的可用对话模型（仅按 Project 存在内存中，不写入磁盘）。传入 `reset`（或 `clear`、`all`）恢复全部可用模型。 |
| `/settings` | 打开快捷设置菜单，集中调整模型、配置状态、Project 默认模型、移除 API Key、思考等级、权限模式、工具输出展开、思考过程显示与切换 Session。在模型、思考等级、权限与会话的嵌套选择器中按 `Esc` 返回 `/settings`。登录与配置向导独立运行。 |
| `/permissions [mode]` | 为新草稿或空闲 Session 打开权限模式选择器，或直接指定模式如 `/permissions read-only`（见[审批模式（--approve）](#审批模式--approve)）。选择 `allow-all` 需要明确确认，且 Project 策略仍会生效。 |
| `/session` | 显示当前 Session 详情（Session id、标题、状态、Project、Agent、模型、思考等级、审批模式、Workspace、服务连接、已启用的输入模式、Token 与上下文用量以及恢复命令）。 |
| `/thinking [level]` | 不带参数时打开思考等级选择器，按当前模型列出的等级（至少两档）展示，否则回退到含 `none` 在内的全部六档。带参数时可直接固定六档中的任意等级；若模型未列出该等级，提示会注明实际按哪一档生效。 |
| `/agent [agent_id]` | 打开 Project 的 Agent 选择器（或按 id 切换），并在所选 Agent 下开启新对话。 |
| `/tasks` | 打开当前 Session 的只读可搜索子 Agent 列表（运行期间也可用），按完整子 Session id 标识并按活跃优先排序（`等待审批`、`运行中`、`空闲`）；子 Agent 行显示任务与实时进度，按 `Enter` 查看单个子 Agent 详情（`Enter` 刷新、`Esc` 返回列表，不提供终止或发消息操作）。逐项展示该子 Agent 自身的状态（不从空闲推断成功）、待审批项、工具次数、耗时与实时活跃间隔（回放时省略）、自身 Token / `最近 CH` / 上下文（嵌套子 Agent 用量单列）、实测模型速度（非解码中标 `上次`，不足 `n20` 时隐藏 `p10`/`p95`）、可用时的服务端费用与最近活动记录。与切换当前 Agent 的 `/agent` 不同。 |
| `/resume [session_id]` | 打开当前 Agent 的近期 Session 选择器，或按完整 id、唯一片段切换。 |
| `/new` | 原地开启全新空白对话（`/clear` 别名）。Task 运行期间不可用。 |
| `/fork [turn]` | 从当前 Session 已完成的助手回复中选择节点，在服务器上分叉出截至该轮的新 Session 并切换过去。Task 运行期间不可用。 |
| `/clone` | 立即从最近一次已完成的助手回复分叉出新 Session 并切换过去。Task 运行期间不可用。 |
| `/tree [query]` | 打开当前 Agent 的会话切换器（按 Workspace 优先，同 Workspace 会话排前并按活跃时间排序）并切换。分叉作为独立 Session 保存且无父子关联，不展示精确谱系。 |
| `/name [title]` | 为当前 Session 设置手动标题（1–120 个字符，不能含控制字符或双向覆盖字符）。省略参数时打开内联输入框。 |
| `/copy` | 将最新一条可见主会话助手回复复制到本地剪贴板（支持 `pbcopy`、`wl-copy`、`xclip`、`xsel`、`clip.exe` 或 PowerShell）。 |
| `/export [path]` | 将可见对话记录（思考过程仅在当前可见时包含）导出为当前本地目录内的新 `.md` 或 `.html` 文件，不覆盖已有文件。导出时会尽力清理常见凭证格式，分享前请自行检查文件内容。 |
| `/reload` | 从运行中的服务器重新加载 Project 模型列表与当前 Agent 已安装的插件命令，无需重启即可刷新补全和界面状态。 |
| `/help`、`/hotkeys` | 打开可滚动的快捷键与指标说明浮层（同 `F1`）。 |

`/compact`、`/clear`、`/new`、`/goal`、模型配置与切换模型需等当前运行结束或中断后再执行。`Ctrl+G` 需要先设置 `$VISUAL` 或 `$EDITOR`，编辑器正常退出后将保存的内容写回草稿。

### 排队撤回与纯文本限制

服务器上有排队消息时，`Alt+Up` 会撤回最新一条（优先续发，其次插话），并放在当前草稿上方，不覆盖已写内容。若该消息已开始执行，草稿保持不变。没有排队消息时，`Alt+Up` 从本地历史调回上一条输入。按 `Ctrl+R` 可搜索本次运行已提交的提示词（跳过带参数的 `/login`）。用方向键选择匹配项，按 `Enter` 放回草稿继续编辑而不发送，按 `Escape` 或 `Ctrl+C` 取消并保留原草稿和光标位置。

TUI 只支持纯文本输入与编辑，不支持上传图片或文件附件。`@` 补全只插入路径文本，连接远程 `--server` 时关闭。若最新排队消息带图片、文件附件或中断标记（如从 Web App 排入），`Alt+Up` 会拒绝撤回以免丢弃这些数据。这类消息请在 Web App 中撤回或编辑，或等待其执行。如果终端不会标记粘贴的文本，Penguin 会检查快速连续输入，减少误发送。设置 `PENGUIN_TUI_PASTE_GUARD=0` 可关闭这项检查。

```bash
penguin tui                                       # 在当前目录打开 TUI
penguin cli --workspace ./repo --agent-id helper  # 使用别名并指定目录与 Agent
penguin tui --resume                              # 恢复 Agent 最近的会话
penguin tui --resume 402a2e24                     # 按 id 片段恢复会话
penguin chat --tui --server http://127.0.0.1:7364 # 通过 chat --tui 启动同一界面
```

## penguin session

在终端里操作 Project 的会话：`ls` 列出会话，`log` 渲染一个会话的历史，`input` 向会话发送消息或轮询它最后的回答，`rename` 设置会话标题，`subagents` 列出会话的子会话及其是否在运行。

```bash
penguin session ls [options]
penguin session log [session_id] [options]
penguin session input [session_id] [options]
penguin session rename [session_id] -t <title> [options]
penguin session subagents [session_id] [options]
```

### penguin session ls

列出 Project 的 Session，按最近活跃时间倒序，默认覆盖所有 Agent，用 `--agent-id` 可只看一个。子 Agent 与公司模式的 Session 不在其中，它们由父会话的 Agent 面板和公司模式打开。各列依次为：短 id（即 8 位十六进制尾部，其他命令可以把它当作片段使用）、Agent、标题、运行中/空闲、最近活跃时间和 Workspace 路径的末段。已归档的 Session 只有加 `-a` 才显示：包括你归档的，以及在 Web App 中取消归档之前由程序打开的 Session，例如 `run` 创建的 Session、Agent API 的会话和定时任务新开的 Session。

```bash
penguin session ls [options]
```

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--project-id <id>` / `--agent-id <id>` | 范围。不带 `--agent-id` 时列出 Project 的所有 Agent。 | 见[全局约定](#全局约定) |
| `-a, --all` | 包含已归档的 Session。 | — |
| `--days <n>` | 只列出最近 n 个自然日内有活动的 Session。今天算第 1 天，所以 `--days 2` 覆盖昨天和今天，与 `cost --days` 一致。可与 `-a` 和 `--json` 组合。 | — |
| `--json` / `--server <url>` | 见[全局约定](#全局约定)。 | — |

```bash
penguin session ls
penguin session ls --agent-id default_agent -a
penguin session ls --json
```

### penguin session log

用与 REPL 相同的渲染器渲染一个 Session 的历史。session id 可省略：省略时命令使用 Agent 最近的 Session（见[全局约定](#全局约定)），所以直接运行 `penguin session log` 就能看到刚才发生的事。

```bash
penguin session log [session_id] [options]
```

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--tail <n>` | 只显示最后 n 条记录。 | 全部记录 |
| `-f, --follow` | 历史播完后继续跟踪实时流。只读：Ctrl-C 脱离，不改动 Session。 | — |
| `--timeout <duration>` | 跟踪这么长时间后停止（软让出，退出 0）。只在配合 `-f` 时有意义。 | — |
| `--project-id <id>` | 片段搜索的范围。 | `PENGUIN_PROJECT_ID`，否则 `default_project` |
| `--agent-id <id>` | 省略 session id 时，取这个 Agent 最近的 Session。 | `PENGUIN_AGENT_ID`，否则 `default_agent` |
| `--json` / `--server <url>` | `--json` 打印原始消息数组；配合 `-f` 时，消息一到就以每行一条 JSON 打印。跟随打印的消息中，图片是指向服务器的链接（`/api/sessions/<id>/stream-image/<sha256>`，见 [Server API](/server-api#传输格式)），而不是 `data:` URL。 | — |

```bash
penguin session log                    # the agent's most recent session
penguin session log 402a2e24 --tail 20
penguin session log 402a2e24 -f
```

### penguin session input

向一个 Session 发送消息；不带 `-m` 时，则轮询它最后一次的回答。session id 可省略：省略时命令使用 Agent 最近的 Session（见[全局约定](#全局约定)），所以直接运行 `penguin session input` 就能回答「我的 Agent 最后说了什么」。

```bash
penguin session input [session_id] [options]
```

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `-m, --message <text>` | 消息文本。省略它则改为轮询最后一次 助手回复。 | — |
| `--timeout <duration>` | 软让出的等待预算。带 `-m` 时，到时后命令像 `run` 一样脱离，`--timeout 0` 在送达后立即返回。不带 `-m` 时，命令在到时点拍快照（`0` 表示立即拍），并注明 Session 仍在运行。 | 无限等待 |
| `--project-id <id>` | 片段搜索的范围。完整 session id 无需此选项。 | `PENGUIN_PROJECT_ID`，否则 `default_project` |
| `--agent-id <id>` | 省略 session id 时，取这个 Agent 最近的 Session。 | `PENGUIN_AGENT_ID`，否则 `default_agent` |
| `--json` / `--server <url>` | 见[全局约定](#全局约定)和下文的 JSON 结构。 | — |

带 `-m` 时，无论 Session 处于什么状态，消息都以一次请求发出：空闲的 Session 启动一个新 Task；运行中的 Session 把文本作为插话，在两轮之间送达；正在压缩或处于两次运行之间的 Session 则把它排在当前运行之后。默认情况下，命令会等待并渲染，直到这一轮完成；排队的消息等的是它自己启动的那次运行，仍在排队时按 Ctrl+C 会撤回这条消息，而不是停止前面的运行。消息从队列中撤回（无论是按 Ctrl+C 还是由其他客户端撤回）时报告 `aborted`。这一轮中止或失败时以 1 退出。与 `run` 一样，命令会等完这一轮仍欠着的后台回报，渲染它们开启的 Task，并按最后一个 Task 报告；等待期间按 Ctrl+C 立即结束等待，以已有的答案返回，不停止任何工作。

不带 `-m` 时，命令是一次轮询，语义与 `input_subagent` 的空 Prompt 一致。它打印 Session 最近一次完整的 助手文本——从历史末尾取得的最后一次回答的幂等快照。思考、工具输出与压缩摘要一概跳过，也不会排队或插话。如果 Session 正在运行，命令会先静默等待，给了 `--timeout` 就最多等这么久（`--timeout 0` 表示立即拍快照）；这一轮结束时仍欠着的后台回报也一并等完。到时如果 Session 仍在运行，命令打印最新文本并注明仍在运行，退出 0。

`--json` 下：

- 带 `-m` 时，命令打印 `{sessionId, status, text}`，`status` 取 `completed`、`aborted`、`failed` 或 `running`；`failed` 时附带 `error: {code, message}`，与 `run` 相同。`--timeout 0` 的结构没有 `text`。
- 轮询形式打印 `{sessionId, status, text}`，`status` 取 `idle` 或 `running`，还没有回复时 `text` 为 `""`。

```bash
penguin session input 402a2e24 -m "also check the tests"
penguin session input 402a2e24 -m "queue this" --timeout 0    # deliver and return immediately
penguin session input 402a2e24                    # poll: print the last assistant reply
penguin session input                             # poll the agent's most recent session
penguin session input 402a2e24 --timeout 5m       # poll, waiting out a running turn up to 5 minutes
```

### penguin session rename

设置 Session 的标题。这与 Web App 的「重命名对话」是同一种手动重命名，自动生成的标题不会覆盖它。命令发送 `PATCH /api/sessions/<id>`，由 API 既有的 Project 访问检查把关。CLI 以本机 API token 或 `penguin auth login` 的登录认证，不另加任何鉴权，所以这条命令能重命名该凭据可达的任何 Session。

```bash
penguin session rename [session_id] -t <title> [options]
```

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `-t, --title <title>` | 新标题，必填。连续空白折叠为一个空格，结果须为 1–120 个字符。服务器拒绝控制字符与双向覆盖字符。 | — |
| `--project-id <id>` | 片段搜索的范围。完整 session id 不需要。 | `PENGUIN_PROJECT_ID`，否则 `default_project` |
| `--agent-id <id>` | 省略 session id 时，取哪个 Agent 的最近一次会话。 | `PENGUIN_AGENT_ID`，否则 `default_agent` |
| `--json` | 打印 `{sessionId, title}`，取代完成提示行。 | — |
| `--server <url>` | 见[服务器连接](#服务器连接)。 | — |

显式给出的 `session_id` 总是优先。在 Session 内省略它时，命令重命名调用它的 Session（`PENGUIN_SESSION_ID`），所以被要求「重命名这个对话」的 Agent 改的是自己的对话。只有 `PENGUIN_SESSION_ID` 未设置时，才回退到该 Agent 最近一次会话，那可能是另一个并行的会话。

```bash
penguin session rename -t "Q3 发布准备"              # 会话内：重命名当前会话
penguin session rename 402a2e24 -t "Q3 发布准备"     # 会话外：按片段重命名
penguin session rename 402a2e24 -t "Q3 发布准备" --json
```

### penguin session subagents

列出一个 Session 的子会话（新派生的在前）及其是否在运行。子会话不会出现在 `session ls` 中；在终端里要看它们用这条命令，Agent 也用它在 shell 里确认自己的子会话是否还在运行。数据来自 Web App 智能体面板读取的同一列表（`GET /api/sessions/<id>/subagents`）：子会话自己的 Trace 以一个已开始、尚未结束的 Task 收尾，即为运行中。服务器崩溃留下的未闭合 Task 会在服务器下次装载时被闭合，所以以这种方式中断的子会话显示为空闲。

```bash
penguin session subagents [session_id] [options]
```

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--running` | 只列运行中的子会话。 | — |
| `--project-id <id>` | 片段搜索的范围。完整 session id 不需要。 | `PENGUIN_PROJECT_ID`，否则 `default_project` |
| `--agent-id <id>` | 省略 session id 时，取哪个 Agent 的最近一次会话。 | `PENGUIN_AGENT_ID`，否则 `default_agent` |
| `--json` / `--server <url>` | 见[全局约定](#全局约定)与下文的 JSON 形态。 | — |

session id 的取法与 `session rename` 相同：显式给出的总是优先；在 Session 内省略时，列出调用它的 Session（`PENGUIN_SESSION_ID`）的子会话。只有 `PENGUIN_SESSION_ID` 未设置时，才回退到该 Agent 最近一次会话，并在 stderr 上用一行暗色的 `[latest]` 标注。

列：`SUBAGENT_ID`（父会话拿到的 `subagent_id`，可直接交给 `input_subagent`；服务器未给出时取子会话 Session id 末尾 8 位十六进制）、Agent、标题、运行中/空闲，以及最近一个 Task 的开始与结束时间。`--json` 下打印数组，每项为 `{sessionId, subagentId, agentId, title, running, taskBeganAt?, lastTaskEnd?}`，其中 `sessionId` 是完整 id，运行中的子会话没有 `lastTaskEnd`。没有子会话时打印一行说明，退出码为 0。

```bash
penguin session subagents                    # 会话内：列出自己的子会话
penguin session subagents --running --json   # 只看运行中的，供脚本解析
penguin session subagents 402a2e24           # 按片段查看另一个会话的子会话
```

## penguin agent

`agent ls` 列出 Project 的 Agent，包括 id、名称、会话数和描述。`agent create` 创建 Agent。`agent export` 与 `agent import` 以 Agent 目录的 zip 搬运 Agent，见 [penguin agent export 与 import](#penguin-agent-export-与-import)。`agent plugin` 在 Agent 上安装和卸载插件库中的插件，见 [penguin agent plugin](#penguin-agent-plugin)。`agent api` 管理 Agent 的 API，见 [penguin agent api](#penguin-agent-api)。

```bash
penguin agent ls [--project-id <id>] [--json] [--server <url>]
penguin agent create --agent-id <id> [options]
```

`agent create` 的选项：

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--agent-id <id>` | Agent id，同时也是它的目录名。必填。 | — |
| `--name <name>` / `--description <text>` | 显示名称和描述。 | — |
| `--author <author>` | 由谁创建这个 Agent：`user`、`agent` 或 `company`。 | 在对话中运行时为 `agent`，否则为 `user` |
| `--plugins <names>` | 要预装的插件库插件名，逗号分隔，每个插件连同各自的 Skill 和钩子包一起安装。名称未知时直接拒绝，此时还没有创建任何东西。 | — |
| `--default-plugins` | 同时安装插件库默认预装的插件；省略该参数（或传入兼容别名 `--no-default-plugins`）则不安装默认插件。 | `false` |
| `--project-id <id>` / `--json` / `--server <url>` | 见[全局约定](#全局约定)。 | — |

```bash
penguin agent ls
penguin agent create --agent-id helper --name "Helper" --plugins software-development
```

### penguin agent export 与 import

```bash
penguin agent export <agent-id> [--out <file>] [--no-skills] [--no-hooks] [--no-memory] [--no-workbenches] [--no-workbench-data] [--schedules] [--traces none|last:<N>|<from>..<to>] [--project-id <id>] [--json] [--server <url>]
penguin agent import <file.zip|file.tar.gz|directory> [--agent-id <id>] [--overwrite] [--project-id <id>] [--json] [--server <url>]
```

`export` 把 Agent 保存为 `<agent-id>-<yyyymmdd>.zip`（或 `--out` 指定的文件），缺省与 Web App 的导出弹窗相同：除定时任务外的全部部件，不含 Trace。`--traces last:<N>` 取最近活跃的 N 个 Session（1~500），各自连同它启动的 Subagent 会话；`--traces 2026-10-01..2026-10-31` 取这些日期目录中的 Session。密钥保险柜从不进包。见[导出和导入 Agent](/agents#导出和导入-agent)。

`import` 原样上传 zip，或在 1.0 之前也接受 `.tar.gz` 快照包。目录即 Agent 目录，含 `agent_state/` 以及（如有）`traces/`，以目录名为顶层打成 zip，不含 `node_modules` 与 `.git`。id 取 `--agent-id`，没有则取 zip 的顶层目录名或目录名。id 已被占用时拒绝并提示如何覆盖：`--overwrite` 先写一份备份快照，再替换该 Agent 的 State，仅 Project owner 可用。命令打印新建还是覆盖、版本，以及因本服务器已有而跳过的 Session。

```bash
penguin agent export helper --traces last:20
penguin agent import helper-20261109.zip --agent-id helper_copy
penguin agent import ./ported/my_agent
```

### penguin agent plugin

```bash
penguin agent plugin add <plugin...> --agent-id <id> [--project-id <id>] [--json] [--server <url>]
penguin agent plugin rm <plugin> --agent-id <id> [--delete-data] [--project-id <id>] [--json] [--server <url>]
```

`add` 把服务端插件库中的插件安装到 Agent 上，与**插件**页的**安装到 Agent** 相同：每个插件的 Skill、钩子包、MCP Server 与 Workbench 复制到 Agent 上，要么全部装上，要么一个也不装——名字未知，或 Agent 已有同名的其他 MCP Server，整个请求都会被拒绝。插件名用 `penguin plugin list` 打印的名字（npm 包名，如 `@acme/penguin-notes`）或插件名（`penguin-notes`）均可。每个工作台复制进 Agent 的 State，由服务端装载并放进应用中心；复制的每一部分都记录插件的 npm 版本。再次添加会按插件库的当前内容重写 Agent 上的副本：链接的插件包读的就是它的目录，所以改动无须新版本即可同步到 Agent。插件从 Agent 的下一个任务起生效；它的服务端模块需要等管理员启用时，命令会说明。`rm` 从 Agent 卸载插件，仅 Project owner 可执行。它的工作台数据保留在 Agent 目录中（`app/data/<workbench>`），命令会打印位置，重新安装该插件即可找回；加 `--delete-data` 则一并删除这些数据。插件须已在插件库中，`penguin plugin install` 负责把它放进去。

```bash
penguin plugin install ./acme-penguin-notes-1.2.0.tgz
penguin agent plugin add @acme/penguin-notes --agent-id helper
penguin agent plugin rm penguin-notes --agent-id helper
```

### penguin agent api

管理 Agent 的 [Agent API](/agent-api)，作用与它的 **API** 标签页相同：是否允许程序调用、无密钥访问、API 会话起始的审批模式，以及密钥。任何成员都能执行 `status` 和 `keys ls`；所有修改，服务器只接受 Project 所有者发起，`server` 只接受管理员发起。

所有修改还需要人的登录。服务器以 `human_required` 拒绝携带本地 API token 的修改：每个 Agent 的命令都带着这个 token，而 Agent 不得自行对外开放。先运行一次 `penguin auth login`，或在服务器本机运行 `penguin auth token`；此后在 Session 之外，被拒的修改会由 CLI 带着这个登录再发一次。没有登录，或服务器不再接受它时，修改命令打印这条提示并以退出码 1 退出。

```bash
penguin agent api status        --agent-id <id> [--project-id <id>] [--json] [--server <url>]
penguin agent api enable        --agent-id <id> [--open | --no-open] [--approve <mode>] [...]
penguin agent api disable       --agent-id <id> [...]
penguin agent api set           --agent-id <id> [--open | --no-open] [--approve <mode>] [...]
penguin agent api keys ls       --agent-id <id> [...]
penguin agent api keys create   --agent-id <id> --name <name> [...]
penguin agent api keys rm <keyId> --agent-id <id> [...]
penguin agent api server on|off [--json] [--server <url>]
```

| 命令 | 作用 |
| --- | --- |
| `status` | 打印 API 是否开启、无密钥访问、审批模式、Base URL（服务器地址加上 `/api/amsp/v1`）、Agent ID（`<projectId>/<agentId>`）、密钥数量和服务器总开关。`--json` 打印 `{agent, baseUrl, api, serverEnabled}` |
| `enable` | 开启 API；`--open` / `--no-open` 和 `--approve` 在同一个请求里设置无密钥访问和审批模式。打印执行后的状态 |
| `disable` | 关闭 API。无密钥访问、审批模式和密钥都会保留。打印执行后的状态 |
| `set` | 修改无密钥访问或审批模式，不改变开关。两者都没给时不发送任何请求，以非零码退出 |
| `keys ls` | 列出密钥：id、名称、前缀、创建时间和最近使用时间（尚未被运行使用时为 `从未`）。`--json` 打印数组 |
| `keys create` | 新建密钥。stdout 上只有密钥本身，确认信息写到 stderr，所以 `KEY=$(penguin agent api keys create …)` 恰好取到密钥。密钥只显示这一次。`--json` 打印 `{key, secret}` |
| `keys rm` | 按 id 删除密钥；出示它的程序从下一个请求起即被拒绝。id 不存在时以 `key_not_found` 失败 |
| `server` | 为整台服务器开启或关闭 Agent API（`agentApiEnabled`）。关闭后所有 Agent 的 API 请求都被拒绝，各 Agent 的设置和密钥保留。`on`、`off` 以外的状态不发送任何请求，直接失败 |

选项：

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--agent-id <id>` | 目标 Agent。必填：与其他命令不同，它不会回退到 `PENGUIN_AGENT_ID` 或 `default_agent`，任何 Agent 都不会因默认值而被对外开放。 | — |
| `--open` / `--no-open` | 允许无密钥访问 / 要求密钥（`enable`、`set`）。 | 不变 |
| `--approve <mode>` | 新建 API 会话起始的审批模式，见[审批模式（--approve）](#审批模式--approve)。需要确认时，确认请求发给调用方程序（`enable`、`set`）。模式未知时，在发出任何请求之前失败。 | 不变 |
| `--name <name>` | 密钥名称，1–64 个字符（`keys create`，必填）。 | — |
| `--project-id <id>` / `--json` / `--server <url>` | 见[全局约定](#全局约定)。 | — |

```bash
penguin auth login
penguin agent api enable --agent-id helper --approve read-only
KEY=$(penguin agent api keys create --agent-id helper --name ci)
penguin agent api status --agent-id helper --json
```

## penguin project

`penguin project ls` 列出这个账号能访问的 Project——自己的和共享的——包括 id、显示名称和角色。支持 `--json` 和 `--server`。

```bash
penguin project ls
```

## penguin plugin

在服务端安装和移除插件，这是管理员的操作：CLI 用服务端的本地 API token 发起调用，这个 token 代表管理员，因此 Agent 可以在对话中审阅插件后自行安装。每个命令都支持 `--project-id`（缺省依次取 `PENGUIN_PROJECT_ID`、`default_project`）、`--json` 和 `--server`。

- `penguin plugin install <specifier>` 把插件安装到服务端：npm 包名，可带版本、范围或标签（`@scope/name`、`name@1.2.0`），或指向 git 仓库或 tarball 的 https 链接（`https://github.com/o/r`、`github:o/r#v1`）。其他来源，例如不是插件包目录的路径、`http:` 链接或指向仓库中某个文件夹的链接，服务端会拒绝。只含 Skill、钩子、MCP Server 或工作台的插件进入插件库，再用 [`penguin agent plugin add`](#penguin-agent-plugin) 或在**插件**页把它安装到 Agent 上；带服务端模块的插件还会为该 Project 启用并立即载入，服务端上正在进行的 Agent 运行会被中止。
- `penguin plugin install <file.tgz>` 从 `npm pack` 生成的本地 tarball 安装插件包（`.tgz` 或 `.tar.gz`，所有文件位于唯一的顶层目录下）。CLI 先把它解包到临时目录：有路径会落到包外，或超出插件包的上限（2000 个文件、合计 50MB）时即拒绝，不发送任何内容；链接与设备文件从不写出。随后按下面的目录方式安装。
- `penguin plugin install <directory>` 从本地目录安装插件包，目录里须有 `package.json`（与 npm 包名同名时以目录为准）。包须已构建：服务端读取的是它的 `ifaces.json`，所以先用 `penguin plugin build` 构建，或运行包自己的构建（`npm install`，然后 `npm run build`，即运行 `penguin-kit build`）；没有 `ifaces.json` 的目录在发送任何内容之前即被拒绝。CLI 随后用插件库自己的读取器读取它，插件库会拒绝时就停下，不发送任何内容；随后把目录打成 zip（不含 `node_modules`、`.git` 和 `.npmrc`），按**上传 zip 包**的方式上传。服务端已装有该包的其他版本时，命令会说明，加上 `--overwrite` 即可替换。加上 `--overwrite` 时，不含服务端模块的包在同一版本下也会被替换，改过的包不必换版本即可重新上传；带服务端模块的包同一版本保持不动，须换新版本。包可以只带 MCP Server（在 `src/index.ts` 中以 `mcpServers` 贡献声明）；上传之后，命令为包携带的每个 Server 打印一行：名称、传输方式和目标，目标是 URL，或 stdio Server 在服务器上运行的命令。Agent 正是这样安装它转换好的插件，见[导入与导出插件](/skills#导入与导出插件)。
- `penguin plugin link <directory>` 把本机的插件包目录链接进服务端的插件前缀：目录留在原地，服务端就地装载它，改动目录后下一次装载即生效，不必每次都打包上传。任何类型的插件都能链接：服务端模块，或只含 Skill、钩子、MCP Server 与工作台的包（插件库直接读目录，改动后再次添加到 Agent 即可同步过去）。链接需要服务端有 npm：桌面端未装 Node.js 时没有 npm，这时用 `penguin plugin install <directory>`。CLI 先用插件库自己的读取器读目录，插件库会拒绝时就停下，不发送任何内容；服务端随后把目录记为前缀的 `file:` 依赖，npm 会把它落成指向目录的符号链接。该名字已在前缀安装时，命令会说明，加上 `--overwrite` 才替换成链接。插件页把链接的插件与安装的插件并排显示，带 **链接** 标记（指向即见目录路径），版本与描述直接读目录：改动后刷新即见新值，目录被删则如实显示该行的故障。`penguin plugin remove` 摘除链接，作者目录原样不动。
- `penguin plugin build [directory]` 构建目录（缺省为当前目录）中的插件包：用本 PenguinHarness 自带的生成器（`penguin-kit build`）编译包的 `tsconfig.json` 并写出 `ifaces.json`，包不需要 `node_modules`，也不下载任何东西。随后按插件库的方式读取这个包，打印插件库对它的每条警告，并列出包携带的内容。没有 `tsconfig.json` 的目录会被拒绝。以单个文件推送到机器上的 CLI 没有生成器，会如实说明；在那里请运行包自己的构建。
- `penguin plugin remove <name>` 从 Project 中移除插件；没有其他 Project 使用时，一并从服务端删除。Agent 上的副本不受影响；要从 Agent 卸载插件，用 [`penguin agent plugin rm`](#penguin-agent-plugin)。
- `penguin plugin list`（或 `ls`）列出 Project 启用的服务端模块及其在本服务端上的状态，以及服务端安装的 Skill / 钩子 / MCP Server 插件。

```bash
penguin plugin install @acme/penguin-notes@1.2.0
penguin plugin install https://github.com/acme/penguin-notes --project-id my-project
penguin plugin build ./penguin-notes
penguin plugin install ./penguin-notes --overwrite
penguin plugin install ./acme-penguin-notes-1.2.0.tgz
penguin plugin link ~/src/penguin-notes
penguin plugin list --json
penguin plugin remove @acme/penguin-notes
```

要从 zip 安装插件，请使用**插件**页的**导入插件**，见[导入与导出插件](/skills#导入与导出插件)。

## penguin cost

展示来自服务器用量聚合的 Token 用量与成本。默认打印一张摘要卡片，包含今天、最近 7 天和总计，忽略任何范围选项。`--by` 则打印分组表格。

```bash
penguin cost [options]
```

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--days <n>` | 设置起止日期，覆盖最近 n 天。 | — |
| `--from <date>` / `--to <date>` | 显式范围，`yyyy-mm-dd` 格式，必须成对给出。 | — |
| `--by <dimension>` | 按 `date`、`agent`、`model` 或 `session` 分组。 | 摘要卡片 |
| `--project-id <id>` / `--agent-id <id>` | 范围。`--agent-id` 用于过滤，且没有默认 Agent：不主动缩小范围时，成本覆盖整个 Project。 | Project：见[全局约定](#全局约定) |
| `--json` / `--server <url>` | 见[全局约定](#全局约定)。 | — |

成本后面的 `+` 表示部分求和：这个分组里有模型没有配置价格。`-` 表示完全没有可计价的用量。

```bash
penguin cost
penguin cost --days 7 --by model
penguin cost --from 2026-08-01 --to 2026-08-25 --by agent
```

## penguin schedule

列出并管理 Project 的定时任务。

```bash
penguin schedule ls [--project-id <id>] [--agent-id <id>] [--json] [--server <url>]
penguin schedule add <name> --prompt <text> --start-at <ISO|now> [options]
penguin schedule update <name> [options]
penguin schedule rm <name> [--project-id <id>] [--agent-id <id>] [--json] [--server <url>]
```

`penguin schedule ls` 列出所有 Agent 的定时任务，用 `--agent-id` 可只看一个。各列为：Agent、名称、是否启用、开始时间、周期（一次性任务显示 `once`）、目标（绑定的 Session 短 id，或 `new session`）、上次触发时间，以及每个非 active 状态的标记（`expired`、`done`、`missed` 或 `invalid`）。无法解析的定时任务文件也会列出，并标记 `invalid`。已完成、已错过和已过期的任务会由服务端归档，随即从列表中消失，见[结束的任务会归档](/schedules#结束的任务会归档)。

`add`、`update` 和 `rm` 走 API，由 API 写入定时任务的 TOML 文件。文件始终是唯一事实来源，CLI 是经过校验的写入方——模型配置和 vault 都遵循这一模式：更新经由系统接口，校验发生在接口层，手工编辑依然可行。API 错误原样打印，Agent 立即得到校验结果，不必像手工编辑那样等下一轮对账。

`add` 和 `update` 的选项：

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--prompt <text>` | 每次触发发送的文本。`add` 必填。 | — |
| `--start-at <ISO\|now>` | 首次触发时间，ISO 8601 格式，或用字面量 `now` 表示当前时刻。一次性任务的时间必须晚于当前时刻，因此 `now` 只适用于带 `--period` 的任务。`add` 必填。 | — |
| `--period <duration>` | 固定间隔，至少 `5m`（例如 `30m`、`12h`、`1d`、`7d`）。 | 一次性 |
| `--end-at <ISO>` | 这个时刻之后不再触发，不能早于当前时刻。 | — |
| `--session-id <id>` | 把每次触发绑定到一个 Session。只能在它和新建 Session 选项之间二选一。 | — |
| `--workspace <path>` / `--model-id <id> --provider <group>` | 新建 Session 模式：每次触发都在这个 Workspace 和模型上创建一个 Session。模型对要么都给，要么都不给。 | 临时 Workspace；Project 的默认模型 |
| `--disabled`（`add`） | 创建时即处于禁用状态。 | 启用 |
| `--enable` / `--disable`（`update`） | 开启或关闭任务。 | — |
| `--project-id <id>` / `--agent-id <id>` / `--json` / `--server <url>` | 见[全局约定](#全局约定)。 | — |

- `add` 创建的任务默认启用，因为添加任务就是想让它跑起来；不想启用就用 `--disabled`。这是与原始文件的刻意差异：原始文件的 `enabled = false` 默认值保留不变，供手工编辑使用。
- `update` 读取已存储的任务，修改后写回，未指定的字段保持原值。在绑定 Session 和新建 Session 两种目标之间切换时，会清空另一种目标的字段。
- `rm` 不询问直接删除。服务器仍要求调用者是 Project 所有者。

```bash
penguin schedule add daily-report --prompt "summarize the day" --start-at 2026-09-01T09:00:00Z --period 1d
penguin schedule add deploy-watch --prompt "check the deploy" --start-at now --period 30m --session-id 402a2e24
penguin schedule update daily-report --period 12h --disable
penguin schedule rm daily-report
```

## penguin org

公司模式的命令族，是组织 API 之上的瘦客户端。组织在 Project 目录下的文件（员工树、工位台账、日历、工单和频道）始终是唯一事实来源。每个子命令要么读取这些文件的投影，要么通过编辑这些文件的路由写入；契约与 `schedule` 一致——CLI 是经过校验的写入方，API 错误原样打印，Agent 立即得到校验结果，不必像手工编辑那样等下一轮对账。按约定，生成的 id 带前缀：组织用 `co_`，频道用 `ch_`。服务器建议这些前缀但从不强制，这里传入的 id 会严格按输入原样创建。

```bash
penguin org ls [--project-id <id>] [--json]
penguin org create --org-id <id> --mission <s> [--name <s>] [--language <zh|en>] [--workspace <path>] [--ceo-budget <usd>] [--model-id <id> --provider <p>] [--project-id <id>]   # by convention `co_<slug>`
penguin org show [--org-id <id>] [--json]                       # overview: working language, employees and states, board counts, spend against budget, pending items
penguin org chart [--org-id <id>] [--json]                      # the employee tree
penguin org hire (--agent-id <id> | --new-agent <id> [--name <s>] [--description <s>] [--skills <a,b>]) --title <s> --reports-to <agent_id> [--workspace <path>] [--budget <usd>] [--duties <s>]
penguin org employee set <agent_id> [--title <s>] [--reports-to <agent_id>] [--workspace <path>] [--budget <usd>] [--duties <s>] [--model-id <id> --provider <p>]
penguin org employee avatar [<agent_id>] (--file <image> | --clear)   # PNG/JPEG/WebP，≤ 约 96 KiB；id 缺省为 PENGUIN_AGENT_ID，员工可给自己设
penguin org leave <agent_id>                                    # out of the organization (not the CEO); the Agent itself stays
penguin org desk show [<agent_id>] [--json]                     # the desk session id and Workspace (opens the desk if there is none)
penguin org desk renew [<agent_id>]                             # a fresh desk session (resets the context)
penguin org calendar ls [--agent-id <id>] [--json]
penguin org calendar add <name> [--agent-id <id>] --prompt <s> --start-at <ISO|now> [--period <dur>] [--end-at <ISO>] [--title <s>] [--disabled]
penguin org calendar update <name> [--agent-id <id>] [same fields] [--enable|--disable]
penguin org calendar rm <name> [--agent-id <id>]
penguin org ticket ls [--status <col>] [--owner <principal>] [--blocked] [--json]
penguin org ticket show <ticket_id> [--json]
penguin org ticket create --title <s> (--goal <s> [--criteria <s>] | --body-file <path>) [--owner <principal>] [--slug <words>] [--parent <ticket_id>] [--notify <p,p>] [--priority P0|P1|P2] [--due <date>]
penguin org ticket move <ticket_id> --to <col> [--reason <s>]   # moving into rejected needs a reason
penguin org ticket assign <ticket_id> --owner <principal>
penguin org ticket block <ticket_id> --reason <s> [--by <principal|ticket_id>]   # the ticket stays in its column
penguin org ticket unblock <ticket_id>
penguin org ticket progress <ticket_id> -m <text>               # a progress entry, attributed to the calling session
penguin org ticket start <ticket_id> [-m <note>] [--workspace <path>] [--agent-id <id>] [--json]   # a ticket session working on the ticket in the background; prints its id
penguin org ticket attach <ticket_id> [--session <session_id>]   # an existing session as a contributor (default: the calling session)
penguin org channel ls [--json]                                 # every channel for a person, its own for an employee
penguin org channel create <channel_id> [--name <s>] [--purpose <s>]   # a new channel holds only its creator; `ch_<slug>` by convention
penguin org channel show <channel_id> [--json]                  # purpose, member count and the member list
penguin org channel invite <channel_id> <principal>...          # any member invites; one POST per principal
penguin org channel join <channel_id>                           # people only; an employee waits to be invited
penguin org channel leave <channel_id>                          # self-removal
penguin org channel remove <channel_id> <principal>             # people only
penguin org channel archive <channel_id> | unarchive <channel_id>      # people only; read-only while archived
penguin org channel tail [--channel <id>] [--date <d>] [-n <count>] [--json]
penguin org channel send -m <text> [--channel <id>] [--ref-ticket <id>] [--ref-session <id>]
penguin org handbook list [--json]
penguin org handbook show [path] [--json]
penguin org handbook write <path> (-m <text> | --file <file>)
penguin org handbook rm <path>
penguin org finance [--period <YYYY-MM>] [--json]
```

### 通用选项

每个子命令都接受 `--org-id <id>`、`--project-id`、`--json` 和 `--server`。

`--org-id` 默认取 `PENGUIN_ORG_ID`——公司模式加入[服务器连接](#服务器连接)所述环境的唯一一个变量。服务器把它注入工位会话和工单会话的每个工具子进程，员工自己调用 `penguin org` 时无需指名，请求就能到达自己所在的组织；人在 shell 里则显式传入这个选项。没有默认组织：选项和变量都不提供时，命令在联系任何服务器之前就会失败。`create` 是例外，因为它的 `--org-id` 就是要创建的 id，从不取自环境。

`--json` 把响应打印为一行 JSON。不加时，写命令打印一行确认信息。

### 会话内的调用方身份

在会话内部，同一套环境变量标识调用方：

- `calendar` 系列命令的 `--agent-id` 和 `desk` 的 `<agent_id>` 参数默认取 `PENGUIN_AGENT_ID`，员工借此安排自己的日程、换新自己的工位会话。不带选项的 `calendar ls` 列出所有员工的事件。
- `ticket start` 启动工单会话：给了 `--agent-id` 就以它运行；否则在设置了 `PENGUIN_AGENT_ID` 时以它运行；再否则以工单负责人的身份运行，由服务器确定。命令还会发送 `PENGUIN_SESSION_ID`，服务器借此执行自己的规则：只有工单负责人或人才能启动工单会话。员工请求别人的工单，或请求没有员工负责人的工单时，会得到 `403 not_ticket_owner`，原样打印。错误信息会提示改为指派工单（`penguin org ticket assign <id> --owner agent:<employee>`），让那位员工的工位在下一轮巡检时接手。负责人也可以用 `--agent-id` 把同事拉到自己负责的工单上。
- 工单写操作（`create`、`assign`、`move`、`block`、`unblock`、`progress`）和频道写操作（`create`、`invite`、`join`、`archive`、`unarchive`、`send`）在请求体里带上 `PENGUIN_SESSION_ID`，文件里记录的因此是会话对应的员工，而不是 token 的用户。`ticket attach` 在省略 `--session` 时挂接的就是这个会话；`--session` 与其他地方一样，接受完整 id 或唯一片段。
- 频道读操作（`ls`、`show`、`tail`）以及 `leave` 和 `remove` 背后的成员 DELETE 没有请求体，改为通过 `?sessionId=` 发送同一个会话。不传的话，服务器会把员工当作登录的那个人来应答，`channel ls` 列出的会是所有频道而不是员工自己的频道。

### ls、show 和 chart

- `ls` 列出 Project 的组织，包括各自的员工数、工单数和支出。
- `show` 打印一个组织的概览：名称、使命、状态和工作语言，员工按状态分布，看板各列的工单数，本期支出与 CEO 预算的对比。还会列出等你处理的事项：提及你的消息、待你审核的工单、因你而阻塞的工单。
- `chart` 打印汇报树，按层级缩进，包含每个员工的职位、实时状态、自身支出、累计支出和预算。

校验失败的组织或员工会带着 `invalid: <reason>` 出现在列表里，而不是直接略过。

### create

`--ceo-budget` 是 CEO 的月度预算，单位为美元，默认 100。预算沿累计线比较，即员工本人加上下面的所有人，所以 CEO 的预算覆盖整个公司。新组织因此有上限而非无限制，初始化运行的触发块会写明这个数字，CEO 据此规划招聘提案的规模。`0` 是真实的零预算。要再次解除上限，向 `PATCH .../employees/<org_id>_ceo` 发送 `budget: null`，Web App 的员工编辑器正是这么做的。

`--language zh|en` 设置组织的工作语言。不给时由使命决定：使命文本里只要出现一个汉字，语言就是 `zh`。组织写出的一切都遵循这个语言：手册、员工简报、CEO 的初始化运行和工位会话标题。

### hire

`hire` 必须在 `--agent-id` 和 `--new-agent` 中恰好选一个：前者雇用已有的 Agent，后者新建一个。对新建的 Agent，用 `--name`、`--description` 和 `--skills` 描述它；`--skills` 列出额外的插件库插件，叠加在 `agent-company,agent-development` 之上，后者是每个员工都需要的。

`--workspace` 是组织共享 Workspace 的子目录（`.` 表示整个共享 Workspace），或一个绝对路径。它从不相对 CLI 的工作目录解析。默认值是按员工命名的子目录，因为共享根目录存放共享的输入，不是任何人的工位。

- 相对子目录会先做规范化，`./hr`、`hr/` 和 `hr` 是同一个分区。服务器在记录雇用信息时创建它，所以 `--workspace hr` 就够了，不需要事先存在任何东西。
- 绝对路径指向用户自己的某个目录，且必须已经存在。
- 用 `..` 跳出共享 Workspace 的路径一律拒绝，返回 400 `invalid_workspace`。

工位会话或工单会话开启时同样会创建自己的目录。`--budget` 是月度预算，单位为美元，覆盖这名员工以及下面的所有人。

### employee set

`employee set` 只修改你给出的字段。`--workspace` 的用法与 `hire` 相同，但没有默认值：只有传了这个选项才改变分区。`--budget` 是月度预算，单位为美元，覆盖这名员工以及下面的所有人。模型对要么都给，要么都不给，与其他地方一致；它指定的是员工下一个工位开在哪个模型上，不改动已经开着的工位（见[工位会话](/company-mode#工位会话)）。

### calendar

`calendar` 使用与 `penguin schedule` 相同的写入方：`add` 创建启用的事件，除非传了 `--disabled`；`--start-at now` 表示当前时刻；`update` 读取已存储的事件，修改后写回；`rm` 不询问直接删除。事件触发到员工的工位会话里，且只在组织和员工都处于活跃状态时触发；否则状态列显示 `paused`。

`add` 和 `update` 的响应包含事件本身，外加这次写入触发的排班提醒：另一位员工的周期性事件恰好定在同一个开始分钟；同一位员工有了第二个同周期的周期性事件；或周期性事件从 `now` 开始。CLI 把每条提醒单独打一行，形如 `Rota notice: …`。提醒从不阻塞写入，这些行保留服务器的英文原文。

### ticket

- `ls` 拉取整个看板后在本地过滤。`--status` 接受一列：`proposed`、`in_progress`、`review`、`done` 或 `rejected`。`--json` 下，`ls` 以 `{ tickets, invalidFiles }` 打印过滤后的列表。
- `show` 先打印派生数据（所在列、运行状态、成本和汇总成本、贡献会话、子工单），然后是工单自身字段、正文各节，以及 `History:` 下的操作历史。
- `create` 接受 `--goal`（配合 `--criteria`），或从 `--body-file` 读取完整的 Markdown 正文。两种方式都会生成 frontmatter。
- `start` 打印裸 session id，与 `run --background` 一样，供 `penguin session log` 和 `penguin session input` 接手。
- `--owner <principal>` 指定唯一的负责主体：员工（Agent id 或 `agent:<id>`）或 Project 成员（`user:<id>`）。默认取调用方。未指定 `--notify` 时，负责人会成为完整的 `notify` 列表，但前提是负责人是员工：人不会就自己名下的工单收到通知，想收到通知需要用 `--notify` 把自己加进去。
- 谁提交的工单不由选项指定：它就是工单历史里的 `created` 条目，取自命令运行时所处的环境。
- 新工单的 ID 形如 `ticket-<yyyy-mm-dd>-<slug>`，slug 是小写英文单词，用连字符连接。`--slug <words>` 用来设置它。标题里英文太少、服务器又无法用 Project 的模型为它起名时，就需要这个选项（400 `slug_required`）。
- 表明已做了工作的写操作，还会把调用方所在的会话记为工单的贡献会话之一，它的成本因此计入工单。这类写操作包括 `progress`、编辑正文和 `move --to review`。移入其他任何列，以及 `block` 和 `unblock`，都不记录。
- `progress -m` 接受一句平实的描述，说明做了什么、在哪里；服务器记录谁写的、什么时候写的。
- `--goal`、`--criteria` 和 `progress -m` 要求所有输入、交付物和文件都用完整路径指名。

### channel

`--channel` 默认为 `default_channel`，即全员频道，每个员工和 Project 成员都在其中。`ls` 把它列在第一位，显示本地化标签而非存储的名称。

新频道里只有创建者。成员邀请后员工才能进入；人则可以 `join` 任何频道，并能阅读所有频道。`join` 和 `leave` 始终作用于调用方自身的主体（在工位会话或工单会话里是会话对应的员工，会话之外是当前登录的人），所以 `join` 绝不可能添加别人。`join`、`remove`、`archive` 和 `unarchive` 是给人用的操作：在会话里调用时，服务器会以 `403 not_a_member` 应答，与其他 API 错误一样原样打印。

`tail` 以 `time  sender  text` 的格式打印当天的最后 20 条消息；`-n` 改变条数，`--date` 选择别的日期。`--json` 下打印当天的响应，包含这些消息。`send` 发送一条消息，`@agent:<id>` 和 `@all` 提及会触发对应员工的工位。`system` 行在英文文本之外还携带结构化的 `notice`，`tail` 因此能用 CLI 自身的语言渲染它；当前构建不认识的通知类型则保留英文文本。

### handbook

- `list` 列出手册的文件，包括路径、大小和最近更新，索引排在最前。
- `show` 打印一个文档；不给路径时打印索引（`README.md`）。
- `write` 存储文档，`-m <text>` 与 `--file <file>` 必须恰好提供其中一个。
- `rm` 删除文档。索引不能删。

含 `..` 段的路径一律拒绝。

### finance

`finance` 打印本期支出：按员工（自身支出与沿汇报线的累计支出，与预算对比，带 `warned` 和 `paused` 标记）和按工单分别列出，最后是总额。如果有用量发生在未配置价格的模型上，stderr 会提示这些数字只是下限。

## penguin browser

驱动 Agent 浏览器，是服务器 `/api/builtin-browser` 路由之上的瘦客户端。浏览器由用户选定：桌面应用的[内置浏览器](/builtin-browser)，或经由 PenguinHarness Browser 扩展驱动的[用户自己的 Chrome](/builtin-browser#使用你自己的-chrome)。两者的命令完全相同，没有哪条命令能选择后端。命令沿用 GenericAgent 的 `web_scan` / `web_execute_js` 设计：`scan` 读取页面，`exec` 在页面中运行 JavaScript 并报告发生了什么变化。输出是写给 Agent 读的：简短的带标签的行，没有任何装饰。预装的 `browser-automation` 插件会教 Agent 如何使用它。

```bash
penguin browser status                                   # which backend, available? and the open tabs
penguin browser tabs                                     # id (* = active), title, URL
penguin browser open <url> [--new-tab]                   # in the active tab (a new one when none is open), or a new tab
penguin browser switch <tab-id>
penguin browser close [<tab-id>]                         # default: the active tab
penguin browser scan [--text] [--full | --within <@ref|selector>] [--max-chars <n>]   # the viewport as simplified HTML, or text
penguin browser exec [<script> | -] [--file <f>] [--save <f>] [--no-monitor] [--timeout <s>] [--accept-dialogs]
penguin browser click <@ref|selector> [--index <n>] | --at <x>,<y> [--accept-dialogs]
penguin browser type [<@ref>] <text> [--selector <css|@ref>] [--submit] [--accept-dialogs]
penguin browser wait <@ref|selector> [--index <n>] | --text <text> | --gone <@ref|selector> [--timeout <s>]
penguin browser screenshot [-o <file.png>] [--full-page]
penguin browser cdp <Domain.method> [--params '<json>']
penguin browser resize [<w>x<h>] [--scale <n>] | --fit   # 标签页的页面尺寸
penguin browser import --list | --from <source-id|browser> [--cookies] [--history] [--domain <d>]...
penguin browser history [<query>] [-n <count>]
```

### 标签页、输出与调用方会话

- `--tab <id>` 指定 `open`、`scan`、`exec`、`click`、`type`、`screenshot`、`cdp` 和 `resize` 作用的标签页：取 `tabs` 列出的标签页 id，或 `active`（默认值）。
- `--json` 把响应打印为一行 JSON；`--server` 与其他命令相同。
- 在会话内部，每条命令都会发送 `PENGUIN_SESSION_ID`：放在请求体里，`GET` 和 `DELETE` 则放在查询参数里。服务器据此按正在驱动该会话的那个人行事，所以 Agent 驱动的是它自己的用户的 Chrome；应用也据此在正在驱动浏览器的那个对话里打开浏览器面板。
- 这些命令从不自动启动服务器：这样启动的服务器既没有承载内置浏览器的桌面应用，也没有与之配对的 Chrome。没有服务器在运行时，命令以 `browser_unavailable` 失败。
- 输出的标签与提示跟随 CLI 的语言。本节示例是英文输出；`PENGUIN_LANG=zh` 时改用中文，例如 `状态：success   标签页：12`。

`status` 打印 `status: available` 及后端，然后是标签页列表。后端为 `builtin`，或者 `chrome` 加上用户的 Chrome 与扩展版本：

在 Agent 的一轮中，它用过浏览器之后，`status` 还会打印谁在操作它的页面：`control: agent (you)`，或用户接管后的 `control: user: …`，并说明该怎么做。

```text
status: available · backend: chrome (Chrome 130 on macOS, extension 0.2.13)
tabs: *1203 Your Orders
```

浏览器无法驱动时，`status` 打印 `status: unavailable (<reason>)` 及后端，再用一行 `note:` 说明该告诉用户什么，并以退出码 1 结束：

```text
status: unavailable (extension_not_paired) · backend: chrome
note: No Chrome is paired for this user. Ask the user to install the PenguinHarness Browser extension and pair it: Browser panel → Connect your Chrome.
```

| 原因 | 后端 | 含义 |
| --- | --- | --- |
| `not_desktop` | builtin | 服务器不属于桌面应用 |
| `shell_unsupported` | builtin | 桌面应用版本过旧，无法承载浏览器 |
| `no_window` | builtin | 应用没有打开的窗口 |
| `extension_not_paired` | chrome | 用户还没有配对 Chrome |
| `extension_disconnected` | chrome | 用户的 Chrome 已配对，但当前未连接 |
| `extension_disabled` | chrome | 管理员关闭了 Chrome 扩展连接 |

桌面应用测量过内置浏览器的标签页之后（每 10 秒一次），`status` 会多一行 `memory:`：各标签页合计使用的内存和标签页数量，以及这台电脑的可用内存和总内存（macOS 上没有这一项）。浏览器负载过高时（标签页合计超过 1.5 GB、电脑可用内存不足 10%，或超过 12 个标签页），后面还有一行 `warning:`，说明哪一项过高，并提示关闭不再需要的标签页：

```text
status: available · backend: builtin
tabs: *12 Your Orders | 15 Google
memory: 2.1 GB across 2 tabs · this computer: 3.2 GB free of 16.0 GB
warning: The browser holds a lot of memory. Close the tabs you no longer need (penguin browser close <tab-id>).
```

### scan

```text
tab 12 · Your Orders · https://www.amazon.com/your-orders/orders
tabs: *12 Your Orders | 15 Google
---
<simplified HTML, or text with --text>
… 37 more interactive elements below the viewport, 4 above: scroll to them, or scan --full
```

第一行指明标签页，第二行列出所有标签页并用星号标出当前标签页，分隔线之后是页面内容。简化时会去掉隐藏、浮动和被遮挡的元素，只保留少数属性，并缩短过长的 `src` 和 `href`。收起的菜单或对话框保留为一个标有 `hidden` 的元素，其文字列出它的前几项。

- **元素引用**：每个可交互元素（链接、按钮、输入框、控件）和每个地标元素（导航、表单、对话框、菜单、框架）都标有一个短引用，如 `<button>[@12]Search</button>` 或 `[@13]<input …>`；加 `--text` 时输入框的引用写在其标记之前，如 `[@13] [INPUT #q …]`。`click`、`type`、`wait` 与 `scan --within` 凡接受选择器处都接受引用。只要元素还在页面上，无论页面怎样重新渲染，引用在多次 `scan` 之间始终指向它，也不会再分给别的元素；元素消失或页面跳转之后，再用这个引用会报 `ref_stale`，重新 `scan` 即可。
- **范围**：`scan` 缺省只读取视口，完全在视口上方或下方的内容不输出，最后一行注明那里还有多少个可交互元素。`--full` 读取整页，此时长列表只保留三项，再加一行 `[FAKE ELEMENT] N more items hidden, selector: "…"`，用其中的选择器可以在 `exec` 里取到其余条目（视口内的列表只在超出预算时才折叠）。`--within <@引用|选择器>` 只读取一个元素及其全部内容。
- **预算**：正文长度以 `--max-chars` 为上限，视口缺省 12,000 个字符，`--full` 或 `--within` 时缺省 35,000 个字符；`--text` 取其三分之一，与 GenericAgent 的 `web_scan` 一致。

### exec

脚本按 GenericAgent 的 `web_execute_js` 的方式在页面中运行：返回值是显式 `return` 的值，没有 `return` 时是最后一个表达式的值，顶层可以使用 `await`；返回值必须能转成 JSON。把显式的 `return` 单独写在最后一行，在任何脚本里含义都一样。脚本只能来自一处：参数、`--file` 或 stdin。参数为 `-` 时，或者没有参数且 stdin 不是终端（例如 heredoc：`penguin browser exec <<'EOF'`，无需任何转义）时读取 stdin。隐式读取的 stdin 一秒内没有任何输入，视为没有给出脚本。

```text
status: success   tab: 12
return: {"added":true}
diff: 14 elements changed
  <the most significant change, indented>
transients: "Added to cart"
new tabs: 16 https://www.amazon.com/cart
note: No visible change on the page.
```

- 每一行只在有内容时出现，只有 `return:` 例外：`exec` 总会打印它，`return: undefined` 通常意味着漏写了 `return`。调用期间页面发生跳转时，状态行末尾会加上 `page: reloaded`。
- 字符串返回值原样打印，跨多行时打印为缩进的块；其他值打印为紧凑 JSON。返回值超过 8,000 个字符时截断，并附上 `[truncated — use --save]`。
- `--save <file>` 把完整返回值写入文件（字符串原样写入，其他值写成缩进的 JSON），终端只打印前 170 个字符和 `[saved to <absolute path>]`。
- `transients:` 列出调用期间出现、之后可能又消失的文字，例如一条弹出提示。`new tabs:` 列出页面新打开的标签页。
- `--no-monitor` 跳过变化追踪，因此没有 `diff:` 和 `transients:`；对只读取的脚本来说更快。
- 变化在页面静下来之后测量：页面已加载完毕、连续 250 ms 没有 DOM 变化且没有正在进行的跳转，最多等 3 秒。立即响应的页面立即测量；此后仍在加载的内容用 `wait` 等待。
- 调用期间页面弹出的对话框会被自动应答，页面不会因此卡住：提示框（alert）一律接受；确认框、输入框和离开页面对话框默认拒绝，加 `--accept-dialogs` 才接受（输入框填入它的默认文本）。每个对话框在状态行之后打印一行，例如 `dialog: confirm "Delete this item?" → dismissed (rerun with --accept-dialogs to accept)`。`click` 和 `type` 同样如此。这些调用之外，浏览器照常把对话框显示给用户。
- `--timeout` 限定脚本的运行时间：`30s`、`2m` 或纯数字秒数，默认 15 秒。
- 脚本抛出异常时打印 `status: failed` 和一行 `error:`，命令以退出码 1 结束。

### click 和 type

- 选择器可以深入开放的 shadow root 和同源 iframe；`--index` 选择第几个匹配，从 0 开始计数。
- `click <selector>` 在按下之前先确认匹配元素可以点击：用鼠标滚轮分步把它滚动到视野内（元素在三屏之外或滚轮够不到时改用 `scrollIntoView`），等它可见、可用且不再移动，并检查该点下的元素就是它或在它之内。随后指针沿一条弧线移过去，稍作停顿，再按下、松开，全部是可信的鼠标事件。按下前的停顿里会再检查一次；元素若已移动，会跟过去一次。无法按下时不发送任何输入，命令以说明原因的错误码失败（见[错误](#错误)）；一次点击绝不会重复发送。`click --at <x>,<y>` 直接按下视口中某一坐标（CSS 像素）处的元素，不做上述检查。两者都会在状态行之后打印 `clicked: <tag> "<text>" at <x>,<y>`，指明实际按到的元素，其余各行与 `exec` 相同。
- `type <text>` 向当前聚焦的元素输入文字，或先聚焦 `--selector` 指定的元素并选中其内容再输入。不超过 64 个字符、且都能在美式键盘上打出的文字逐键输入，可信的按键事件间隔 35–110 ms；更长的文字以及其他文字系统、含 emoji 的文字一次插入，随后触发 `input` 和 `change` 事件。输入后会读回该字段：字段内容与所输入文字不同（页面重新格式化或截断了它）时，追加一行 `field: holds "…", not exactly what was typed`（密码字段不显示其值）；字段内容与输入前相同时，结果为 `status: failed`，`--submit` 也不会按下。`--submit` 在输入后按下回车。

### wait

- `wait <selector>` 等到匹配元素（`--index`）可见，`wait --text <text>` 等到页面上出现这段文字，`wait --gone <selector>` 等到不再有可见的匹配元素。页面在每次 DOM 变化时检查，其间发生的跳转会等它完成。`--timeout` 接受 `30s`、`2m` 或纯数字秒数，默认 10 秒，最长 2 分钟。
- 成功时打印 `waited: <tag> "<text>" after <n>s`。超时则打印 `status: failed` 和一行 `error:`，例如 `.results did not appear within 10s.`，命令以退出码 1 结束。

### screenshot 和 cdp

- `screenshot` 把 PNG 写入 `-o` 指定的文件（默认是工作目录下的 `screenshot-<time>.png`），并打印 `screenshot: <path> (<width>x<height>, <size> KB)`。`--full-page` 截取整个页面而不只是视口。加 `--json` 时打印响应本身，即 `{mime, data}`，图片以 base64 编码；此时只有给了 `-o` 才写文件。
- `cdp` 向标签页发送一条 Chrome DevTools Protocol 命令，并把结果打印为紧凑 JSON，超过 8,000 个字符时截断（加 `--json` 打印完整结果）。页面 JavaScript 够不到的地方都靠它：文件输入框的文件（`DOM.setFileInputFiles`）、跨域 iframe（`Page.createIsolatedWorld`）、封闭的 shadow root。它只作用于当前标签页：`Target` 域的命令一律拒绝（`cdp_refused`），`Input.setIgnoreInputEvents` 也一样，因为服务器会在 Agent 输入前后自行设置它；`Page.navigate` 只能前往网页或 `about:blank`（`invalid_url`）。在用户自己的 Chrome 里拒绝的更多，因为那里的 Cookie 和存储都是用户本人的：`Browser`、`Storage`、`Fetch`、`Security`、`Extensions` 和 `Tethering` 域，读写 Cookie、清除缓存、拦截请求或以用户凭据获取资源（`Network.loadNetworkResource`）的 `Network` 方法、`DOM.setFileInputFiles`、拖放文件的操作（带 `data.files` 的 `Input.dispatchDragEvent`），以及 `Page.setDownloadBehavior`。

### resize

- 标签页在设定尺寸之前适应浏览器面板，页面宽度随用户的布局变化。`resize <w>x<h>` 给它固定的页面尺寸，宽高各为 200 到 4096 CSS 像素：页面真的按这个尺寸排版，面板里按比例缩小显示。在用户自己的 Chrome 里，该标签页移到一个按此尺寸调整的专属 Chrome 窗口；Chrome 给不出这个尺寸时，改为在 Agent 操作期间模拟。`--scale <n>` 设置设备像素比（1 到 4），截图宽度即为 `<w> × <n>` 像素。
- 命令在页面报告该尺寸后才返回，并打印 `size: 1200x660 · 2x pixels · fixed`，紧接着的截图即为该尺寸。`resize --fit` 恢复为适应面板，`resize` 不带参数时打印页面报告的尺寸。尺寸跟随标签页，跳转后保留，服务端重启后不保留。

### import

`import` 和 `history` 属于内置浏览器；对用户自己的 Chrome 调用时，返回 `not_supported`。

- `--list` 列出本机的浏览器个人资料：来源 id、浏览器、个人资料名称，以及其中是否有 Cookie 和历史记录。
- `--from` 接受列表中的来源 id，或浏览器名（`chrome`、`edge`、`brave`、`arc`、`vivaldi`、`opera`、`chromium` 或 `firefox`），后者表示该浏览器的 `Default` 个人资料，或它唯一的个人资料。用户的 Chrome 连着时列表中另有 `chrome-extension`，经它导入 Cookie，须用户在 Chrome 中允许。
- `--cookies` 和 `--history` 选择导入什么；两者都不给时全部导入。
- `--domain` 只保留某个网站及其子域名的 Cookie。可以重复给出，也可以用逗号分隔多个网站。

结果先给出来源，再打印 `cookies: <n> imported, <n> skipped, <n> failed (<n> found)`、逐个原因给出跳过数量的一行 `skipped:`、`history: <n> imported (<n> found)`，其余需要知道的情况各占一行 `warning:`。各平台的细节（如 macOS 的钥匙串提示、Windows 上 Chrome 的应用绑定 Cookie）见[从你的浏览器导入](/builtin-browser#从你的浏览器导入)。

### history

`history` 在内置浏览器的历史记录（含导入的页面）中按标题和 URL 搜索，不区分大小写。访问次数多的页面排在前面，次数相同时较近访问的在前，默认显示 20 条，可用 `-n` 调整，每行一个页面：`4 visits · 2026-09-23 14:03 · Your Orders · https://…`。

### 错误

出错时在 stderr 打印一行 `error: <code>: <message>`，命令以退出码 1 结束。服务器的错误码有：

- `browser_unavailable`：浏览器无法驱动。带原因时，错误信息与 `status` 的 `note:` 相同；不带原因时是服务器自己的说明，例如用户在 Chrome 里暂停了扩展。
- `no_tab`（没有打开的标签页）、`no_such_tab`、`tab_crashed`（该标签页的页面已崩溃：关闭它，在新标签页中重新打开页面）、`too_many_tabs`（浏览器已有 20 个标签页）。
- `tab_released`：用户在自己的 Chrome 里收回了这个标签页。不要重试，改为新开一个标签页。
- `target_covered`：要点击的元素上方压着另一个元素，错误信息会指出它（如 `div.cookie-banner "We use cookies"`）；没有按下任何东西。`target_missing`（没有元素匹配选择器）、`target_hidden`、`target_disabled`、`target_unstable`（元素一直在移动）、`target_not_editable`（向不接受文字的元素 `type`）和 `invalid_selector` 说明 `click`、`type` 或 `wait` 为何什么也没做。
- `user_in_control`：用户在 Agent 这一轮中接管了浏览器。不要重试：说明需要用户在那里做什么，然后等到用户交还操作权。
- `keyboard_focus_failed`：内置浏览器无法让该标签页在应用窗口里取得键盘焦点，因此一个字也没有输入。`type` 以失败结果报告并附上这条信息，原始 `cdp` 键盘命令则直接返回该错误码。可重试一次。
- `cdp_refused`：原始命令超出了该后端允许的范围（见 [screenshot 和 cdp](#screenshot-和-cdp)）。
- `not_supported`：对用户自己的 Chrome 调用了导入或历史记录；错误信息会提示改为请用户在 Chrome 的 Penguin 标签页中登录。
- `import_declined`：用户没有在 Chrome 中允许经扩展导入；`extension_outdated`：用户的扩展版本过旧。
- `script_error`、`timeout`、`invalid_url`、`source_not_found` 和 `import_failed`。

CLI 自己还有三种：命令写错时的 `invalid_argument`、文件读写失败时的 `io_error`，以及连不上服务器时的 `request_failed`。

## penguin storage

数据根占用了多少空间，以及清理：shell 里的[设置 › 存储空间](/settings#存储空间)，是服务器 `/api/me/storage` 路由之上的瘦客户端。调用者看到的与页面给他看的相同：成员看到自己可进入的 Project，管理员看到整个数据根。这条命令与页面一起由预装的 `storage` 插件提供。

```bash
penguin storage [--refresh]                                  # 已用空间，按分类、Project、Agent，管理员另有服务端条目
penguin storage clean [--older-than <天数>] [--all] [--yes]  # 审阅现在可以删除的内容；--yes 删除
```

- 服务器在后台测量。命令会等正在进行的测量结束，所以不会打印一块空磁盘。`--refresh` 先重新测量。
- 不加 `--yes` 时 `clean` 只列出不删除。它打印页面显示的审阅结果，用 `x` 标出删除会带走的项：页面缺省勾选的项（已删除对话的草稿区、孤立的临时工作区、服务端缓存），加 `--all` 则是全部，含闲置对话的草稿区与 Agent 的工具环境。`--older-than` 是闲置天数，1–3650，缺省 7。
- 加 `--yes` 时，每一项在删除时都重新判定，与页面相同；最后一行写明删除了几项、释放了多少空间、几项因正在使用或已不在而跳过。删除需要本人登录：Agent 的 shell 持有的本地 API 令牌会被拒绝（`human_required`），所以先用 [`penguin auth login`](#penguin-auth-login) 登录，或在页面上清理。
- `--json` 把应答打印成一行 JSON（`clean` 只列出时是审阅结果加上 `chosen`，即 `--yes` 会删除的 id），`--server` 与其他命令相同。服务器上没有任何 Project 运行该插件的模块时，两者都以 `storage_unavailable` 失败。

## penguin backup

shell 里的[设置 › 备份与迁移](/settings)，是服务器 `/api/admin/backup` 路由之上的瘦客户端：需要管理员，且需要本人登录。这条命令与页面一起由预装的 `backup` 插件提供。

```bash
penguin backup projects|plugins|agent-state|traces|all [--out <文件夹或文件>]  # 下载某一部分的备份，或把四部分放进一个文件
penguin backup restore <部分>|all <文件> [--replace] [--yes]                   # 打印恢复会做什么；--yes 恢复
```

- 备份以服务器给的文件名（`PenguinHarness-<部分>-<日期>-<时间>.tar.gz`）保存在当前文件夹，或 `--out` 指定的文件夹，或保存为 `--out` 指定的文件，只有你自己可读。保存后命令会把它读一遍：打印各项数量，以及因超出 Agent 包上限或无法读取而未包含的 Agent。读不完整的文件会被删除，并报 `backup_incomplete`。
- 任何备份都不含账号与登录、API key 与 Vault 的值、消息机器人、Workspace 文件夹和用量记录。备份文件里有对话内容，请像对待对话本身一样妥善保管。
- `restore` 先读完整个文件，拒绝不是备份、已损坏或不完整、由更新的格式制作、或不含该部分的文件。它打印备份由谁、何时制作，每部分一行，以及被跳过的项（按名称并附原因），然后停下：不加 `--yes` 时只列出不恢复。`restore all` 恢复文件中的所有部分；写部分名则从任何含有该部分的文件中只恢复这一部分。
- 本机已有的内容默认保留，除非加 `--replace`：此时 Project 的模型与设置被替换，本机已填的 API key 保留；Agent 的 State 先保存快照再替换。恢复的对话放在「已归档对话」中，定时任务恢复后处于关闭状态，最后几行写明还需要做什么：要填的 key、Vault 的值、要打开的任务。Ctrl-C 在当前一项完成后停止；已恢复的内容保留，再次恢复会跳过它们。有失败或被停止时退出码为 1。
- 两者都需要本人登录：本地 API 令牌会被拒绝（`human_required`），所以先用 [`penguin auth login`](#penguin-auth-login) 登录。`--server` 与其他命令相同；服务器没有运行备份模块时以 `backup_unavailable` 失败。

## 审批模式（--approve）

| 模式 | 行为 |
| --- | --- |
| `allow-all` | 自动批准每一次工具调用（默认） |
| `deny-all` | 自动拒绝每一次工具调用 |
| `read-only` | 自动批准只读工具，其余逐一询问 |
| `always-ask` | 每一次工具调用都询问 |

在审批提示处，`n` 或 `no` 拒绝这次调用。`y`、`yes` 或任何其他回答，包括直接回车，都会批准。

在终端里，`penguin chat` 不会把你为消息键入的内容当作答复。此时只有 `y`、`yes` 和直接回车表示批准。最初半秒内的回车不算数；可能是你已开始键入或粘贴的消息结尾的回车也不算数。这时对话会用一行说明并重新询问，你键入的文字在问题关闭后回到输入行。`y` 立即生效；如果你已经开始写消息，则要在最初半秒之后才算数。`n`、`no` 与 Ctrl-C 立即拒绝。问题关闭后的 0.7 秒内，回车不会发送你的文字，除非你继续键入。如果这次调用在别处得到决定，或它的运行已经结束，对话会说明这一点，你输入的下一行只会关闭这个问题：答复不起作用，其他文字回到输入行。在终端里驱动对话的脚本应以 `y` 答复，不要只发送回车。从管道输入的答复仍按上文处理。

## penguin config

管理 Project 的模型配置、各分组的连接信息、每个 Agent 的 vault 环境变量以及界面语言。除 `lang` 外，每个子命令都接受 `--project-id <id>`（默认值：默认 Project）和 `--root <dir>`。

### model add

添加或更新一条模型条目。不带 `--model-id` 时改为设置分组的连接信息：组内没有自己设置对应项的模型都使用这里的 API key、base URL 与协议，它在 `[providers.<分组>]` 里只存一份（见[分组连接信息](/configuration#分组连接信息)）。

```bash
penguin config model add --provider deepseek --model-id deepseek-v4-pro --api-key sk-... --set-default
penguin config model add --provider tokendance --api-key td-...
penguin config model add --provider vllm --base-url http://10.0.0.5:8000/v1 --clear-api-key
```

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--model-id <id>` | 上游模型 id。不给即设置分组的连接信息。 | — |
| `--provider <group>` | 条目所属的供应商分组，或要设置连接信息的分组：内置分组 id 或你自己的分组。必填。 | — |
| `--api-key <key>` / `--clear-api-key` | 设置或清除 API key，直接写在 Project 隐藏的 `.project_config.toml` 里：带 `--model-id` 为该模型自己的，否则为分组密钥。 | 分组密钥 |
| `--base-url <url>` / `--clear-base-url` | 设置或清除 base URL：模型自己的，否则为分组的。 | 见下文 |
| `--client-type <type>` / `--clear-client-type` | 设置或清除 MMSP 客户端类型，例如 `openai-chat`：模型自己的，否则为分组的。 | 见下文 |
| `--context-window <n>` | 上下文窗口大小，单位是 Token。 | — |
| `--max-tokens <n>` | 这个模型的最大输出 Token 数，必须是正整数。设置后会覆盖 Agent 的 `model.max_tokens`。通常不需要设置：每次请求都已被限制在模型自身的输出上限与上下文窗口的剩余空间以内。 | Agent 的 `model.max_tokens` |
| `--vision` / `--no-vision` | 标记是否支持图片输入。 | 保持当前值 |
| `--fast-mode` / `--no-fast-mode` | 开启或关闭快速模式（输出更快，价格更高）。 | 关闭；两个都不写则保持当前值 |
| `--price-cache-read <n>` | 缓存读取价格，单位为美元每百万 Token。 | — |
| `--price-cache-write <n>` | 缓存写入价格，单位为美元每百万 Token。 | — |
| `--price-output <n>` | 输出价格，单位为美元每百万 Token。 | — |
| `--set-default` | 同时把这条条目设为 Project 的默认模型。 | — |

- CLI 绝不会从模型 id 推断 `--provider`。网关会按上游模型 id 转售厂商模型，靠猜测分组可能把凭证写到另一家厂商的端点上。内置分组之外的端点一律用 `custom`。
- 新建条目只在显式传入时才存 `--client-type`、`--base-url` 与 `--api-key`。不传的项跟随分组，分组也没有即交给客户端缺省；不读内置模型目录。新建 Project 的文件已在各分组上存好网关的端点与协议、Penguin Go 的中转地址，以及 `vllm` 的 `openai-chat-vllm-adapter` 与本地 base URL `http://127.0.0.1:8000/v1`。分组没有设置协议时，`custom` 或用户自定义分组的条目取 `openai-chat`。更新已有条目时，只有显式传入这些选项才会改动；`--clear-*` 选项清除条目自己的值，此后它跟随分组。
- 用这种方式重新加回删掉的预置模型，只会存下你传入的值；模型库页面的**同步新增模型**会把它连同目录的协议与端点一起补回。
- 只有 `custom`、`vllm`、`openrouter`、`tokendance`、`siliconflow`、`atlascloud`、`runcrate` 和用户自定义分组可以手动添加模型。其余内置分组里，新条目必须是该分组在模型目录里的条目，否则以「无法添加」拒绝，与模型库页面及其 API 的规则一致。分组里已有的条目照常更新。
- `penguin-go` 的协议固定为 `mmsp`，与模型库页面及其 API 一致：传入其他 `--client-type` 会被拒绝，除非它就是该条目或分组已存的值；对分组使用 `--clear-client-type` 同样被拒绝。
- 如果模型的 MMSP 客户端不接受这个参数，开启 `--fast-mode` 仍会写入条目，但会在 stderr 上打印警告。
- 两种形式下，没有指定的项都保持不变；每一对设置 / 清除选项互斥；取值为空会被拒绝，清除请用对应的 `--clear-*` 选项。

不带 `--model-id` 时：

- 只描述单个模型的选项——`--context-window`、`--max-tokens`、`--vision`、`--fast-mode`、各 `--price-*` 选项与 `--set-default`——会被拒绝，什么也不写入。一个连接字段都没指定的调用同样被拒绝。
- 除 `penguin-go` 外，每个分组都可以设置协议：模型自己的 `client_type` 优先于分组的，因此 OpenCode Go 的模型保留各自的协议。
- 分组密钥只借给访问分组端点的模型：没有自己的 base URL，或自己的 base URL 与分组的同 origin（scheme、host、port）。
- 命令会报告组内有多少模型不受改动影响（自己设置了对应项，或分组密钥借不到它们），并在用户自定义分组还没有模型时给出提示。

### model default / model vision / model list / model remove

```bash
penguin config model default --model-id <id> --provider <group>
penguin config model vision --model-id <id> --provider <group>
penguin config model list
penguin config model remove --model-id <id> --provider <group>
penguin config model remove --provider <group>
```

- `model default` 设置 Project 的默认模型，`model vision` 设置视觉代理模型。两者都要求 `--model-id` 和 `--provider`，而且这对组合必须已经在模型列表里。
- `model list` 先列各分组的连接信息：每个 `[providers.<分组>]` 的 `base_url`、`client_type` 与 key（掩码），分组没有存的项显示 `-`。随后列出已配置的模型，并用 `*` 标记默认模型。其中 `client_type`、`api_key`（掩码）与 `base_url` 列显示每个模型实际使用的值，只读文件：取自分组的值标 `(provider)`，读自环境变量的 key 标 `(env)`，不带标记的是模型自己的值。
- `model remove` 删除一条模型条目，连同直接写在条目上的凭证一起删除。命令精确匹配 `--model-id` 和 `--provider` 这对组合，所以另一个分组下相同上游 id 的条目不受影响；这对组合不在配置里时，命令以非零退出码退出。如果删除的条目是默认模型或视觉模型，相应设置会一并清空：指向已不存在的模型，会让下一次会话直接失败。删除用户自定义分组的最后一个模型时，该分组的连接信息也一并删除。
- 不带 `--model-id` 的 `model remove` 移除分组的连接信息，即整张 `[providers.<分组>]` 表（包括分组密钥），组内模型保留：没有自己设置对应项的模型随之改用客户端缺省。分组没有存连接信息时，命令以非零退出码退出。

### vault

每个 Agent 独立的环境变量存储，写入 `agent_state/.vault.toml`。这些值只注入工具子进程的环境，从不进入模型上下文。

```bash
penguin config vault set --key GITHUB_TOKEN --value ghp_xxx
penguin config vault list
penguin config vault remove --key GITHUB_TOKEN
```

| 子命令 | 选项 |
| --- | --- |
| `vault set` | `--key <name>`（必填）、`--value <value>`（必填）、`[--agent-id <id>]` |
| `vault list` | `[--agent-id <id>]` |
| `vault remove` | `--key <name>`（必填）、`[--agent-id <id>]` |

`--agent-id` 默认为 `default_agent`。

### lang

```bash
penguin config lang en
```

设置 CLI 的界面语言（`en` 或 `zh`），方式是把 `PENGUIN_LANG` 写入你的 shell 启动文件。在交互式终端里，命令随后会提议打开一个新 shell 让设置生效；否则会打印让设置生效的方法。Windows 上命令会拒绝执行，因为没有 POSIX shell 启动文件可写。

## penguin exec

在 server 上运行插件的一条命令。插件与其他贡献一样地贡献命令：一个类，其 `contributes["PluginCliCommandsProvider.commands"]` 条目是命令的数据半——一个 `key`（命令路径，`a.b.c` 等价于 `penguin a b c ARGS`）与每种语言一行 summary——其 `@Bind(entry.id)` 字段是代码半。命令住在 server 的模块树里，因此 CLI 从 server 列出它们（`GET /api/cli/commands`）、请 server 运行一条（`POST /api/cli/commands/run`）；除成员命令（见下文）外，运行插件的代码是管理员操作，CLI 以本地 API token 调用，与 `penguin plugin install` 同一权限。

```bash
penguin exec <id> [args...]
penguin exec <包>:<id> [args...]
```

不属于 CLI 自有命令的首个词，在 CLI 报未知命令之前先到插件里查证：server 的插件命令列表与之比对，恰有一个包命中即运行，运行打印的内容与退出码就是调用者的。server 未在运行时保持不动——查询只问已在运行的 server，无人应答时命令行交回 CLI 自己的解析。

两个及以上插件命中同样的词即歧义：报告逐候选列出一行可直接复制执行的 `penguin exec <包>:<id> …`（原 argv 按 shell 转义）并以退出码 2 结束，什么都不运行。

`penguin exec <id>` 按点分 id 直接点名命令——`sandbox.wsl.restart`，至少两段——对列表精确解析：无前缀、后缀或短名匹配。id 之后的每个选项（`--help` 在内）都属于插件命令。两个插件贡献同一个 id 时，用 npm 全名点名：`penguin exec <包>:<id>`，scope 不可省。`penguin exec ls [包]` 列出插件贡献的 id 与 summary。server 未在运行时会被启动，与任何需要 server 的命令一样。

```bash
penguin exec sandbox.wsl.restart --prod
penguin exec @penguinharness/sandbox-wsl:sandbox.wsl.restart   # id 撞名时
```

插件标为 `access: "member"` 的命令，Project 的任何成员都能运行，不限管理员。一次运行带上调用方的 Project 与 Session：在 Agent 的 shell 里取其 `PENGUIN_PROJECT_ID` 与 `PENGUIN_SESSION_ID`；在 Agent 之外，这类命令缺省为 `default_project`。命令还可以声明指名本地文件的选项：每个 `read` 选项所指的文件由 CLI 相对当前目录读取、随运行发送，读不到即在发送任何内容之前停止。命令交回的文件保存到 `write` 选项所指的目录，缺省为当前目录，从不覆盖已有文件（改存为 `name-1.ext`），每个保存的路径都打印到 stderr。命令还可以只在 Project 启用了其插件时运行，也可以要求 Agent 的调用为该 Agent 所在 Session 此刻正在处理其消息的人运行，而不是为本机 API token 所代表的管理员运行；这类命令拒绝以 token 发出、却没有指明 Session 的调用（`session_required`），以及 Session 中没有已登录的人发起的运行正在进行的调用（`driver_unknown`）。

## penguin server / penguin web

同一个服务进程的两个入口。`server` 以无界面方式运行服务。`web` 还会等服务就绪，打印 URL 并打开浏览器。

```bash
penguin server [--port <port>] [--host <host>]
penguin web [--port <port>] [--host <host>] [--no-open]
```

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--port <port>` | 监听端口。 | `7364` |
| `--host <host>` | 监听地址。 | `127.0.0.1` |
| `--no-open` | 仅限 `web`：不打开浏览器。 | — |

端口和主机按以下顺序确定：命令行选项，然后是 `PORT` / `HOST` 环境变量（包括来自 `.env` 的），最后是默认值。

如果这个数据根目录上已经有服务在运行，`penguin server` 会说明情况并以退出码 1 退出；`penguin web` 则打印正在运行实例的 URL 并打开它（除非指定 `--no-open`），不会启动第二个实例。

两个命令都把服务作为子进程运行，并以托管进程的身份守在它前面。终端里的 Ctrl+C 会传达给服务，命令以服务的退出码退出。当服务请求重启时——例如 `penguin update` 替换安装之后，Web App 的**重启并更新**就会发出这种请求——托管进程会在新版本上重新启动服务，并打印一行文字说明。通过 `tsx` 运行的开发版无法由普通 Node 重新拉起，因此服务改为在当前进程内运行，此时 Web App 会提示管理员手动重启。

```bash
penguin web
```

### penguin server status

以一行 JSON 打印这个数据根目录的服务器状态和本机自身的 id。它能回答「服务器是否在运行」，因为它读取的是数据根目录本身，而不是去询问一个运行中的进程。

```bash
penguin server status [--root <dir>]
# {"running":true,"port":7364,"pid":41233,"machineId":"LNrJdHAZJ91G58i0"}
```

只有当记录的 pid 还活着、端口也能建立连接时，`running` 才是 true，所以复用的 pid 不会冒充存活的服务器。没有服务器在运行时，`port` 和 `pid` 为 `null`。`machineId` 在本机至少启动过一次服务器之前为 `null`：id 在首次启动时生成，此后永不改变。数据根目录照常取自 `--root` 或 `PENGUIN_HOME`。

**机器管理**页面通过 ssh 运行这条命令，询问一台机器正在做什么，这也是输出采用 JSON 而不是文字说明的原因。

### penguin server reset-admin-password

忘记 Web 管理员密码时的离线补救手段。必须在服务器停止的状态下运行；数据根目录上还有服务器在运行时，命令会拒绝执行。

```bash
penguin server reset-admin-password
```

内置的 `admin` 账号回到未认领状态：密码换成一个没人见过的随机值，它的所有会话全部吊销。重新启动服务器，打开它打印的首次登录链接设置新密码即可，中间不需要记下任何东西。其他账号由管理员在**用户管理**页面重置，这条命令只处理 `admin`。数据根目录照常取自 `PENGUIN_HOME`。

### penguin server stop

停止这个数据根目录上的服务器，并以一行 JSON 报告结果。

```bash
penguin server stop [--root <dir>]
# {"ok":true,"pid":41233}
```

命令发送 `SIGTERM`，最多等待 15 秒，让服务器释放数据根目录。它绝不会发送 `SIGKILL`：服务器持有数据库，可能还有任务在收尾，超时就强杀不是调用方有权做的决定。数据根目录上本来就没有服务器在运行时，命令返回 `{"ok":true}`，因为「没有进程在服务这个目录」正是调用方想要的结果。

服务器停不下来时，命令打印 `{"ok":false,"pid":…,"detail":"…"}` 并以退出码 1 退出。出现这种情况的情形有：信号无法送达；`SIGTERM` 发出 15 秒后服务器仍占用着数据根目录；以及在 Windows 上——那里无法通过信号实现优雅停止，只能从服务器自己的控制台停止。

**机器管理**页面重启一台机器时，会通过 ssh 运行这条命令。之所以用命令而不是直接向服务器发请求，是因为需要停止的机器通常正是平台版本过期的那台，而平台路由要等机器跑上带这条路由的构建版本才会存在。

## penguin version

报告当前运行的是哪个构建。只看版本号回答不了这个问题：两次发布之间从源码检出构建出的每个版本也都自称 `0.2.3`，所以发布版和源码构建版要用不同的方式标识自己。

```bash
penguin version          # v0.2.3            (a release)
penguin version          # v0.2.3-14-g9e8f7d6-dirty   (built from a checkout)
penguin version --json   # the full build info
```

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--json` | 打印完整的版本报告，而不是一行：`{version, describe, channel, buildDate, commit, branch, dirty, runtime, harness}`。 | — |
| `--root <dir>` | 指定把哪个数据根目录的 HMR 存储报告为 `harness`。仅在指定 `--json` 时使用。 | `PENGUIN_HOME`，否则 `~/.penguin/data` |

不带选项时打印一行。对源码构建版来说，这一行就是 `git describe --tags --dirty` 的输出：`v0.2.3-14-g9e8f7d6-dirty` 表示在 `v0.2.3` 之后第十四个提交（`9e8f7d6`），且带有未提交的改动。`-v, --version` 打印同样的一行。

`describe` 指向可达的最近的 git 标签，不一定等于 `version` 前面加个 `v`。准备发布时，`version` 先在自己的提交里升号，标签随后才创建，所以处于这个窗口期的构建会报告 `v0.2.3-14-g9e8f7d6`，而 `version` 已经是 `0.2.4`。要看发布号，读 `version`；要看在历史中的位置，读 `describe`。

这份 JSON 和 `GET /api/version` 返回的是同一条记录，所以 bug 报告可以从 HTTP 边界的任意一侧收集它。其中：

- `channel` 取值为 `release` 或 `source`。
- `buildDate` 和 `commit` 由发布流程写入构建，源码构建版为 null。
- `branch` 和 `dirty` 描述源码构建版的 git 位置，发布版为 null——发布版用不上这两个字段，因为发布流程会在构建前把常量写入代码树。

### harness：这里热推送过什么

`harness` 描述数据根目录的 HMR 存储：热更新提交进来的 harness 代码，重启后会恢复运行。这个数据根目录从未推送过任何内容时为 null。

```json
"harness": {
  "source": { "repo": "…/penguin-harness", "revision": "v0.2.3-7-gabc1234-dirty" },
  "pushedAt": "2026-08-20T10:15:00.000Z",
  "bundles": { "platform": "store/platform/…", "cli": "store/cli/…", "web": "store/web/…" }
}
```

这是版本那一行唯一报告不了的信息。推送出去的 bundle 落在所有检出之外，只能用编译时依据的版本来标识自己。`source.revision` 由推送方记录，写法与 `describe` 相同，是唯一能指明背后修订版本的字段。`bundles` 保存已提交产物的内容寻址指针。无论推送方怎么声称，这些指针标识的都是实际推送的代码本身。

`harness` 描述的是存储，不是正在运行的进程。`penguin` 运行打包好的 CLI，`penguin-hmr` 运行存储里的 CLI，所以 `harness` 非 null 并不意味着打印它的命令就是推送来的代码。推送方客户端没有记录来源信息时，`source` 为 null——在来源信息机制出现之前推送的内容也都如此。

安装好的 `penguin` 从不运行 git：它读取构建时打入的常量。发布版的常量来自发布流程。其他构建的 git 位置由生成它的打包器内联进去，所以产物离开检出之后仍能标识自己：`<root>/hmr/store/` 下的热推送 bundle 能报告自己构建时所在的修订版本，即使机器上没有任何检出、也没安装 git。运行时询问 git 只是未打包的 `tsx` 运行方式的兜底做法，而且问的也是自己的检出，所以在无关的仓库里运行 `penguin version`，报告的是 harness 的修订版本，而不是那个仓库的。

## penguin auth

从终端登录一台正在运行的 PenguinHarness 服务器。登录方式有两种，选哪种取决于你所处的位置。

```bash
penguin auth login                      # password, against the server on this data root
penguin auth login --server https://penguin.example --user-id alice
penguin auth status
penguin auth logout
penguin auth token                      # no password: minted from this data root
```

每个 `auth` 子命令都接受 `--root <dir>` 来选择数据根目录；参见[全局约定](#全局约定)。

### penguin auth login

`login` 使用密码向正在运行的服务器请求会话，和浏览器的登录页完全一样。目标默认是这个数据根目录上运行的服务器，从它的锁文件读出，所以登录你自己的服务器不需要 URL。

交互式运行时，`login` 先问账号、再问密码，密码提示中会显示账号名，因此不会把一个账号的密码误输入给另一个账号。如果以非交互方式提供密码（`--password` 或 `PENGUIN_PASSWORD`），这两个问题都不会出现，因为脚本无法回答。

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--server <url>` | 要登录的服务器。 | 这个数据根目录上运行的服务器 |
| `--user-id <id>` | 账号。省略时会询问；直接回车表示 `admin`。 | `admin` |
| `--password <pw>` | 密码。也可以从 `PENGUIN_PASSWORD` 读取；否则会提示输入且不回显。 | — |
| `--print` | 同时把 session token 打印到 stdout，供管道使用。 | — |

> [!WARNING]
> 优先用 `PENGUIN_PASSWORD` 或交互提示，而不是 `--password`：机器上的任何人都能通过 `ps` 读到命令行。

### penguin auth token

`token` 完全不需要密码。它直接往数据根目录的 `web.db` 里写一条会话记录，授权依据是：你能读写这个数据根目录，而它本来就保存着 token 能触达的全部凭证。因此 `token` 是**数据根目录所有者**的工具：多用户部署时，数据根目录属于运行服务器的操作系统账号，其他人一律用 `auth login` 登录。数据根目录上从未运行过服务器时命令会失败，因为还没有 `web.db` 可写；服务器正在启动、端口已能连上而账号尚未创建时，命令会等它创建完成，最多等 20 秒。在拿不出密码的场合使用它：

- 管理员密码由人手动设置过的机器。
- 不能保存密码的脚本。
- 通过 ssh 连接受管机器的控制器。

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--user-id <id>` | 账号。 | `admin` |
| `--ttl-seconds <n>` | 会话有效期（秒）：正整数，上限 30 天。 | `3600` |
| `--mark` | 在 token 之前打印一行固定标记，供从 shell 输出中解析 token 的调用方使用——这类 shell 的登录配置可能会打印横幅。 | — |

### penguin auth status / penguin auth logout

会话保存在 `<root>/cli-session.json`，文件权限为 0600。`login` 写入它；数据根目录上有服务器在运行时，`token` 也会写入。`status` 读取它。在 Session 之外，其他命令只在本机上的服务器以 `human_required` 拒绝本地 API token 时才发送它，用来把被拒的请求再发一次，见[服务器连接](#服务器连接)。`logout` 吊销会话并删除文件：它会先通知服务器，因此会话在服务器端结束，而不只是本地把它忘掉。连不上服务器时，`logout` 会说明情况，然后照样删除本地文件。

## penguin update

使用当初安装时所用的机制，原地升级当前安装。命令根据正在运行的 CLI 的真实路径判断安装类型，绝不猜测。

```bash
penguin update --check     # report versions only
penguin update             # upgrade to the latest release, after confirming
```

| 选项 | 说明 | 默认值 |
| --- | --- | --- |
| `--check` | 只报告已安装版本和最新版本，不做任何改动。无论哪种情况都以退出码 0 结束。 | — |
| `--release <tag>` | 升级到指定发布版本而不是最新版（`v0.1.2` 或 `0.1.2`）。允许指定更旧的标签，并会按降级报告。 | 最新发布版 |
| `-y, --yes` | 跳过确认提示。 | — |

这个选项是 `--release` 而不是 `--version`，因为 `-v, --version` 是 CLI 自身的版本选项，会抢先生效。

| 安装类型 | 升级方式 |
| --- | --- |
| 压缩包（`install.sh`，默认 `~/.penguin`） | 重新运行官方安装器，保留原安装目录以及安装包是否自带 Node 运行时 |
| npm、pnpm、yarn 或 bun 全局安装 | 用对应的包管理器全局安装 `@prismshadow/penguin-cli@<target>`。无法识别包管理器时，打印命令而不是猜测 |
| 源码检出 | 拒绝：请用 `git pull` 加重新构建来更新 |
| 桌面应用内置的 CLI | 拒绝：应用更新时会随之替换，请从应用菜单检查更新 |
| 无法识别的布局 | 拒绝：请用官方安装器重新安装，或用当初的包管理器升级 |

不带 `-y` 时，命令会打印它将要做的事（升级机制、目标版本和安装目录），并要求确认。stdin 不是终端时，命令要求提供 `--yes`，而不是等一个没人能回答的提示。**数据根目录完全不受影响**：升级只替换 `bin`、`lib`、`web` 和 `node`。Windows 上两种升级路径都无法原地执行。安装器是 POSIX shell 脚本；全局安装也无法从这里驱动，因为 Node 离开 shell 就无法执行 `npm` 或 `pnpm` 的 `.cmd` shim，所以命令会把完整命令打印出来，由你自己运行。

发布版本的发现和下载遵循 `PENGUIN_DOWNLOAD_SOURCE=auto|oss|github`，与稳定版安装入口使用相同的策略：

- `auto` 是默认值：读取 OSS 的 `latest.json`，优先使用那个不可变的发布版本，失败时退回匹配的 GitHub 标签。安装包本身则来自安装器测速后选定的源。
- `oss` 和 `github` 是严格模式：命令只使用指定的源。
- `--release <tag>` 跳过最新版本探测，但仍遵循所选的源策略。
- 显式设置的 HTTPS `PENGUIN_DOWNLOAD_BASE_URL` 拥有最高优先级，安装器和安装包下载都遵循它；`PENGUIN_DOWNLOAD_FALLBACK_BASE_URL` 可选，为安装包提供回退地址。

另请参阅：[配置参考](/configuration)、[模型与供应商](/models)。
