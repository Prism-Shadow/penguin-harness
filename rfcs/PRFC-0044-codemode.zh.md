# PRFC-0044 用 CodeMode 编排会话工具

[English](PRFC-0044-codemode.md)

- Feature Name: `codemode-sandbox`
- Start Date: 2026-11-29
- Related: [PRFC-0001 Module](./PRFC-0001-module.zh.md), [PRFC-0002 HMR](./PRFC-0002-hmr.zh.md), [PRFC-0003 Plugin](./PRFC-0003-plugin.zh.md), [PRFC-0009 Agent Sandbox](./PRFC-0009-sandbox.zh.md), [PRFC-0015 Agent State](./PRFC-0015-agent-state.zh.md), [PRFC-0018 AMSP and Agent API](./PRFC-0018-amsp.zh.md), [PRFC-0019 RSI Toolkits](./PRFC-0019-rsi-toolkits.zh.md), [PRFC-0020 Agent Workbench](./PRFC-0020-agent-workbench.zh.md), [PRFC-0021 Distro Channels](./PRFC-0021-distros.zh.md), [PRFC-0022 RFC Invariant](./PRFC-0022-rfc-invariant.zh.md), [PRFC-0024 CLI Modules](./PRFC-0024-cli-modules.zh.md)

## Summary
[summary]: #summary

CodeMode 服务正在执行任务的 Agent。模型把规则已确定的步骤写成 JavaScript，在同一次调用里完成分页、遍历、关联和筛选。工具之间直接传递中间结果。模型只接收下一步判断需要的结论、证据位置和未完成项。即使脚本只运行一次，也可以省去模型读取中间载荷、再拼下一次调用参数的往返。

模型可直接调用内置工具 `codemode({ code })`，也可在自己的 Session 终端中用 `penguin codemode` 提交脚本。拥有这次运行的宿主提供同一套工具、审批、执行预算和结果格式。已有脚本可以接收可选的 JSON 对象 `input`，下次只换参数。配套 Skill 按需说明用法。默认关闭 CodeMode。

## Motivation
[motivation]: #motivation

例如，Agent 想知道一次修改让哪些评测题退步了。读取两轮逐题明细、按 `(case_id, run)` 对齐、筛出降分和缺项，这些步骤可以一次写清。模型看到少数异常项及其 `session_id` 后，再决定读哪条 Trace。一次读文件就能回答的问题，直接调用 `read_file` 更简单。

Penguin 已经有 Session 级工具权限、MCP 连接、审批和 Trace。脚本应该可以复用这些能力。`penguin browser exec` 已经示范了从文件或标准输入提交脚本的用法，CodeMode 把这种用法用于当前 Session 的工具。浏览器命令继续负责对页面的操作。[CLI Modules](./PRFC-0024-cli-modules.zh.md#guide-level-explanation)

外部结果可用于选评测任务。Pydantic 的长任务在八个模型上平均成本下降 58%，五条目任务中却有三项成本上升 21%–38%。一项包含三种开源权重模型的 MCP 预印本报告了 70%–90% 的 Token 降幅，且不同模型对手写 Python 工具桩返回结构提示的敏感程度不同。Penguin 的 JS 工具契约和实际收益仍需在 Harbor 中单独测量。[Pydantic 基准](https://pydantic.dev/articles/why-code-mode-is-the-future) · [Beyond Plain MCP](https://arxiv.org/abs/2611.19123)

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 在当前 Session 启用

Agent 的 `agent_state/system_config.yaml` 接受以下设置。省略或显式设为 `"off"` 时，模型看到原有工具目录和提示词，内置 `codemode` 不出现在该目录中。设为 `"on"` 后，模型保留直接工具，并多看到一个 `codemode`。宿主在两条入口的执行时都会再次核对有效开关。CodeMode 关闭时，拒绝发生在准入之前：宿主不分配 `execution_id`，也不发出 `CodemodeResult`。CLI 执行以退出码 1 结束，stdout 保持为空，stderr 写入稳定错误码 `codemode_disabled` 和一条可展示说明。若内置 `codemode` 调用仍到达宿主，其配对的 `tool_call_output` 为 `fatal`，正文携带相同错误码和同一句说明。只有 CodeMode 已启用且现有 Skill 提示开关打开时，才把该 Skill 的元数据纳入模型提示词。子 Session 遵循自己的有效配置、工具权限和子代理深度限制。

```yaml
codemode:
  mode: "on"
```

### 同一段 JS 的两种提交方式

| 入口 | 谁提供脚本 | 谁执行 |
| --- | --- | --- |
| 内置工具 `codemode({ code, input })` | 模型提交 JS 正文，`input` 可省略 | 当前 Session 的宿主 |
| `penguin codemode --file <path>` 或 `penguin codemode -` | Agent 的 CLI 从本地 UTF-8 文件或标准输入读取正文 | 同一个 Session 宿主 |

下面的 PowerShell 命令都从 Agent 当前的 Session 终端运行。`--file` 的相对路径从调用方的当前目录解析，脚本内工具的相对路径从 Session 工作区解析。`-` 从标准输入读源码直到 EOF，`--json` 选择结果的输出格式。无法绑定当前活跃运行时，执行请求立即失败。`penguin codemode --help` 可独立查看用法。

```powershell
penguin codemode --file ./node-requirements.js --json
Get-Content -Raw -Encoding utf8 ./node-requirements.js | penguin codemode - --json
```

下面的 JS 核对 PenguinHarness 仓库中几个包声明的 Node 版本。把正文作为内置工具的 `code`，或保存为 `node-requirements.js` 供 CLI 使用。省略参数时检查示例中的三个包。结果按输入顺序列出，`node: null` 表示没有声明版本要求，读取失败单列。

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

脚本支持顶层 `await` 和 `return`。正常结束时，有限大小的 JSON 值随 `output` 返回，省略返回值时为 `null`。脚本在部分调用完成后失败时，结果还会列出这些已完成的调用；正常结束时仍有未等待的调用，则以 `detached_promises` 警告报告并取消。示例只把三个包的结论带回模型。可调用的工具及返回类型由当前 Session 提供。遇到需要模型解释或用户选择的步骤，先返回相关证据。已经确定的操作若触发工具审批，Session 可以挂起该调用，得到答复后继续。

### 哪些数据放进 `input`

一次性脚本可以直接在源码里写已知的参数。流程已经验证、下一次只换参数时，给内置工具传 `{ code, input: { packages: ["cli"] } }` 即可复用同一段 JS。CLI 用 `--input-json` 传小对象，已有 UTF-8 JSON 参数文件时可用 `--input-file`。下面两条命令等价，假设文件内容为 `{"packages":["cli"]}`。

```powershell
penguin codemode --file ./node-requirements.js --input-json '{"packages":["cli"]}' --json
penguin codemode --file ./node-requirements.js --input-file ./packages-to-check.json --json
```

`input` 只承载调用开始时已知的值，例如两轮评测的标识和筛选阈值。脚本通过当前 Session 有权调用的工具取回明细，在沙箱中完成后续步骤。若先让模型读完整报告再复制到 `input`，这部分内容已经占用了上下文。脚本返回少量 `case_id`、`session_id` 或路径后，下一轮可以按这些位置读取证据。

### 配套 Skill 的思路

建议随 Agent 提供一个名为 `codemode` 的 Skill，沿用 Penguin 已安装 Skill 的发现和按需读取机制。简介让 Agent 识别批量读取、多页查询、关联比对等任务。正文只需讲清三件事。

- **何时写 JS。** 能事先说清循环条件、下一次调用的参数和停止条件，就可以编排。单次查询直接调用工具，需要理解含义或取舍时把证据交回模型。
- **怎样选入口。** 临时编排可直接调用内置工具。流程稳定后，可把验证过的 JS 随相关 Skill 保存，下次在 Session 终端用 CLI 运行，只换 `input`。少数标识可以直接传值。
- **返回什么。** 返回结论、证据的标识或路径，以及拒绝、失败和截断项。独立读取可并发，有先后依赖或写入副作用的步骤依次执行。后续需要调查其中一项时，按返回的位置取证。

Skill 讲使用方法。工具名、参数、返回字段和能否执行均由运行时的会话目录决定。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 1. 两个入口如何接入同一个 Session

内置工具从当前调用取得 Session。CLI 按 PRFC-0024 注册键为 `codemode` 的命令，提供中英文帮助，在调用方读取源码和可选参数，向当前运行提交 `CodemodeRequest`。两条入口在宿主调用同一执行器。单次提交不新建 Session，也不额外发起模型请求。[CLI Modules](./PRFC-0024-cli-modules.zh.md#guide-level-explanation)

- **定位与授权。** Agent 子进程已有 `PENGUIN_PROJECT_ID`、`PENGUIN_AGENT_ID` 和 `PENGUIN_SESSION_ID`，用于定位。宿主从可信上下文核对 Project 权限、Session 归属和本次运行的调用身份。CLI 还须证明请求来自本次运行及其外层工具调用，例如通过宿主签发的短期凭据或等价的受信通道。通用 `PENGUIN_API_TOKEN`、调用方提供的 ID 或 `input` 中的值均不能证明这一点。首版 CLI 只向自己的活跃运行提交脚本。
- **在原运行内执行。** CLI 复用原运行的工具目录、审批回调、取消信号和执行阶段。从 `exec_command` 发起的调用可在该命令等待时进入执行器，避免排在正在等它的那一轮之后。外层 Shell 仍按普通调用审批。CodeMode 内部启动的工具进程继承宿主记录的来源，同一条 CodeMode 调用链再次进入时会被拒绝。
- **交付结果。** 准入通过之后，宿主才分配 `execution_id`，下列结构方才适用。内置工具把 `CodemodeResult` 放入配对的 `tool_call_output`。CLI 的 `--json` 向 stdout 写一个同样结构的 JSON 对象，诊断写 stderr。默认输出供人阅读。`completed` 退出 0，`aborted` 或 `fatal` 退出 1。参数错误（如文件和 `-` 同时给出）退出 2。准入前的拒绝退出 1，向 stderr 报告稳定错误码和可展示说明，stdout 保持为空，不分配 `execution_id`。CLI 收到 Ctrl+C 时取消本次执行。断线后不自动重发脚本。
- **CodeMode 关闭时。** 省略 `codemode.mode` 或设为 `"off"` 时，内置工具不出现在面向模型的目录中；宿主仍在执行时再次核对有效开关。关闭导致的拒绝仅限准入前：无 `execution_id`、无 `CodemodeResult`、不启动 Worker。CLI 以退出码 1 结束，stderr 为 `codemode_disabled` 和说明句「此 Session 未启用 CodeMode。」，stdout 为空。若内置 `codemode` 调用仍到达宿主（例如陈旧提示词），配对的 `tool_call_output` 为 `fatal`，正文携带 `codemode_disabled` 和同一句说明。两条路径均不得伪造 `execution_id` 或序列化 `CodemodeResult`。

CLI 的脚本来源必须为文件或标准输入二选一。参数来源可以省略，或从 `--input-json`、`--input-file` 中选一种。两个入口只接受 JSON 对象作为 `input`，省略时绑定为空对象 `{}`，在本次执行内提供只读视图。两种文件选项都在调用方的文件访问范围内解析，并沿用受保护路径规则。参数中的 ID 或路径只是数据，脚本使用它们取数时照常经过会话工具审批。宿主在启动 Worker 前校验 `input` 的类型和 UTF-8 序列化长度，按本 RFC 规定的 512 KB 上限执行。CLI 的 JSON 语法错误、根类型错误、超限或参数来源冲突均在准入前退出 2，内置工具报告参数错误。此时不派发子调用。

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
  execution_id: string;
  status: "completed" | "aborted" | "fatal";
  output: JsonValue;
  output_truncated: boolean;
  completed_calls?: CodemodeCallSummary[];
  warnings?: { code: string; message: string }[];
  error?: { code: string; message: string };
}
```

`output` 是脚本返回的 JSON 值。顶层无返回值映射为 `null`，其他不能无损表示为 JSON 的值以 `invalid_result` 结束。超出上下文预算时，宿主返回有效的 JSON 预览并标记 `output_truncated: true`。超过硬上限则以 `fatal` 和 `result_too_large` 收尾。取消或外层审批拒绝记为 `aborted`，未捕获的脚本错误记为 `fatal`。这两类失败均返回 `output: null`，`error` 给出稳定错误码和可展示的说明。失败的执行还会返回有界的 `completed_calls`，列出失败前已结束的调用。该摘要让模型知道哪些调用已经完成，避免重复执行；由于不携带工具参数或原始中间载荷，它不能替代重新读取这些结果。每次独立提交都有自己的执行 ID。

`detached_promises` 不是失败。脚本在仍有未等待调用在途时返回，结果为 `status: "completed"`、正常 `output`，并附带一条 `warnings`，其 `code` 为 `detached_promises`。宿主取消在途调用，把它们记为 `cancelled`，由侧文件保留这一事实；这些被取消的调用不进入 `completed_calls`。稳定错误码包含 `codemode_disabled`，它仅在准入前使用，不出现在 `CodemodeResult` 内。`CodemodeResult.error` 与子调用拒绝使用的稳定错误码包括 `invalid_result`、`result_too_large`、`stalled_promise`、`approval_denied`、`approval_unavailable`、`sandbox_fault` 和 `worker_exited`；`detached_promises` 是上述完成场景对应的警告码。

按上例的包清单内容，两种入口应产生这样的执行结果。`cm_example` 代表本次分配的 ID。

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

### 2. 沙箱、异步调用与执行预算

每次执行在 `node:worker_threads` 中创建新的 QuickJS-NG WASM 实例。宿主可复用已编译的 WASM 模块和 Worker。脚本只有 JS 标准计算能力和显式注入的会话接口。文件、Shell 和 MCP 操作仍由 Session 的 Environment 执行，沿用 Agent Sandbox 和 Vault 的边界。Worker 使用空环境，脚本无法访问宿主文件系统、网络、模块加载器或环境变量。[Agent Sandbox](./PRFC-0009-sandbox.zh.md#约束什么)

脚本体包在严格模式的异步函数内，报错行号映射回提交的正文。调用 `tools` 时，Worker 在发送消息前校验入参字节数，通过 `vm.newPromise()` 把 `deferred.handle` 返回给脚本。宿主答复后，Worker 结算对应的 Promise，再通过 `vm.executePendingJobs()` 推进脚本。并发请求可乱序完成，一项审批可以单独挂起。[quickjs-wasi 异步接口](https://github.com/vercel-labs/quickjs-wasi#promises-and-async-host-functions)

宿主把取消送入 VM，而不只作用于 Worker 线程。共享中断字由 QuickJS 的中断处理器轮询；Worker 在 100 ms 内仍未退出时，宿主终止它，并在退出后才归还槽位。Worker 在脚本结算前退出时收敛为 `worker_exited`，不会让执行一直悬挂。复用 Worker 必须从全新的 VM 和 prelude 开始：待决 Promise、沙箱状态快照、工具闭包和脚本状态都不得跨执行保留。脚本启动后以及每次宿主答复后（即每次 VM drain），如果脚本仍在等待 Promise、没有待决工具调用，且 VM 没有定时器或 I/O，执行以 `stalled_promise` 失败，而不是空等 300 秒上限。

prelude（VM 内的引导脚本）冻结内建对象（tools、console 和发现辅助函数），并通过 null 原型对象暴露工具。宿主校验每条跨线程消息的形状，VM 以有界堆和栈运行，使内存耗尽和深递归表现为脚本可捕获的错误；引擎写入继承文件描述符的诊断被丢弃，不混入宿主输出。模型可见的栈统一为 `Name: message` 帧，移除沙箱内部帧并脱敏宿主路径。

| 预算 | 建议默认值 | 执行规则 |
| --- | --- | --- |
| 实例内存、活动 JS 时间 | 256 MiB、30 秒 | 宿主监督活动执行片段。发出中断后超过 100 ms 仍未退出就终止 Worker，收到退出通知后才归还槽位 |
| 脚本执行时间 | 300 秒 | 工具 I/O、可运行的 JS 和排队时间均计入。仅在剩余工作全部等待人工审批时暂停，重叠等待按经过的时间累计一次 |
| 活动和停放的 Worker | 每进程分别为 4、32 | 等待时释放活动配额。停放和重新取得配额均有界，容量耗尽时返回明确错误。部署可按内存调低上限 |
| 工具桥接 | 每次执行最多 200 次，最多 8 次同时在途 | 参数上限 512 KB，单次工具结果上限 2 MiB。排队、审批和派发都响应会话取消 |
| 源码和输出 | 256 KiB 源码，16 MiB 结果硬上限，10,000 个估算 Token 的上下文预算 | 预处理前校验源码，跨线程前校验序列化载荷。调试输出另设 256 KiB 字符和 100,000 条上限，只进执行诊断 |

普通 Environment 工具默认限制 120 秒和 16,000 个字符。外层 CodeMode 由共用执行器管理时钟和输出，两个入口都要覆盖外层包装的默认限制。内层工具保留各自的超时和权限。脚本结束时若仍有未等待的工具 Promise，宿主取消未完成调用，并在完成的执行结果中返回 `detached_promises` 警告。已经产生的外部效果保留，宿主不重放脚本。

Worker 入口和 WASM 是执行宿主的离线资产。随 CLI 打包的宿主、Server、Desktop（现有 `asar: false`）、HMR 更新包和远端机器包都要能定位它们。首次执行时才加载，而不是在宿主启动时加载。打包或自更新的宿主保留内存副本，避免安装目录被替换时打断运行中的 Session。验收时在 Windows 压缩包、POSIX 归档和桌面产物内各执行一次读取。兼容 HMR 把运行中的 Session 和待审请求交接给新模块树。销毁所属 Environment、遇到不兼容更新或关闭宿主时，取消调用并释放 Worker。[Agent State](./PRFC-0015-agent-state.zh.md#guide-level-explanation) · [Distro Channels](./PRFC-0021-distros.zh.md#guide-level-explanation)

### 3. 工具目录与结构化返回

工具注册、直接调用和脚本调用共用 Session 解析后的定义。`tools` 按工具的真实 ID 索引，带连字符等特殊字符的名称用 `tools["…"]` 访问。`ALL_TOOLS` 以 `{ name, description }` 列出全部脚本可见工具。`searchTools(query)` 对同一目录排序并返回名称与简介，`describeTool(name)` 按需返回参数和结果的 `.d.ts` 声明。搜索结果与实际调用采用同一个名字。禁用、仅限直接调用的工具和 `codemode` 自身都不进入脚本目录。在子代理深度上限处，和直接工具一样移除 `run_subagent`、`input_subagent`。

内置工具只执行一次操作。普通调用保留现有流式文本，结构化路径把同一次操作的数据投影给 JS。以下为 `read_file` 的共同字段。`file_path` 沿用现有参数。生成的声明与 `selectBuiltinToolsForModel` 一致：能看图文的模型省略 `prompt`，纯文本模型保留 `prompt`，该参数是发给项目视觉模型的问题。

```ts
interface SessionTools {
  read_file(args: { file_path: string; offset?: number; limit?: number; prompt?: string }): Promise<
    | { kind: "text"; content: string; truncated: boolean; nextOffset?: number }
    | { kind: "image"; mimeType: string }
  >;
}
```

| 工具 | 给脚本的结果 |
| --- | --- |
| `read_file` | 文本不带行号前缀，分页或工具自身裁剪以 `truncated` 标明，能继续分页时返回 `nextOffset`。图片返回类型和 MIME。首版需要把图片交给模型时直接使用现有读图工具 |
| `edit_file`、`write_file` | 返回实际路径与操作结果。编辑可附差异摘要，写入返回字节数。失败拒绝对应 Promise |
| `exec_command`、`input_command` | `output` 是合并的标准输出和错误输出。`running: true` 时带 `process_id`，传给 `input_command` 继续。结束时返回退出状态。裁剪有显式标记 |
| `run_subagent`、`input_subagent` | 进行中返回 `running: true` 和 `subagent_id`，可传给 `input_subagent`。结束时返回终态和摘要。子 Session 的权限、来源链和用量照常归属 |
| MCP 工具 | `isError` 拒绝对应 Promise。成功时优先取 `structuredContent`，纯文本块合并为字符串，混合内容保留块结构。远端 `outputSchema` 仅作提示。超限的结构化结果明确报错，避免悄悄改变 JSON 形状 |

保留 AMSP 线格式 `ToolDefinition` 的现有字段。供代码使用的 `outputSchema` 和可见性信息留在本地 `ToolDefinitionConfig`。

生成声明时固定排序和空白，转义外部说明，并对本地 `$ref` 解析设保护。编译器使用一套固定的映射规则：`const` 渲染为字面量，`enum` 渲染为字面量联合；`anyOf`、`oneOf` 渲染为 `|`，任一分支为 `unknown` 时整体为 `unknown`；`allOf` 渲染为 `&`，并丢弃 `unknown` 分支；单一 `items` Schema 渲染为 `Array<T>`，`prefixItems` 渲染为元组；`integer` 渲染为 `number`；对象属性按名称排序；`additionalProperties` 渲染为索引签名；工具和 globals 的说明渲染为转义 JSDoc，属性说明渲染为 `//` 注释。无法表达的类型渲染为 `unknown`。

- **单条声明预算。** 内联的输入声明上限为 16,000 个字符，超出后渲染为 `unknown`。`describeTool` 使用单独的更大上限，并标记截断结果。
- **`$ref` 预算。** 单条声明最多展开 32 个本地 `$ref`；出现环或预算耗尽时渲染为 `unknown`。
- **内联选取。** 稳定的常用工具声明最多占 3,000 个估算 Token。按 namespace 轮转填充预算，每轮先放该组最便宜的声明。某组的下一条声明放不下时只退出该组，继续填充其余组；部分列出的 namespace 标记为 `(some tools not listed)`，整组未列出的标记为 `(tools not listed)`。
- **指南。** 每条声明携带对应工具的提示词指南。被内联预算省略的工具，由 `describeTool` 同时返回声明和指南。
- **发现与错误。** 访问不存在的 `tools.<name>` 时，报错给出最接近的候选，并提示使用 `ALL_TOOLS`、`searchTools` 或 `describeTool`，而不是拖到后续的“not a function”。
- **按暴露选取。** 内联声明按暴露方式而不是活动工具集选取，使模型侧工具搜索加载工具时不会改写 codemode 描述。

详细类型可在运行时查询。首版 `on` 保留直接工具，评估提示词开销时必须计入仍然可见的直接 Schema。MCP 重连和工具搜索不得改写当前对话中已经发出的静态定义。

### 4. 子调用的审批与取消

两个入口都把外层 `codemode` 交给当前运行的审批路径。每次 `tools` 调用再以真实工具名、实参和独立调用 ID 进入同一条 Session 路径，再交给 Environment。共用入口设在 Session 作出审批决定之前，`Environment.executeTool` 负责执行已获准的操作。两个入口由此复用已经接入 `[command_policy]` 和 `pre_tool_use` 的审批能力。`ApprovalContext` 只携带可选的原因等元数据。缺少有权作决定的回调时拒绝执行。项目命令策略要求 `ask` 或 `deny` 时，Hook 的 `allow` 不能覆盖。拒绝原因按现有规则脱敏。

执行期 Hook 与审批遵循默认拒绝（fail-closed）。后置 Hook 若替换了模型可见内容，必须同时提供结构化投影，否则结构化结果被丢弃；Hook 自身失败时，该子调用被拒绝，而不是返回未修改的结果。审批绑定最终校验后的参数快照：调用 ID、审批卡、侧文件和 Trace 都记录这份快照，而不是脚本在校验前提供的参数。当目录把某个工具标记为顺序执行时，桥接层把它与同一次执行的其它子调用串行化，并在等待无关调用前释放队列槽位，避免脚本自我死锁。子调用产生的工具用量统一计入外层 `codemode` 执行一次。

下表列出 Hook 未给出决定时的默认结果。外层编排本身按只读分类。内层使用 Session 的 `toolPermission`，包括管理员对 MCP 的权限覆盖。

| 模式 | 外层编排及只读工具 | 写入、Shell 或未知权限 |
| --- | --- | --- |
| `allow-all` | 允许 | 允许，仍服从项目命令策略 |
| `read-only` | 允许 | 交给人工审批，包括普通轮次中写 scratchpad 的 `write_file` |
| `always-ask` | 逐次询问 | 逐次询问 |
| `deny-all` | 拒绝 | 拒绝 |

多个独立调用同时待审时，每张卡有自己的 `tool_call_id` 和 `execution_id`。拒绝其中一项会以 `approval_denied` 拒绝对应 Promise，脚本可从异常的 `code` 读取该决定。脚本用 `Promise.allSettled` 处理了单项失败后，外层仍可为 `completed`，该项的失败原因保留在 `output`。取消 Session 会取消全部尚在排队、审批或执行的调用。上下文压缩轮次保持现有的直接 `read_file` 和限于本 Session scratchpad 的 `write_file`、`edit_file` 交接路径。此阶段对两个 CodeMode 入口都拒绝准入。

现有 AMSP 客户端从模型的 `tool_call` 开始轮询审批，收到对应外层 `approval_decision` 后可能停止。新版 SDK 和 Web 在 `codemode_begin` 到 `codemode_end` 之间保持对嵌套审批的订阅，沿用 `GET /sessions/:sessionId/approvals` 及按内层调用 ID 回答的接口。宿主须从实际运行的审批客户端确认其支持嵌套请求。只有旧客户端或无人可答时，需要人工决定的子调用立即返回 `approval_unavailable`。这个行为应以旧 SDK 和并发审批两条集成场景验证。[AMSP and Agent API](./PRFC-0018-amsp.zh.md#guide-level-explanation)

### 5. Trace、恢复与验收

每次准入通过的提交分配 `execution_id`，并记录 `entrypoint` 为 `tool` 或 `cli`。嵌套调用各有 `tool_call_id`，当存在外层工具调用时以 `parent_tool_call_id` 关联。`origin` 始终只表示子 Session 链。

| 发起方式 | 主 Trace 中的模型消息 | 执行记录的归属 |
| --- | --- | --- |
| 内置工具 | 模型真实发出的 `codemode` 调用及配对的紧凑结果 | 关联外层 `codemode` 调用 |
| Agent 通过 Shell 使用 CLI | 模型真实发出的 `exec_command` 调用及其输出 | 关联该 Shell 调用，CLI 只向调用者输出最终结果和有限诊断 |

主 Trace 写入轻量 `codemode_begin`、`codemode_end` 及审批决定，用于重放模型历史、查看状态和决定。子调用的实际工具名、脱敏参数、耗时和有大小上限的输出预览写入 `<agentDir>/traces/<yyyy-mm-dd>/<sessionId>.codemode/<execution_id>.jsonl`。AMSP 流沿用现有原始 `event_msg` 记录。完整导出、清理和分叉须管理侧文件及其中的敏感数据。只导入主 JSONL 时，界面只能展示其中已有的摘要与审批决定。失败执行的配对结果还携带上述有界 `completed_calls`；它按侧文件预览的规则脱敏并限制大小，但单文件导入不能据此重建侧文件。该摘要不含载荷，仍属于外层编排记录，因此不改变 Context isolation 不变量。子代理用量仍由所属 Session 计一次。[AMSP and Agent API](./PRFC-0018-amsp.zh.md#amsp) · [RSI Toolkits](./PRFC-0019-rsi-toolkits.zh.md#guide-level-explanation)

进程中断可能留下只有开始、没有结束的执行。恢复时显示中断，已写入的文件或已完成的 MCP 操作仍然有效。局部变量随本次执行结束释放。后续轮次按先前返回的 `case_id`、`session_id` 或路径，经已授权工具定点读取。`execution_id` 用于查执行记录，不能用来取回一个仍存活的 JS 对象。

实现与 RFC 分开合入。首版验收覆盖以下可观察的行为。

1. **两个入口，三种源码来源。** 在同一 Session 用内置工具、CLI 文件和标准输入运行包清单示例。先省略 `input`，再把同一对象分别作为内置参数、`--input-json` 和 `--input-file` 提交。比较 `output`、终态、截断和嵌套审批，覆盖成功与部分拒绝。各次执行的 ID 可以不同。错误的参数类型、参数来源冲突及超过 512 KB 的输入均不得启动子调用。
2. **权限与终止。** CodeMode 关闭或省略时，确认内置工具不在目录中；两条入口均在准入前拒绝，CLI 的 stderr 或内置 `tool_call_output` 的 fatal 正文携带 `codemode_disabled` 与「此 Session 未启用 CodeMode。」，CLI 的 stdout 为空，且不产生 `execution_id` 或 `CodemodeResult`；运行中关闭开关时，执行时再次核对应得到相同拒绝。另覆盖跨 Project、缺少当前活跃运行的可信绑定、CLI 递归、旧审批客户端、并发等待和 Session 取消。被拒调用不得执行。兼容 HMR 后可回答原审批，销毁 Environment 后所有待审项均结束。
3. **Trace 与发布产物。** 两条入口均可按执行 ID 找到子调用。中间文件内容不进入模型历史，单文件导入可重放主对话，离线发行产物可以完成同一次读取。
4. **上下文和运行效率。** 在 Harbor 对同一模型、工具和输入比较直接调用与 CodeMode，分开报告单次读取、批量过滤和多页关联。逐项核对答案和证据，再比较进入模型的工具输出字节、模型输入 Token、模型请求次数与经过的时间。批量场景输入 Token 下降 30% 是待检验目标，工具调用次数与总耗时须实测。

#### 用两轮 Penguin 评测检验首版

Agent 要回答“这一版在哪些题上退步了”。第一次可以临时写 JS。若比较逻辑已随评测 Skill 保存，下次可复用同一份 `compare-runs.js`，只换下面的 `input`。基线与候选标识由脚本解析到当前 Session 可读的逐题结果。

```json
{ "baseline": "run-41", "candidate": "run-42", "minScoreDrop": 5 }
```

先核对基准、模型配置和预期题目及重复次数，再按 `(case_id, run)` 对齐。成功的两格比较 `baseline.score - candidate.score`，差值大于等于 `minScoreDrop` 时返回题目、两边分数及可用的 `session_id`。失败、缺格、重复或无法读取的记录分别报告。只有总分时报告缺少逐题明细。残缺矩阵不得求平均。[RSI 评测契约](./PRFC-0019-rsi-toolkits.zh.md#评测契约)

| `case_id` | `run` | 基线分数 | 候选结果 | 阈值为 5 时的预期 |
| --- | ---: | ---: | --- | --- |
| `C1` | 1 | 90 | 85 | 返回降分 5，以及两边的证据位置 |
| `C1` | 2 | 90 | 88 | 此次重复未达阈值 |
| `C2` | 1 | 80 | `failed` | 保留 `failure_code`，分数未知 |
| `C3` | 1 | 73 | 缺格 | 指明候选侧缺少该项 |

模型可以挑中 `C1` 的第一次运行，按对应 `session_id` 定点读 Trace，再判断原因。验收时要求两个入口找出相同的退步、失败和缺项，每条可用证据都能定位。以正确答案为前提，测量送入模型的输出量和耗时。

## Invariants
[invariants]: #invariants

依据 [PRFC-0022](./PRFC-0022-rfc-invariant.zh.md#invariants) 规范，以下六项声明为概念级永久不变量，独立于具体实现文件。后续 RFC 或修订若要改动任何一条，必须在本文件内具名退役并递增版本号。

### 能力最小化

> 无论底层采用何种沙箱运行时实现，[嵌入式代码沙箱](./PRFC-0044-codemode.zh.md#2-沙箱异步调用与执行预算)内部仍然不持有任何隐式宿主权限，一切外部副作用都只能经由会话显式授权的工具桥接产生。

脚本能访问哪些外部资源，由当前 Session 注入的工具接口决定。命令与文件操作的操作系统级隔离由 Agent Sandbox 承担。两层分别约束脚本计算与工具执行。[PRFC-0009](./PRFC-0009-sandbox.zh.md#约束什么)

### 审批闭环与默认拒绝

> 无论工具调用来自直接轮次还是嵌套脚本，经由[双层门禁](./PRFC-0044-codemode.zh.md#4-子调用的审批与取消)发起的每一次嵌套工具调用仍然遵守会话的命令策略、工具前钩子和审批决定，且在缺少审批权限或无法取得判定时默认拒绝。

引入代码编排层不能成为绕过会话审批模式或项目级安全策略的旁路，也不允许脚本借动态拼接参数或递归调用自身逃避审查。默认拒绝确保任何装配失误或异常路径都不会静默降级为自动放行，否则整个审批治理体系将失去可信度。

### 上下文零污染与无损重放

> 无论一次编排脚本内部触发多少次嵌套工具调用，未经脚本选作结果的嵌套调用原始入参与中间输出仍然不进入主会话的 [AMSP](./PRFC-0018-amsp.zh.md#amsp) 模型消息流，主会话模型历史仍然仅凭主轨迹中的模型消息即可无损重建。

代码模式的上下文压缩收益与主会话 AMSP 模型消息的无损重放共同建立在外层编排记录与内层执行记录严格分层之上。一旦把嵌套调用混写进主会话的 AMSP 模型消息流，既会把省下来的中间载荷重新灌回上下文，也会破坏 `tool_call` / `tool_call_output` 配对与历史重放一致性。

### 子代理来源链纯净性

> 无论嵌套工具调用与子代理派生以何种深度组合，[AMSP](./PRFC-0018-amsp.zh.md#amsp) 信封的来源链字段仍然仅用于标识子代理会话链路，绝不混入工具级嵌套调用标识。

父调用关联字段记录工具的嵌套关系，来源链字段记录子代理的会话层级。保持来源链语义单一，才能让会话路由、审批归属、费用归集与轨迹查询在任意嵌套组合下都无歧义。

### 错误收敛

> 无论沙箱脚本触发语法错误、运行时异常、内存耗尽、超时抢占、桥接限流还是嵌套审批拒绝，这些失败仍然收敛为结构化的 [AMSP](./PRFC-0018-amsp.zh.md#amsp) 记录，绝不以未捕获异常跨越核心引擎边界或令宿主进程失稳。

在 [PRFC-0003](./PRFC-0003-plugin.zh.md#热更新) 所描述的多会话共存与进程内热更新架构下，单个失控脚本绝不能带崩主进程或留下撕裂轨迹。把所有沙箱故障收口在结构化协议结果内，模型得以自恢复，宿主与热更新生命周期也能干净收尾。

### 契约确定性与前缀缓存稳定

> 只要会话的有效工具目录与暴露模式保持不变，[工具契约编译器](./PRFC-0044-codemode.zh.md#3-工具目录与结构化返回)生成的静态类型声明仍然字节级确定，且运行期按需工具发现仍然绝不原地改写已声明的静态工具定义。

确定性序列化与静态工具边界是跨轮次复用上游模型 Prompt Cache 的前提。如果编译输出存在非确定性抖动或在对话中途改写静态定义，代码模式通过压缩中间结果节省的成本会被前缀缓存失效直接抵消。

## Drawbacks
[drawbacks]: #drawbacks

- 编排需要先写脚本、读取声明、处理部分失败。短任务可能多花 Token。首版默认关闭，启用后仍可直接调用工具。
- 同一脚本经 Agent 的 Shell 启动时，可能多一次 `exec_command` 审批，也会遇到终端自己的输出长度限制。若 Shell 先返回 `process_id`，用 `input_command` 继续读取同一进程直至退出。内置入口更适合对话里的批量读取。两个入口的执行结果可以在 Shell 包装之前比较。
- 操作已经写入磁盘或在 MCP 服务端完成后，另一步仍可能失败。脚本应返回已完成项和失败项的定位信息。重试前先核对外部状态。
- 每个内置工具需要维护结构化返回与声明之间的一致性。发布验证必须能发现工具实际返回的字段与模型读到的声明出现偏差。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

| 决策 | 依据 |
| --- | --- |
| 内置工具和 CLI 共用 Session 执行器 | 工具目录、上下文和审批都在运行中的 Session。复用同一条路径，才能让一份脚本在对话和终端中得到相同的决定 |
| 采用 QuickJS-NG WASM Worker | WASM 可随 Node 宿主离线分发。Worker 支持取消与故障隔离。`isolated-vm` 需要维护原生 ABI，`node:vm` 缺少所需的隔离边界，额外的容器会重复现有 Agent Sandbox 的部署工作 |
| 每次提交创建实例，审批期间保留待决 Promise | 并行读取和逐项审批可以继续使用普通 JS 的异步语义。按日志重新执行到审批点，需要另行解决写入和 MCP 操作的幂等性 |
| JS 按真实工具名访问 | 内置工具与 MCP 可以使用一种调用方式。名称有特殊字符时使用方括号即可，方便将错误、审批和 Trace 对回目录里的工具 |

## Prior art
[prior-art]: #prior-art

- Penguin 的浏览器自动化把命令、通过文件或标准输入提交脚本的方式和 Agent Skill 放在一起。CodeMode 采用相同的 CLI 习惯。浏览器脚本操作页面，CodeMode 脚本编排当前 Session 的工具。[CLI Modules](./PRFC-0024-cli-modules.zh.md#guide-level-explanation)
- Cloudflare 和 Anthropic 都展示了让模型写代码调用工具、在执行环境中处理数据、只回传必要结果的方式。这里新增的设计工作集中在 Penguin 的会话身份、审批和 Trace 归属。[Cloudflare Code Mode](https://blog.cloudflare.com/code-mode/) · [Anthropic 的 MCP 代码执行](https://www.anthropic.com/engineering/code-execution-with-mcp)
- `quickjs-wasi` 提供宿主 Promise 桥接。Penguin 需要自行实现会话授权、取消与资源计量。外部效果评测及其适用范围见 Motivation。[quickjs-wasi](https://github.com/vercel-labs/quickjs-wasi)
- pi CodeMode（`@earendil-works/pi-codemode` v1.0.4）在 QuickJS-WASM Worker 中运行模型编写的 JavaScript，只暴露显式注入的工具面（`tools`、`ALL_TOOLS`、输出与发现辅助函数、`store`/`load` 以及配置的 globals），不提供文件、网络、定时器或模块加载器等隐式宿主能力。本次修订借鉴了它的以下实现：用共享中断字和 VM 中断处理器送达取消；对永远无法结算的 Promise 立即失败；冻结 prelude 内建对象并在宿主侧校验消息；有界的声明编译，包括单条上限、`$ref` 预算和按 namespace 轮转选取；以及 Worker 和 WASM 的懒加载与自更新场景下的内存副本。它把仅在成功时提交的分支级 `store`/`load` 存储形态记入后续工作。它也记录了不应照搬的部分：由脚本控制超时或输出预算、fail-open 的 Hook 路径、base64 图像注入，以及会让声明标识与审计工具 ID 分离的工具名改写。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

1. Harbor 中哪些任务能以相同正确率稳定减少进入模型的工具输出？单次读取和批量流程的分界需要真实 Trace 来确定。
2. 在桌面和低内存容器中，活动 Worker 数、停放上限和输出预算应如何调整？默认值须用真实发行产物测量。
3. Agent 子进程与 Session 宿主之间，哪种短期凭据或受信通道适合本地和远端部署？实现时需与上游授权提案核对，并验证跨 Session 拒绝、运行结束后失效及嵌套来源继承。[授权提案 #1875](https://github.com/Prism-Shadow/penguin-harness/pull/1875)
4. `completed_calls` 是否应作为唯一的失败恢复通道，还是未来的 `text()` API 也应保留有界的 `partial_output`？两种选择都需要 AMSP 配对与侧文件脱敏规则。
5. Penguin 支持的提供商中，哪些能为原始 JavaScript 提供文法（语法）约束的工具输入？不支持的提供商使用什么回退契约？
6. 分支级 `store`/`load` 是否在 v1.1 落地？存储值在成为契约前，需要审批、导出与分叉规则。

## Future possibilities
[future-possibilities]: #future-possibilities

- **工具暴露策略。** 评估 `only`、延迟暴露 MCP 和 `auto_enable_mcp_threshold` 的收益。若采用 `only`，必须为上下文压缩保留直接的文件交接能力。实际提示词预算只计算内联声明和仍直接暴露的 Schema。pi 把活动工具集与暴露模式分开，`on` 只列非 direct 工具，并把延迟连接的 MCP 放进独立且有界的 `mcp_servers` 提示段；采用 `only` 时应复用这种分层和 [§3](#3-工具目录与结构化返回) 的按暴露选取规则。
- **跨调用结果引用。** 首版按返回的标识重新读取。若真实流程需要保留昂贵且无法定点重取的中间数据，再评估有明确作用域、配额和生命周期的结果引用。若进一步采用分支级 `store()` 与 `load()`，写权限与成功终态的原子提交、分叉点恢复均须另行定义。pi 已示范存储形态：成功脚本追加 `codemode-store` 自定义 entry，每个分叉只重放自己路径上的写入。Penguin 仍需补齐上述审批、导出和分叉规则。
- **脚本与输出。** 可按需要增加可擦除类型的 TypeScript 或 `image(ref)`。图像引用必须来自本次执行中已获准的读图调用。支持路径输入时，路径也必须经过同一条读审批。文法约束的原始 JavaScript 输入属于提供商能力，不是契约；保留 JSON 字符串路径作为回退。
- **长任务与独立终端。** 实际任务若需要跨轮等待或重启续跑，再评估 `exec`/`wait` 和 VM 快照。从独立终端用 `--session <id>` 向活跃运行提交脚本是单独的后续决策，届时需要明确并发写入、取消归属和调用者身份。

## Changes

### v1.0.0

- 首版草案确定面向活跃 Agent 的 CLI 和内置入口、可选 `input`、按标识取证、配套 Skill 思路、逐调用审批和 Trace 归属。以包清单示例验证入口一致性，用两轮评测比较检验上下文和运行效率。
- 经 pi CodeMode 复核补充：失败侧的 `completed_calls`、作为完成警告的 `detached_promises`、稳定错误码列表、VM 级中断送达、stalled Promise 检测、prelude 加固、Worker/WASM 懒加载、声明编译规则、后置 Hook 的默认拒绝语义、最终参数审批快照、顺序子调用排序和子调用用量归属。
- 在 Prior art 记录 pi CodeMode v1.0.4，包括刻意不采用的做法；失败结果仍保持 `output: null`，但暴露有界的已完成调用摘要，复用 Worker 必须从全新的 VM 和 prelude 开始。
