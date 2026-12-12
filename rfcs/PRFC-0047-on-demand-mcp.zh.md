# PRFC-0047 基于 CLI 与 CodeMode 的按需 MCP 发现与执行

[English](PRFC-0047-on-demand-mcp.md)

- Feature Name: `on-demand-mcp`
- Start Date: 2026-12-02
- Category: Harness / Agent
- Related: [PRFC-0009](./PRFC-0009-sandbox.zh.md) "Agent Sandbox", [PRFC-0015](./PRFC-0015-agent-state.zh.md) "Agent State", [PRFC-0018](./PRFC-0018-amsp.zh.md) "AMSP 与 Agent API", [PRFC-0022](./PRFC-0022-rfc-invariant.zh.md) "RFC Invariant", [PRFC-0024](./PRFC-0024-cli-modules.zh.md) "CLI Modules", [PRFC-0044](./PRFC-0044-codemode.zh.md) "用 CodeMode 编排会话工具"

## Summary
[summary]: #summary

本 RFC 将[模型上下文协议](https://modelcontextprotocol.io/specification/)（MCP）服务器从面向模型的静态工具列表中解耦。`tools.mcpServers[]` 中的条目支持可选的 `exposure` 模式（`"on-demand"` 或 `"direct"`）以及可选的字面量单行 `description`。在 `"on-demand"` 模式下，MCP 工具 Schema 不进入模型请求的 `tools` 数组与 `tool_list_ready` 事件，上下文分片打开时绝不与按需服务器握手（它们在后台或首次使用时连接，空闲时可被停止），会话中途连接、重连或刷新按需 MCP 服务器也绝不会改写当前活跃上下文分片的提示词缓存前缀。省略的 `exposure` 始终表示 `"direct"`，因此已有配置与手写配置的行为与此前完全一致；产品创建的每个条目（Web App、插件安装、`penguin` CLI 与 Agent 配置 API）都显式写入 `exposure: "on-demand"`，使产品创建的一切默认为按需。

PenguinHarness 不在默认内置工具集中新增 JSON 搜索或包装工具，而是通过 `# Environment` 中按分片冻结的摘要块，以及 `exec_command` 内的 `penguin mcp` CLI 暴露按需 MCP 能力，用 Shell 管道完成工具发现、Schema 查看、工具调用与资源读取。CLI 是可独立成立的入口：`codemode` 关闭时照常可用，本 RFC 不等待任何其他提案。提案中的 `codemode`（[PRFC-0044](./PRFC-0044-codemode.zh.md#summary)）是第二个使用方，待 PRFC-0044 把 MCP 工具纳入其脚本工具目录后加入，届时与 CLI 共用同一个 `McpToolProvider`、工具目录、搜索打分器、审批路径以及**统一的 MCP 调用结果契约**。两条路径均将 MCP 传输层构造与 `${KEY}` 替换留在 Session 宿主内部，在发起调用所属的源 Session `Environment` 中判定权限，在审批路由上要求独立的人工主体凭据，并强制执行默认拒绝（fail-closed）的 Session 钩子与审批闭环，同时做到零新增默认内置工具、零新增 [AMSP](./PRFC-0018-amsp.zh.md#amsp) 记录类型。

## Motivation
[motivation]: #motivation

### 全量前置扁平注入侵蚀极简底座的成本模型

PenguinHarness 将核心内置工具面保持在最小集合：文件读写编辑、Shell 执行与子代理委派，以及启用后可选的 `codemode`。目前 `Environment.listTools()` 会在上下文分片打开时解析，把所有已配置 MCP 服务器发现的全部工具（`mcp__<server>__<tool>`）快照注入该分片的 `GenerativeModel` `tools` 数组中。

接入多服务器 MCP 组合（例如代码托管、浏览器或数据库自动化、缺陷跟踪）会产生三类性质不同的开销：

1. **永久上下文窗口占用与前缀计费成本。** 多服务器配置常注册数十份冗长的 JSON 输入 Schema，总量动辄数万 Token。这批定义在每一轮中持续占用上下文窗口余量与缓存输入预算——哪怕是完全不触碰 MCP 的纯本地编码轮次——在每次发生上游缓存未命中时（冷启动、缓存过期或工具列表变更）按全价未缓存输入计费，并随扁平菜单膨胀稀释模型的工具选择准确度。
2. **分片首开握手阻塞。** 由于 `Environment.listTools()` 必须结算后上下文分片的第 1 轮请求才能启动，慢速 `stdio` 子进程冷启动或远端 HTTP/SSE 握手（以及分页的 SDK `tools/list` 请求）会在上下文打开时拖慢首字延迟。
3. **缓存稳定性与分片中途恢复僵化的两难。** 上游供应商只有在 `tools`、`systemPrompt` 与历史消息从头开始逐字节一致时才能命中前缀缓存。在不支持服务端原生工具搜索的网关上于分片中途动态改写 `tools` 会导致整段缓存前缀失效；而整段分片冻结 `tools` 虽能保住缓存命中，却使崩溃或断连的 MCP 服务器在上下文压缩打开新分片之前都无法重连并刷新目录。

### 为何裸 Shell 调用与 JSON 包装工具都难以两全

业界的两种常见替代做法各自只能解决部分问题，同时会突破 PenguinHarness 的既有边界：

- **新增内置 `mcp_search` / `mcp_call` JSON 包装工具**虽能把前置 Schema 移出第 1 轮，但会永久扩大每个 Agent 的默认内置工具菜单，且要么只能在 `tool_call_output` 历史中暴露有损裁剪或未过滤的原始载荷，要么必须另行发明一套重复标准 Unix 工具与 JavaScript 能力的专用投影、分页与落盘 DSL。
- **直接在 `bash` 中裸起 MCP 服务器**虽能让模型借助 `jq` 或 `python3` 过滤输出，却破坏了安全与治理边界：在 Shell 中自行拼装 MCP 传输连接需要读取受保护的配置文件（`system_config.yaml`、`agent_state/.vault.toml`）或把解析后的 HTTP 请求头与 `stdio` 参数拼上命令行，绕过单服务器 `permission`（`"auto"`、`"r"`、`"rw"`）、`pre_tool_use` / `post_tool_use` 钩子与人工 `ApprovalRegistry` 门禁，跳过 `McpToolProvider` 报错脱敏，并在每次命令调用时重复承受 `stdio` 冷启动开销。

让内置 CLI 命令 `penguin mcp` 经由同一个 Session 宿主桥接层执行，即可同时兼顾持久热连接复用、宿主托管传输凭据、源会话审批判定与 Shell 管道输出过滤（`| jq`、`| rg`）。之后提案中的 `codemode`（[PRFC-0044](./PRFC-0044-codemode.zh.md#guide-level-explanation)）也经由这一桥接层完成单轮 JS 编排，无需第二套 MCP 集成。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 暴露模式与提示词表面

`agent_state/system_config.yaml` 中 `tools.mcpServers[]` 下的每个条目配置其能力暴露给模型的方式：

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

依据 [MCP 工具规范](https://modelcontextprotocol.io/specification/)，除非服务器本身受信任，否则 `readOnlyHint` 等工具注解均属不可信提示。配置 `permission: "auto"`（或省略 `permission`）代表运维者显式决定信任该服务器的 `readOnlyHint` 分类（未标注工具默认归为 `"rw"`）；对于不受信任的服务器，运维者应显式设置 `permission: "rw"`，使所有工具与资源读取在 `read-only` 模式下均要求写级别审批。

| 有效 `exposure` | `UniConfig.tools` 与 `tool_list_ready` | 连接时机 | `# Environment` 摘要 |
| --- | --- | --- | --- |
| `"on-demand"`（产品的每个写入方在创建条目时显式写入） | 不纳入（零静态工具 Schema） | 分片打开时绝不连接；Session 启动时后台连接，或首次使用时单飞懒连接；空闲的 `stdio` 服务器可被停止，下次使用时再启动 | 存在可达入口时在分片打开时列入 |
| `"direct"`（省略 `exposure` 时亦为此值） | 以 `mcp__<server>__<tool>` 注入 | 上下文分片打开前完成连接（`mcp_connect_begin` / `mcp_connect_end`）；工具列表在分片内冻结 | 省略（工具 Schema 已直接位于 `tools` 中） |

在上下文分片打开时，宿主判定当前 Session 中哪些按需执行入口**实际可达**：

- **CLI 入口可达**：`tools.builtin` 已启用 `exec_command`，宿主同时提供 `penguin` CLI `PATH` 垫片与活跃 Session 桥接层，且当前 Session 的 [Agent Sandbox](./PRFC-0009-sandbox.zh.md#约束什么) 策略允许命令子进程访问该本地桥接层。该入口单独即可成立，不需要 `codemode`。
- **CodeMode 入口可达**：`codemode.mode` 设为 `"on"`（[PRFC-0044](./PRFC-0044-codemode.zh.md#在当前-session-启用)），**且** PRFC-0044 已将 MCP 工具纳入其脚本工具目录。PRFC-0044 首版只把 `read_file`、`edit_file` 与 `write_file` 纳入该目录，MCP 工具须等其副作用具备可审阅的描述后才能加入，且 `codemode.mode` 默认为 `"off"`；两个条件同时满足之前，CodeMode 不是按需 MCP 入口。

当配置了至少一个有效的 `"on-demand"` 服务器且至少一条入口可达时，提示词组装层在模板占位符展开完毕后，向 `# Environment` 字面追加一段按分片冻结的摘要块：

```markdown
- MCP Servers (on-demand):
  - github: GitHub issues, pull requests, and repository contents
  Discovery & execution: run `penguin mcp search <query>`, `penguin mcp schema <server> <tool>`, `penguin mcp call <server> <tool> '<json>'`, `penguin mcp resources`, or `penguin mcp read-resource <server> <uri>`.
```

提示语仅列出该分片内实际可达的入口。CodeMode 入口可达后，提示行还会列出其发现辅助函数（`searchTools`、`describeTool`、`tools["mcp__<server>__<tool>"]`）；此时仅启用 CodeMode 的 Session（例如禁用了 `exec_command`，或处于未挂载本地 IPC 套接字的 `network: none` 沙盒下）会省略 `penguin mcp` 命令及仅限 CLI 的资源子命令，并改用面向 CodeMode 的溢出提示而非 `(run penguin mcp servers)`。若没有任何入口可达，`# Environment` 保持不变，配置解析时发出警告指明无法访问的 `"on-demand"` 服务器。

### 双执行入口

#### 1. Shell CLI（`exec_command` 内的 `penguin mcp`）

当 CLI 入口可达时，位于 `PATH` 最前端的 `penguin` 垫片提供 `penguin mcp` 命令组（[PRFC-0024](./PRFC-0024-cli-modules.zh.md#guide-level-explanation)）：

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

由于 `penguin mcp call` 将纯净输出写入 `stdout`、将诊断写入 `stderr`，模型可在 Shell 管道中串联 `search`、`schema` 与 `call | jq`，而 `set -o pipefail` 确保每当 `penguin mcp` 或 `jq` 失败时整条管道以非零状态退出（返回最右侧失败阶段的状态码）。

#### 2. 脚本化编排（`codemode`）

该入口仅在 PRFC-0044 将 MCP 工具纳入其脚本工具目录后才可达（见[与提案中 CodeMode 的组合](#与提案中-codemode-的组合)）。此后，当工作流需要分页拉取、按前一次调用返回的条目扇出查询，或做结构化关联时，模型可在同一轮内通过 `codemode`（[PRFC-0044](./PRFC-0044-codemode.zh.md#guide-level-explanation)）编排 `"on-demand"` MCP 工具。每次调用返回的值与 `penguin mcp call --json` 输出的相同（见[统一的 MCP 调用结果契约](#统一的-mcp-调用结果契约)），被标记 `isError` 的结果会让该调用以错误拒绝：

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

两条入口共享 Session 宿主中的实时 `McpToolProvider`：此前由 `penguin mcp` 建立的连接在 `codemode` 中已是热连接，两者看到相同的工具目录与搜索排序，返回相同的结果值，并执行一致的源会话权限判定与人工审批。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 配置解析、公开元数据与命名规则

配置解析在执行任何 Vault、配妥检查、探测或插件替换流程之前，先一次性将每个 `tools.mcpServers[]` 条目拆分为**公开展示/暴露元数据**（`exposure`、`description`）与**传输配置**（`transport`、`command`、`args`、`env`、`cwd`、`url`、`headers`、`oauth`、`connectTimeoutMs`、`timeoutMs`、`maxOutputLength`、`permission`）：

- `exposure`：取值为 `"on-demand"` 或 `"direct"`。非法取值发出警告并跳过该条目。省略 `exposure` 表示 `"direct"`，在任何文件、任何宿主上皆然；产品的写入方通过在其创建的每个条目中写入 `exposure: "on-demand"` 使按需成为默认（见下文[兼容性、已打开分片恢复与插件更新](#兼容性已打开分片恢复与插件更新)）。
- `description`：可选字面量展示字符串。由于公开展示元数据已在入口前置分离，`description` 与 `exposure` **绝不**进入 `collectVaultRefs`、`substituteVaultRefs`、`agent-state` 配妥/缺失键检查或插件安装期 `${PLUGIN_ROOT}` 展开：写在 `description` 内的 `${KEY}` 或 `${PLUGIN_ROOT}` 序列始终保持原文字面量（防止密钥或宿主路径写入 `systemPrompt` 及持久化的 `session_meta.system_prompt`，也绝不会将该服务器标为 `needs_setup`）。校验阶段拒绝非字符串并发出警告，剔除 ASCII/Unicode 控制字符，将包含换行在内的连续空白折叠为单个空格，超过 160 个字符时截断并追加 `…`。

提示词组装层在 `assembleSystemPrompt` 完成全部模板及章节占位符（`{{VAULT}}`、`{{SKILLS}}`、`{{MEMORY}}`、`{{SCHEDULES}}`）展开**之后**，以字面量方式追加 `# Environment` 按需服务器列表，按配置顺序限制在最多 32 个服务器与 2,000 个字符以内，并按实际可达入口附带溢出提示行（`(+N more configured; run penguin mcp servers)` 或 `(+N more configured; inspect ALL_TOOLS or searchTools("") in codemode for available tools)`）。

**结构化身份、分片不可变别名与共享执行内核：**

- **内部操作身份。** 在 `McpToolProvider`、Session 宿主桥接层与共享 `Environment` 执行内核内部，每次 MCP 操作均由无歧义三元组 `{ server, kind: "tool" | "resource_read", remoteName }`（`remoteName` 为 MCP 工具 `name` 或资源 `uri`）寻址，绝不通过对扁平字符串切分 `"__"` 反向解析。
- **分片保留的导出工具别名。** 一旦某个导出别名 `mcp__<server>__<tool>` 在活跃上下文分片内完成绑定——先是分片打开时按服务器配置顺序绑定的 `"direct"` 别名，随后是发现阶段依次绑定的 `"on-demand"` 别名——该别名到 `{ server, kind: "tool", remoteName }` 的映射在**该分片剩余生命周期内保持保留并持久化在 `<sessionId>.mcp.jsonl` 中**。若配置顺序靠前的冷 `"on-demand"` 服务器稍后连接并声明了映射到已保留 `mcp__*` 别名的工具，则记录冲突警告并跳过该扁平别名，绝不在分片中途改绑已发布名称；冲突中未获扁平别名的工具仍可通过 `penguin mcp call <server> <tool>` 无歧义调用。
- **按暴露模式区分的名称校验。**
  - **`"direct"` 服务器**在上下文打开时同时按 `McpToolProvider` 基线语法规则（`^[a-zA-Z0-9_-]{1,128}$`）以及当前模型/供应商适配器的函数名长度上限（例如 OpenAI Chat Completions 的 64 字符上限）校验 `mcp__<server>__<tool>`；超限或不合规的直接工具发出警告并跳过注入，同时在启用按需入口时仍可经桥接层调用。
  - **`"on-demand"` 服务器**永不进入 `UniConfig.tools`；任何非空且不含空白与控制字符的 `tool.name` 均予准入。
- **带调用面门控的单一内部 `Environment` 执行器。** 模型直接调用（`Environment.executeTool`）、`penguin mcp` 与 `codemode`（[PRFC-0044](./PRFC-0044-codemode.zh.md#4-子调用的审批与取消)）均通过 `Environment` 上按调用面（`"direct"`、`"cli"` 或 `"codemode"`）参数化的**同一个宿主内部执行器**运行已获批操作。调用面准入检查在任何懒连接**之前**执行：`"direct"` 仅接受已启用内置工具与 `"direct"` MCP 工具（对 `"on-demand"` 名称直接返回 `mcp_not_directly_exposed` 而不触发连接），`"cli"` 要求存在活跃前台 `exec_command`，`"codemode"` 要求存在活跃 `codemode` 执行。
- **资源读取审批命名空间。** 资源读取使用保留审批标识 `mcp_resource__<server>`，搭配已校验参数 `{ server, uri }`。由于 MCP 工具别名一律以 `mcp__` 开头且服务器名称唯一，`mcp_resource__<server>` 绝不会与内置工具或名为 `read_resource` 的远端 MCP 工具冲突。

### 会话宿主桥接层

`penguin mcp` 依据 [PRFC-0024](./PRFC-0024-cli-modules.zh.md#收进-core-插件契约包的契约) 注册为内置 CLI 命令组（`key: "mcp"`），提供中英文帮助（`en` 与 `zh`）。`penguin mcp --help` 可独立运行；其余操作子命令均要求实时调用绑定的 Session 桥接层。

- **调用绑定认证、后台分离吊销与来源链继承。** 当 CLI 入口可达时，`CommandSessionManager` 在每次启动 `exec_command` 时注入绑定至 `(projectId, agentId, sessionId, runId, enclosingToolCallId)` 及外层 `codemode` `execution_id` 来源链的短期能力令牌与本地桥接端点。通用 `PENGUIN_API_TOKEN`、调用方自填 ID 或跨会话环境变量均不能授权桥接调用。桥接准入依次核验：
  1. 当前 Session 的有效 `tools.builtin` 仍启用 `exec_command`；
  2. 当前 Session 处于非压缩状态的活跃运行中（压缩期间以 `mcp_compaction_active` 拒绝）；
  3. `enclosingToolCallId` **仍在前台活跃执行**——一旦外层 `exec_command` 正常结束、中断、超时，**或分离/让出为后台 `process_id`**，该令牌立即吊销（`mcp_call_detached` / `mcp_no_active_run`，退出码 `1`），防止后台残留进程在轮次结束后静默调用 MCP 工具或弹出孤儿审批卡。当 `enclosingToolCallId` 名下存在一个或多个内层 `penguin mcp` 调用**单纯挂起等待人工审批**时，`exec_command` 暂停其自动前台 `yieldMs` 后台让出计时器与命令超时计时器（与 [PRFC-0044](./PRFC-0044-codemode.zh.md#2-沙箱异步调用与执行预算) 对齐）；用户显式点击后台分离或主动中断仍立即生效并取消这些待决审批。
  若 `exec_command` 由 `codemode` 脚本内部派生，每次 `penguin mcp` 调用继承该 `execution_id` 来源链，并计入该次 `codemode` 执行的工具桥接调用次数与并发配额，且不重入 QuickJS Worker 池。
- **凭据边界与终态脱敏。** `penguin mcp` 绝不读取 `system_config.yaml`、`.project_config.toml` 或 `agent_state/.vault.toml`，也绝不在 CLI 进程内构造 MCP 传输层或解析 `${KEY}` 引用。按 PenguinHarness 既有运行时契约，`exec_command` 子进程继续获得 Agent 的 Shell Vault 环境变量，宿主拉起的 `stdio` MCP 服务器获得其显式配置并解析后的 `args` 与 `env`，而 `codemode` QuickJS Worker 以空环境运行。Session 宿主桥接层保证的是：MCP 传输配置留在 `McpToolProvider` 内部，且离开执行器的每份输出、错误、Schema 与侧文件记录都在**执行后置钩子之后作为最后一步**经过 `redactVaultValues`（覆盖长度 >= 6 字符的 `vaultKeys` 值的原始文本、URL 百分号编码与 JSON 转义形式）。
- **OAuth 登录不在本 RFC 范围内。** 运维者如何登录受 OAuth 保护的 MCP 服务器、令牌如何存储与刷新，由单独起草的 PRFC-0048（MCP OAuth 登录）规定。本 RFC 只依赖其中一条性质：按需调用的凭据在宿主侧由 `McpToolProvider` 于调用时注入，绝不暴露给 `exec_command` 子进程或脚本沙箱。仍需登录的服务器报告 `sign_in_required`，不会被连接。
- **实时沙盒重验与套接字级回环强制（[PRFC-0009](./PRFC-0009-sandbox.zh.md#约束什么)）。**
  1. *本地 CLI 到宿主 IPC*：在受限命令命名空间无法访问本地 IPC 套接字的 `network: none` 策略下，`# Environment` 省略 `penguin mcp`，命令调用以 `mcp_bridge_unreachable`（退出码 `1`）默认拒绝，而进程内的 `codemode({ code })` 在启用时仍可使用。
  2. *动态策略重检与 MCP 服务器出站*：由于 Session 的 `SandboxPolicy` 可在轮次之间收紧，`McpToolProvider` 在**每次**发现、派发与热连接复用前重新核验根 Session 当前有效策略，立即关闭并淘汰启动时策略宽于当前策略的存活 `stdio`、`http` 或 `sse` 连接。在**全部**入口（`"direct"`、`penguin mcp` 与 `codemode`）上，`network: none` 拒绝 `http`/`sse` MCP 服务器（桥接侧返回 `mcp_network_denied`；`"direct"` 服务器在 `mcp_connect_end.results` 中映射为既有封闭 AMSP 错误码 `error_code: "connect_failed"` 并附带脱敏策略说明），`network: local` 在**HTTP 客户端套接字连接器与重定向层**绕过代理强制校验回环地址（在初始握手、重定向、后续 POST 与 SSE 重连时校验实际建立连接的 IP 地址，而非依赖 `fetch` 前的 DNS 预检）。`read-resource` 仅将 `<uri>` 作为 MCP `resources/read` 参数传给已配置的指定服务器，宿主绝不执行任意外部 URL 抓取。

### CLI 子命令、载荷预算与退出码

| 子命令 | 连接范围 | 输出契约 |
| --- | --- | --- |
| `penguin mcp servers [--connect] [--json]` | 默认不触发连接；`--connect` 连接待连接的可连服务器 | 按配置顺序列出 `{ server, exposure, transport, status, description?, tools?, resources?, error_code?, error_message? }`（`status`：`connected`、`pending`、`needs_setup`、`sign_in_required`、`unavailable`） |
| `penguin mcp search [query] [--server <name>] [--limit <n>] [--json]` | 指定 `--server` 时仅连接 `<name>`；否则有界并发连接待连接的可连服务器 | 排序后的命中结果（`--limit` 默认 `20`，上限 `100`）：输出 `<server> <tool> [<permission>] — <description>` 或 JSON 数组 `{ server, tool, alias?, permission, description }`。非定向服务器不可用时向 `stderr` 写脱敏警告并返回健康服务器的部分结果 |
| `penguin mcp schema <server> <tool> [--json]` | 仅连接 `<server>` | 输出格式化的 `{ server, tool, alias?, permission, description, inputSchema, outputSchema? }` JSON。未知 `<tool>` 以退出码 `1` 结束，并在 `<server>` 内提示最接近的候选名 |
| `penguin mcp call <server> <tool> [json] [--stdin] [--json]` | 仅连接 `<server>` | 审批通过后执行 `{ server, kind: "tool", remoteName: tool }`。`--json` 输出[调用结果](#统一的-mcp-调用结果契约)；默认输出由其派生的文本渲染 |
| `penguin mcp resources [--server <name>] [--json]` | 指定 `--server` 时仅连接 `<name>`；否则有界并发连接待连接的可连服务器 | 列出声明了 MCP `resources` 能力的服务器的静态资源与 URI 模板（无关服务器失败时返回部分结果并在 `stderr` 告警）；未声明 `resources` 能力的服务器返回空列表且不报错 |
| `penguin mcp read-resource <server> <uri> [--json]` | 仅连接 `<server>` | 审批通过后执行 `{ server, kind: "resource_read", remoteName: uri }`。默认向 `stdout` 输出文本资源正文，二进制块输出占位符；`--json` 输出结构化资源内容 |

**搜索排序规则。** `penguin mcp search` 与 `codemode` 内的 `searchTools(query)` 共用同一套确定性打分器，检索字段覆盖 `{ server, tool, title, description }`：按 `_`、`-`、`.`、空白及 `camelCase` 边界切分词元；精确匹配工具名或服务器名优先于前缀与子串匹配，其次按 BM25 词元得分排序，同分时按服务器配置顺序及工具发现顺序决胜。

**输入校验、超时、统一后置钩子投影与输出上限。**

- 位置参数 `<json>` 与 `--stdin` 均先在 CLI 校验，并在**宿主准入前二次校验**：`--stdin` 在数据块到达时流式累计 UTF-8 字节数，任何超过 **512 KiB（524,288 UTF-8 字节）** 的参数载荷、输入来源冲突、JSON 语法错误或非对象 JSON 根节点均在准入前失败（CLI 退出码 `2`）。
- 每次远端 MCP 调用受该服务器条目配置的 `timeoutMs`（未配置时采用 `Environment` 默认的 120 秒工具超时）约束。
- 一次获批的远端执行产出单份原始 `CallToolResult` 或 `ReadResourceResult`，先运行默认拒绝的 `post_tool_use` 钩子（[PRFC-0044](./PRFC-0044-codemode.zh.md#4-子调用的审批与取消)）构造**唯一一份规范化钩子后结果**，**随后**对所有派生投影（`stdout` 文本、`--json` 信封、`codemode` 返回值以及包含资源 `uri` 在内的 `.mcp.jsonl` / `.codemode` 侧文件预览）执行 `redactVaultValues` 与体积上限检查。若 `post_tool_use` 钩子替换了输出却未同时提供结构化/分块投影，则**全部**被取代的原始 `content[]`、资源 `contents[]` 与 `structuredContent` 字段一律丢弃，仅保留钩子批准的文本块，确保 `--json` 与 `codemode` 混合块结果都不会泄漏被钩子屏蔽的内容。
- **字符与字节双维度输出上限**：若服务器条目显式配置了 `config.maxOutputLength`，渲染文本按 **UTF-16 码元**限制在 `config.maxOutputLength` 以内（与 `Environment` 的 JavaScript 字符串长度计量一致），**同时**每份序列化的桥接响应（CLI 与 `codemode` 皆同）额外受 **2 MiB（2,097,152 UTF-8 字节）** 硬上限约束，确保显式 `maxOutputLength` 绝不会突破 `PRFC-0044` 的 2 MiB Worker 桥接上限（未设置 `config.maxOutputLength` 时默认采用 2 MiB UTF-8 上限，外层 `exec_command` 与 `codemode` 继续负责模型上下文截断与暂存区归档）。若远端派发后因 `post_tool_use` 钩子失败或响应超限被拒，执行器默认拒绝（退出码 `1`，`mcp_post_hook_failed` 或 `mcp_result_too_large`），并在诊断中注明远端 MCP 操作已运行、外部副作用可能已经发生。

**退出码。** `0` 表示执行成功完成（结果未被标记 `isError`）；`1` 表示结果被标记 `isError`（结果仍写入 `stdout`），或运行时、传输层、查找、取消、后置钩子、体积超限或审批失败（向 `stderr` 写入带稳定错误码的脱敏诊断，未请求 `--json` 错误输出时保持 `stdout` 为空）；`2` 表示 CLI 用法错误或准入前校验失败。

### 统一的 MCP 调用结果契约

`penguin mcp call --json` 与 `codemode` 内的 MCP 调用返回**同一个结果值**，由宿主执行器基于规范化钩子后结果一次构建。本 RFC 固定的是它的性质，而不是字段清单：

- **结构化内容优先。** 服务器返回了 `structuredContent` 时，它就是主值，调用方无需解析文本即可读取；该值按原样透传。
- **`isError` 即失败。** 被服务器标记 `isError` 的结果在所有入口上都是失败调用：CLI 以退出码 `1` 结束并仍写出结果，`codemode` 以携带同一结果的错误拒绝该调用。任何入口都不会把它转成成功值。
- **内容块保持结构。** 服务器的 `content[]` 按块、按顺序保留，连同每块的类型与元数据（annotations、`mimeType`、资源 `uri`、资源链接字段）。二进制载荷（图片、音频与 blob 资源字节）被剥离，替换为其元数据加字节数，调用方能看出此处有过二进制块，但不会收到字节本身。CLI 的默认文本渲染由这些块派生，反方向不派生任何东西。
- **单一体积上限与明确的超限行为。** 结果内的文本在服务器设置了 `maxOutputLength` 时受其约束，截断标注在被截断的块内；序列化后的整个结果受上文硬上限约束，超过该上限的结果以 `mcp_result_too_large` 默认拒绝，而不是在任意字节处截断。两项上限对 CLI 与 `codemode` 完全一致。

随 PRFC-0044 提出的 CodeMode 实现已带有一套 MCP 结果投影，它把全部为文本的 `content[]` 拼接成一个字符串；`pi` 则返回完整的 MCP `CallToolResult`。本契约在结构问题上站在 `pi` 一边：拼接后的字符串丢失块边界、文本与图片及资源链接之间的先后顺序以及逐块注解，事后无法恢复；而从块总能得到拼接字符串。它与原样透传 `CallToolResult` 的唯一区别是剥离二进制字节——Shell 管道和脚本沙箱都用不上这些字节，留着它们反而会占满体积上限。PRFC-0044 将 MCP 工具纳入其目录时，其 MCP 投影采用本契约，使两条入口不会各自演化。

### 审批隔离、子代理权限归属与客户端应答生命周期

每次 `penguin mcp call` 与 `penguin mcp read-resource` 调用在 `McpToolProvider` 发出远端请求前，均穿过共享 `Environment` 安全门禁：

1. **子进程凭据与审批路由隔离。** 托管命令子进程可获得面向常规 CLI 查询/会话操作的子进程级 `PENGUIN_API_TOKEN`，但子进程凭据**绝不能**自行批准待审工具调用或放宽 Session 安全设置。两条审批决定路由（面向已登录 Web/管理端客户端的 `POST /api/sessions/:sessionId/approvals/:toolCallId` 与面向外部 AMSP API 调用方的 `POST /api/amsp/v1/sessions/:sessionId/approvals/:toolCallId`）以及放宽 Session `approvalMode` 或 `SandboxPolicy` 的 `PATCH` 操作，均要求出示从不注入 `controlEnv` 的**独立人工主体或外部驱动客户端凭据**（仅持子进程注入令牌的请求以 `403 approval_requires_human_principal` 拒绝）。
2. **源 `Environment` 权限、项目策略优先级、默认拒绝的 `pre_tool_use` 与根会话唯一审批 ID。** 有效权限（`"r"` 或 `"rw"`）在**发起调用所属 Session 的 `Environment`** 内解析（`call` 按运维者配置的 `permission` 或 `"auto"` `readOnlyHint` 规则，`read-resource` 按 `"r"` 或显式覆盖），并随 `ApprovalContext` 传递，避免父 Session 审批处理器按工具名反查时将子代理的 `"rw"` 服务器误判为 `"r"`。执行期 `pre_tool_use` 钩子按默认拒绝运行（抛出异常或返回非法结果的钩子直接拒绝执行，而非当作无意见放行），且无论是否启用 `codemode`，钩子返回的 `"allow"` 均绝不能覆盖项目 `[command_policy]` 的 `"ask"` 或 `"deny"`（[PRFC-0044](./PRFC-0044-codemode.zh.md#4-子调用的审批与取消)）。由于兄弟子代理 Session 共用根 Session 的 `ApprovalRegistry`，每次内层调用从**根 Session 作用域的分配器**分配 `tool_call_id`（在所属 `ApprovalRegistry` 及整棵子代理树内全局唯一），将审批与派发共同绑定到已校验的 `{ server, kind, remoteName, arguments, configGeneration }` 快照，并在待审元数据上展示 `(server, kind, remoteName)`，使审批人在扁平别名发生跨服冲突时仍能看清真实目标。
3. **按客户端区分的审批路由、实时应答端跟踪与精准取消。**
   - 外部 AMSP 运行（`client === "api"`）在发起运行时声明嵌套审批能力，在外层活跃 `exec_command` / `codemode` 区间（从 `model_msg` `tool_call` 及 `partial_tool_call_output` `start` 起至 `tool_call_output` 或非正常完成的 `request_end` 止）保持 `GET /api/amsp/v1/sessions/:sessionId/approvals?wait=…` 打开，并通过 `POST /api/amsp/v1/sessions/:sessionId/approvals/:toolCallId` 作答。
   - 已登录 Web 与交互式管理端会话通过 `GET /api/sessions/:sessionId/stream`（及 `GET /api/sessions/:sessionId/approvals`）接收嵌套 `approval_request` 事件，并通过 `POST /api/sessions/:sessionId/approvals/:toolCallId` 作答。
   - 宿主跟踪实时驱动应答端的可用性：无人值守会话（`client = "org"`）、未声明嵌套审批能力的旧版 AMSP 客户端，或在内层审批待决期间驱动应答端断线的运行（即便仍有只读旁观连接在线），一律立即以 `approval_unavailable`（退出码 `1`）拒绝。
   - 若单个 `penguin mcp` CLI 连接断开或收到 `SIGINT`，宿主**仅取消该次 CLI 调用**的待决审批与在途 MCP 请求，不影响同一 `exec_command` 下的并发兄弟调用；当外层 `exec_command` 自身结束、中断、超时或分离至后台时，统一取消该 `enclosingToolCallId` 名下的全部内层调用。

### 与提案中 CodeMode 的组合

本 RFC 不依赖 CodeMode。[PRFC-0044](./PRFC-0044-codemode.zh.md#3-工具目录与结构化返回) 需显式开启（`codemode.mode` 默认为 `"off"`），其首版把脚本工具目录限定为 `read_file`、`edit_file` 与 `write_file`：Shell、子代理与 MCP 工具须等其副作用具备可审阅的描述后才能加入。因此仅凭 CLI，按需 MCP 即已完整。PRFC-0044 在未来可能性中列出了延迟 MCP 暴露、自动启用 MCP 的阈值以及独立且有界的 MCP 服务器提示词段落；`"on-demand"` 暴露正是本 RFC 为这种延迟给出的形态，CodeMode 可直接沿用，而不必另起一套。

PRFC-0044 纳入 MCP 工具之后，CodeMode 成为同一套机制的第二个使用方，而不是第二套 MCP 集成。届时两条入口共用同一个 `McpToolProvider`、同一份工具目录、同一个词法搜索打分器、同一份[调用结果契约](#统一的-mcp-调用结果契约)，以及带审批的同一个内部 `Environment` 执行内核。以下规则自那时起约束 CodeMode：

- **缓存不可变的 `codemode` 静态工具 Schema。** 在上下文分片打开时，`UniConfig.tools` 中 `codemode` 的静态 `ToolDefinition` 仅从脚本可用的内置工具与 `"direct"` MCP 工具中选取内联 `.d.ts` 声明（未内联的命名空间标记为 `(tools not listed)`），在第 1 轮绝不等待 `"on-demand"` MCP 连接，且在 `"on-demand"` 服务器连接后也绝不改写 `codemode` 的静态描述。无论该构建器还是其他任何工具目录构建器，都不会仅为生成静态描述而连接 `"on-demand"` 服务器。
- **有界目录预热与未决服务器可重试机制。** 未配置 `"on-demand"` MCP 服务器的会话——或其可连 `"on-demand"` 服务器已通过 `penguin mcp` 或前序 `codemode` 运行完成结算的会话——直接以零连接等待构建 QuickJS 引导环境。每当 `codemode` 执行启动时仍有可连的 `"on-demand"` 服务器处于 `pending` 状态（包括前一次因触及 30 秒发现总挂钟上限而尚未轮到的服务器），`McpToolProvider` 会先对这批仍处于 `pending` 的服务器运行一次有界发现再填充 QuickJS 引导环境，不依赖脆弱的 JS 源码启发式扫描，确保任意动态访问（`const bag = tools; bag[input.id]`、`Object.keys(tools)`、`ALL_TOOLS`、`searchTools`、`describeTool`）看到一致的目录。仅声明 `resources` 而未声明 `tools` 的纯资源 MCP 服务器向 `ALL_TOOLS` 贡献零条目且不报错；已禁用工具、仅限直接调用的工具、`codemode` 自身，以及达到子代理深度上限时的 `run_subagent` 与 `input_subagent` 继续排除在外。

### 连接生命周期、发现边界与轨迹语义

- **连接时机。** 分片打开时绝不与 `"on-demand"` 服务器握手，也绝不等待它们：静态提示词与 `UniConfig.tools` 仅由配置构建。宿主可在 Session 启动时于后台开始连接 `"on-demand"` 服务器，也可让每个服务器在首次使用时懒连接；无论哪种方式，结果只进入 `McpToolProvider` 的注册表与侧文件，绝不进入提示词。只需静态描述的工具目录构建器（`# Environment` 服务器列表、CodeMode 的静态工具定义，或日后的其他构建器）只读取配置与已结算的目录，绝不强制发起连接。
- **`"on-demand"` 目录实时更新，`"direct"` 工具列表冻结。** 由于缓存前缀中没有任何 `"on-demand"` Schema，`"on-demand"` 服务器可在断连后重连，宿主也会响应其 `notifications/tools/list_changed`（以及资源列表变更）重新列举，使发现结果始终反映服务器当前目录。分片内已保留的扁平别名仍绑定原目标；服务器已移除的工具在调用时失败。`"direct"` 服务器保持按分片冻结的语义：其工具列表属于 `UniConfig.tools`，只在下一个分片才会变化。
- **本地服务器空闲停止。** 在一段空闲期（默认十分钟，可配置）内没有在途调用、待决审批或进行中发现的 `stdio` `"on-demand"` 服务器可被停止，下次使用时再懒启动。这为装了很多服务器、实际只用其中几个的 Agent 限住了内存；远端 `http`/`sse` 连接可按同一规则关闭。空闲停止是正常停止而非断连，绝不会让调用失败。需要跨调用保持状态的服务器可按条目关闭此行为。
- **Session 级发现边界、独立能力协商与共享等待方取消。**
  - *跨分页截止时间与按能力列举*：对每个服务器，`connectTimeoutMs` 作为**单一挂钟截止时间**统一约束传输建立、`initialize` 与分页发现。`initialize` 完成后，`McpToolProvider` 仅在服务器声明 `capabilities.tools` 时调用 `tools/list`，仅在声明 `capabilities.resources` 时调用 `resources/list` 与 `resources/templates/list`（使纯工具或纯资源服务器不会因未实现另一类列表接口而报错）。
  - *Session 级并发上限与原始流式发现限额*：`McpToolProvider` 在**整场 Session 范围**内跨所有并发 CLI 与 `codemode` 调用方强制最多同时进行 **4** 个服务器连接，单次发现请求总挂钟上限为 30 秒；触及 30 秒上限时尚未轮到的服务器保持 `pending` 状态（在 `stderr` / 诊断中提示）留待后续请求继续尝试，而非永久标为不可用。目录体积在**读取每次发现响应的原始传输字节流期间——在缓冲或 JSON 解码超限分页之前**——实时校验（一旦跨越阈值立即中止响应流与后续分页），上限为单服务器 **1,000** 条工具加资源或 **4 MiB（4,194,304 UTF-8 字节）**、整场 Session **16 MiB（16,777,216 UTF-8 字节）**。
  - *引用计数取消与配置代际隔离*：并发等待同一服务器的调用方共享同一个在途连接 Promise；单个调用方取消仅解绑该等待方，唯有当剩余等待方降为 **0**（或 `Environment` 关闭、重配、策略收紧）时才中止底层握手。每次 `Environment.reconfigure` 递增 `configGeneration`，旧代际连接在结算时直接关闭而不写入注册表。
- **会话中途断连与不重交恢复。** 对 `"direct"` 服务器，已发现的工具列表在当前分片内保持冻结。对 `"on-demand"` 服务器，若存活的 `stdio` 子进程退出或 HTTP/SSE 传输断开：
  - 远端执行结果不确定的在途操作一律默认失败（`status: "fatal"` / CLI 退出码 `1`），绝不在新连接上重新提交 `tools/call` 或 `resources/read`（传输层协商支持时，针对**同一个已提交请求 ID** 的被动 MCP Streamable HTTP 响应流游标续读仍允许进行）。
  - `McpToolProvider` 驱逐已失效的 `"on-demand"` 连接，使**下一次**请求懒重连恢复，全程无需轮换 Session 分片或触动提示词缓存。唯有解析后配置、Vault 值与当前有效 `SandboxPolicy` 全部保持兼容的健康连接，才在跨压缩 `Environment.reconfigure` 时继续保留。
- **零新增 AMSP 记录与可关联的侧文件轨迹。**
  - `mcp_connect_begin` / `mcp_connect_end` 严格保留给上下文分片打开时的 `"direct"` 服务器连接阶段。`tool_list_ready` 仅记录静态 `UniConfig.tools`。主 Trace 的 `model_msg` 仅记录外层 `exec_command` 或 `codemode` `tool_call` / `tool_call_output` 配对，`approval_decision` 保持为不变的 `event_msg`（不进入 `model_msg` 历史），`origin` 始终只携带按从外到内顺序排列的子 Session ID 链。
  - 每条 `"on-demand"` 连接结果与经 CLI 桥接的 MCP 操作均向 `<agentDir>/traces/<yyyy-mm-dd>/<sessionId>.mcp.jsonl` 追加一条脱敏记录，包含内层 `tool_call_id`（与主 Trace 中的 `approval_decision` 一对一精确关联）、`enclosing_tool_call_id`、可选 `codemode_execution_id`、`{ server, kind, remoteName }`、脱敏后的参数与资源 `uri`、终态、桥接错误码、耗时与有界输出预览（在会话导出、清理与分叉时与 `PRFC-0044` 的 `.codemode` 侧文件一并管理）。

### 兼容性、已打开分片恢复与插件更新

1. **已打开的 Trace 分片（`!resumed.contextClosed`）。** 恢复包含已记录 `tool_list_ready` 事件的未关闭分片时，直接将该事件中记录的**完整有序 `ToolDefinition[]` 快照**（含精确的工具 Schema、描述、顺序以及 `codemode` 已编译的静态描述）原样恢复为 `UniConfig.tools`，与已记录的 `session_meta.system_prompt` 配对使用，并从 `<sessionId>.mcp.jsonl` 还原该分片持久化的别名到 `{ server, kind, remoteName }` 绑定表。若恢复出的某个别名缺少持久化绑定，且在当前 `AgentState` 中匹配零个或多个候选 `{ server, remoteName }` 目标，则该别名的派发默认拒绝（`mcp_alias_binding_mismatch`），绝不盲猜或改绑到其它服务器。运行期实际派发仍按当前 `AgentState` 权限、服务器可用性与 `SandboxPolicy` 实时校验，使已移除或收紧的工具在执行期默认拒绝，而不改写历史提示词前缀。缺少 `tool_list_ready` 快照的旧版或中断未关闭分片，只要当前 MCP 暴露设置会改变未知的旧工具前缀，即在下一次请求前主动轮换到新的 Trace 分片边界。
2. **插件重装覆盖来源记录。** 已安装的插件 MCP 条目显式记录运维者覆盖来源（`overrides?: { exposure?: boolean; permission?: boolean }`，在运维者修改对应字段时写入）。更新插件时，带 `overrides` 的条目保留运维者锁定的字段，未锁定字段跟随新清单；缺少 `overrides` 的存量旧插件条目采用更严格的权限合并规则（旧条目与新清单之间 `"rw"` 优先于 `"auto"` 或 `"r"`，确保运维者手动收紧为 `"rw"` 或新清单收紧为 `"rw"` 都不会静默丢失），直至被显式编辑。
3. **省略 `exposure` 的条目。**
   - *规则。* 省略的 `exposure` 表示 `"direct"`，适用于任何文件中的每个条目，无论该条目早于本特性存在，还是之后手工写入。加载配置绝不把 `exposure` 或任何其他内容写回磁盘，读取该字段时也不涉及任何迁移步骤、文件级版本标记或 Agent State 代际判断。因此，升级到包含本特性的版本后，Agent 在下一个分片发送的 `tools` 与此前相同，任何进行中的对话都不会失去其缓存前缀。
   - *按需默认值从何而来。* 产品中每个创建 MCP 服务器条目的写入方——Web App 的 MCP 服务器对话框、插件 MCP 安装、`penguin` CLI 与 Agent 配置 API——除非调用方选择了 `"direct"`，否则都显式写入 `exposure: "on-demand"`。默认值存在于写入方产出的条目里，而不在读取方。
   - *编辑与插件更新。* 通过上述写入方编辑已有条目时，其 `exposure` 按原样保留（包括省略的情况），除非运维者修改了该字段；把已有条目改为 `"on-demand"` 是运维者的显式选择。插件更新绝不为省略 `exposure` 的已安装条目补写该字段，因此这类条目保持 `"direct"`；由安装器写入的 `exposure` 遵循规则 2。

## Invariants
[invariants]: #invariants

### 静态提示词前缀隔离

> 无论会话期间配置、连接或重连多少个按需外部服务器，[暴露模式与提示词表面](./PRFC-0047-on-demand-mcp.zh.md#暴露模式与提示词表面)仍然不向面向模型的静态工具列表注入任何按需工具模式定义，也绝不在已打开的上下文分片中途改写系统提示词或已记录的静态工具定义。

把按需工具定义隔离在静态工具列表之外、在分片打开时冻结 `# Environment` 服务器列表，并在恢复已打开分片时原样还原已记录的静态工具快照，保证了跨轮次与跨重启的上游提示词缓存复用。任何在分片中途改写静态工具定义或系统提示词的做法，都会使整段对话窗口丢失缓存命中。

### 宿主中介传输与凭据解析

> 无论按需能力经由终端客户端还是经由[编排脚本](./PRFC-0044-codemode.zh.md#guide-level-explanation)调用，[会话宿主桥接层](./PRFC-0047-on-demand-mcp.zh.md#会话宿主桥接层)仍然在任何替换流程之前分离公开展示元数据与传输配置，在会话宿主内部持有服务器传输连接，并在执行后置钩子之后脱敏已配置的服务器密钥，绝不要求模型、终端客户端或脚本沙箱读取密钥存储文件或自行构造受认证的服务器连接。

尽管终端命令继续按既有契约获得其配置的终端环境、宿主拉起的本地服务器获得其配置的参数与环境（对密钥存储文件的直接读取由 `Environment` 文件隔离另行防护），把 MCP 传输配置留在宿主内部、将展示说明隔离在一切替换流程之外，并在后置钩子之后运行提供方的已配置形态脱敏器（覆盖长度 >= 6 的 `vaultKeys` 值的原始文本、百分号编码与 JSON 转义形式），消除了为使用 MCP 而读取密钥文件的需求，并从提示词、桥接输出与侧文件中清除这些已配置密钥形态。

### 会话审批闭环与前台调用绑定

> 无论外部工具或资源以何种入口调用——直接调用、经由终端客户端还是在[编排脚本](./PRFC-0044-codemode.zh.md#4-子调用的审批与取消)内发起——每次调用仍然必须证明其源自调用方会话运行中当前活跃的前台调用，在发起调用所属会话自身的运行环境中判定权限与当前有效沙盒策略，以无歧义的操作身份穿过默认拒绝的钩子与会话审批策略，在该策略要求人工决定时必须经由独立的人工审批主体，并在缺少授权、调用已分离至后台或审批被拒时默认拒绝。

经由终端命令、子代理或编排脚本转发 MCP 操作，绝不能允许子进程凭据自行批准自身请求、允许收紧后的沙盒继续复用旧传输连接，或混淆前缀相似的不同别名。强制要求独立审批主体、实时策略重检与前台调用分离吊销，才能在所有入口上维持一致的会话治理。

### 主上下文历史纯净性

> 无论经由[双执行入口](./PRFC-0047-on-demand-mcp.zh.md#双执行入口)发起多少次检索查询、模式查看、资源读取或工具调用，被终端管道或编排脚本过滤掉的原始中间载荷仍然绝不进入主会话的 [AMSP](./PRFC-0018-amsp.zh.md#amsp) 模型消息流，且绝不伪造合成的模型工具调用记录或在任务中途发出启动期连接事件。

按需执行之所以能节省上下文窗口，正是因为模式定义与未过滤响应先在终端管道或脚本沙箱内收敛再进入模型历史，而可精确关联的侧文件记录内层审计细节，不干扰主轨迹的模型重放或任务时间线配对。

### 传输重连不重交

> 当按需服务器连接在请求途中或两次请求之间断开时，[连接生命周期管理](./PRFC-0047-on-demand-mcp.zh.md#连接生命周期发现边界与轨迹语义)仍然绝不在新连接上重新提交已中断的工具或资源操作，而是让结果不确定的在途调用明确失败，并仅在后续请求到来时重新建立连接。

外部操作在管道或 HTTP 连接断开前可能已修改远端状态。禁止自动重新提交操作、同时允许下一次请求懒重连恢复服务，可在不轮换模型上下文的前提下恢复可用性并杜绝重复写入风险。

### 分片打开不依赖按需服务器

> 无论配置了多少按需服务器、它们处于何种状态，[连接生命周期管理](./PRFC-0047-on-demand-mcp.zh.md#连接生命周期发现边界与轨迹语义)仍然在不连接、不等待、不列举其中任何一个的情况下打开上下文分片，且为模型构建的任何静态描述都不会强制其中任何一个发起连接。

按需暴露的意义在于，未使用的服务器在分片开始时不产生任何开销。若分片打开或静态目录与按需服务器握手，即便 Schema 本身不进入提示词，首字阻塞与运行全部已装服务器的内存开销也会回来。

### 省略 exposure 即 direct

> 无论由哪个宿主、哪个版本、读取哪个文件中省略了 `exposure` 的 MCP 服务器条目，[配置解析](./PRFC-0047-on-demand-mcp.zh.md#配置解析公开元数据与命名规则)仍然将其读作 `"direct"`，且绝不把任何值写回磁盘；条目只能通过写在其自身中的 `exposure` 成为按需。

升级不得改变现有 Agent 能看到哪些工具，且条目的模式必须仅凭条目本身即可读出。加载时改写、文件级版本标记，或读取方的按需默认值，都会破坏这两点之一。

## Drawbacks
[drawbacks]: #drawbacks

- **陌生服务器的首次冷发现步骤。** 通过 `penguin mcp` 调用不熟悉的 `"on-demand"` 工具需要先运行 `search` 或 `schema`（常可在单条 Shell 管道内串联）再执行 `call`，而 `"direct"` 在第 1 轮即提供全部 Schema。针对微型固定服务器的单轮短会话在查看 Schema 上消耗的输出 Token 可能略高于 `"direct"`；此类服务器仍可逐一配置为 `exposure: "direct"`。
- **对可达入口、注解信任与模型终端熟练度的依赖。** `"on-demand"` 服务器要求存在可达的 `exec_command` CLI 桥接层或 `codemode`，体量较小的模型拼写 Shell JSON 引号的可靠性不如原生工具调用，且 `"auto"` 权限依赖运维者信任该服务器的 `readOnlyHint` 注解（否则须设为 `permission: "rw"`）。不存在可达入口的受限 Agent 或面向小模型的 Agent 须配置 `exposure: "direct"`。
- **手写条目得到开销更大的模式。** 手工写入且省略 `exposure` 的条目为 `"direct"`：其 Schema 出现在每次请求的 `tools` 中，服务器也在每个分片打开前完成连接。这是让省略字段在任何地方都只有一种含义、并让升级不改变任何东西的代价；手写配置的运维者可通过 `exposure: on-demand` 显式开启，产品自身的写入方则总是写出该值。
- **严格模式下的双层审批提示。** 在 `always-ask` 模式（或 `read-only` 模式下从 `exec_command` 调用 `"rw"` MCP 工具）中，用户会先批准外层 Shell 命令，随后再收到内层 `"rw"` MCP 操作的审批卡。由于外层命令行可能将写操作隐藏在脚本或变量中，这第二道门禁不可省略。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

| 备选方案 | 未采纳原因 |
| --- | --- |
| 将新增 MCP 条目的默认值保持为 `"direct"` | 安装 MCP 插件的用户极少手动调整 YAML；让产品的写入方以 `"direct"` 创建条目会让数万 Token 的前缀占用与第 1 轮握手阻塞在开箱状态下持续存在 |
| 新增内置 `mcp_search` 与 `mcp_call` JSON 工具 | 永久扩大每个 Agent 的静态内置工具菜单，且要么只能在 `tool_call_output` 历史中暴露有损裁剪或未过滤载荷，要么必须另行发明一套重复 Shell 管道与 JavaScript 能力的专用投影、分页与落盘 DSL |
| 面向模型的 `tool_search`，在分片中途把命中的 Schema 加载进 `UniConfig.tools` | 仅在供应商原生支持延迟工具定义（`defer_loading`）时才不产生缓存未命中；在其余所有 `@prismshadow/mmsp` 供应商上，分片中途新增 Schema 会改变请求的 `tools`，使缓存前缀从头失效。逐个供应商适配会把供应商专属逻辑带进 core，而 core 必须保持供应商中立。仅当 MMSP 跨供应商原生支持延迟加载时再重新评估 |
| 不经宿主桥接，直接在 `exec_command` 内裸起 MCP 服务器 | 需要向 Shell 暴露 MCP 服务器密钥与请求头，绕过源会话 `permission`、`pre_tool_use` / `post_tool_use` 钩子与 `ApprovalRegistry`，且每次命令均需重新冷启动 `stdio` 进程 |
| 让 CLI 等待 CodeMode，或只通过 CodeMode 提供按需 MCP | CodeMode 需显式开启，其首版也不把 MCP 工具纳入目录；把按需 MCP 绑在它上面，会让所有未开启 CodeMode 的 Agent（即默认情况）没有任何按需路径 |
| 当两条入口均不可达时自动将 `"on-demand"` 提升为 `"direct"` | 会把庞大 MCP Schema 集合静默注入运维者有意关闭了 Shell 与脚本执行的受限会话或子代理上下文中；发出警告并省略不可达提示更具可预期性 |
| （A）首次加载时一次性为已有条目写入 `exposure: "direct"`，此后把省略值读作 `"on-demand"` | 会改写运维者手工编辑的文件，并在每个加载 Agent State 的宿主中留下一段需要有人按期移除的迁移代码 |
| （B）用文件级版本标记决定省略的 `exposure` 的含义 | 同一个省略字段在一个文件中表示 `"direct"`、在另一个文件中表示 `"on-demand"`，读者和被复制的配置片段都无法仅凭条目本身判断其模式 |
| （D）对所有条目（包括已有条目）都把省略的 `exposure` 读作 `"on-demand"` | 升级后现有 MCP 工具会悄无声息地离开工具列表（点名这些工具的提示词、钩子与嵌入方，以及没有可达入口的 Agent 都会受影响），且每个进行中的对话都会在下一个分片遭遇一次提示词缓存未命中；见[兼容性](#兼容性已打开分片恢复与插件更新) |
| 只做提示（Web App 提示与 CLI 警告），由用户自行开启 | 每个新建条目仍为 `"direct"`，Token 开销依旧，而无头用户很少看到任何一种提示 |

`pi` 与 Claude Code 都会按需把延迟的 Schema 加载进模型的工具列表。`pi` 按服务器或按工具设置暴露模式（`codemode`、`deferred`、`direct`、`hidden`），通过 `tool_search` 加载 `deferred` 工具，并通过向对话追加刷新后的 `mcp_servers` 提示词段落、而非改写先前消息来保住前缀缓存。Claude Code 默认开启工具搜索，把 MCP 工具标记为 `defer_loading`，依靠 Anthropic API 让延迟的定义不进入缓存前缀。PenguinHarness 既不能假定使用 Anthropic API，也不能假定单一供应商，因此把 Schema 完全挡在 `tools` 之外。其按分片冻结、只在新分片打开时重写的 `# Environment` 摘要，在缓存效果上等价于 `pi` 的追加做法：两者都从不改写先前请求已经发送过的字节。

## Prior art
[prior-art]: #prior-art

- **Microsoft Freehand**（Zezi Zeng 等，*Freehand: The Bitter Lesson Comes to Agent Harnesses*，`arXiv:2612.02442`，Microsoft Research，2026）。评估了一套由精简运行时提示词、单一 Shell 工具、模型自编辑对话历史与每轮成本/上下文计量表组成的完整极简底座——该完整底座在多项终端与操作系统基准上以更低成本超越更沉重的脚手架——并在其案例分析中展示了模型如何按需查看 CLI 帮助、在冗长工具输出写入历史前用 Unix 管道过滤结果。`PRFC-0047` 通过 `penguin mcp` 采纳了这一 Shell 管道发现与输出收敛模式，同时把实际执行路由回 Session 宿主桥接层，以保留宿主托管的 MCP 传输连接、沙盒隔离、持久 `stdio` 连接与人工审批。
- **Anthropic 开发者平台工具搜索与 Claude Code MCP**（[*Introducing advanced tool use on the Claude Developer Platform*](https://www.anthropic.com/engineering/advanced-tool-use)，Anthropic，2025；[Claude Code MCP 文档](https://code.claude.com/docs/en/mcp)）。Anthropic 报告在其多服务器示例中，将 MCP Schema 延迟到工具搜索（`defer_loading: true`）之后减少了 85% 的示例 Token 用量。Claude Code 默认开启工具搜索，通过 `defer_loading` 延迟 MCP 工具，提供阈值模式，并允许单个服务器改回预先加载。由于 PenguinHarness 经由 MMSP 路由异构模型供应商——在分片中途改写 `UniConfig.tools` 会使提示词缓存失效，且直接工具调用仍会把未过滤响应写入模型上下文——`PRFC-0047` 在单分片内严格保持 `UniConfig.tools` 不可变，并将 CLI 按需发现与 Shell 输出过滤结合起来。
- **`pi`**（`@earendil-works/pi-coding-agent` 与 `@earendil-works/pi-codemode`，原包名 `@mariozechner/pi-coding-agent`；[*You said no MCP*](https://earendil.com/posts/you-said-no-mcp/)，Earendil，2026-09-29；MCP 文档位于 [pi-mono 仓库](https://github.com/badlogic/pi-mono)的 coding agent 文档中）。`pi` 推翻了此前不支持 MCP 的立场，把 MCP 纳入核心。它将默认内置工具集收敛为四项原语（`read`、`write`、`edit`、`bash`），为每个服务器或工具设置暴露模式（默认 `codemode`，另有 `deferred`、`direct`、`hidden`），通过带排序的 `tool_search` 加载 `deferred` 工具，在 QuickJS 沙箱内提供 `ALL_TOOLS`、`searchTools` 与 `describeTool`，向脚本返回完整的 MCP `CallToolResult`，并追加刷新后的 `mcp_servers` 提示词段落而非改写先前消息。`PRFC-0047` 与之共享服务器与静态 Schema 分离以及缓存纪律，不同之处在于以 Shell CLI 作为首个入口，且从不把 Schema 加载进模型工具列表。
- **`pi-mcp-adapter`**（[nicobailon/pi-mcp-adapter](https://github.com/nicobailon/pi-mcp-adapter)）。服务器在首次调用时启动，默认空闲十分钟后停止，并为有状态服务器提供保活选项。其文档测量了装有 100 个服务器、实际使用 3 个的情形：全部启动要占用数 GB 内存，而懒启动只运行这 3 个，空闲后一个都不运行。`PRFC-0047` 对 `stdio` `"on-demand"` 服务器的空闲停止沿用这一做法。
- **Cloudflare Code Mode 与提案中的 Penguin CodeMode**（Cloudflare，*Code Mode*，2025；Anthropic，*Code execution with MCP*，2025；提案中的 [PRFC-0044](./PRFC-0044-codemode.zh.md)）。确立了将工具 Schema 编译为 TypeScript 声明并在隔离沙箱内编排多步调用的范式。`PRFC-0047` 设计为在提案中的 `PRFC-0044` 纳入 MCP 工具后，与之共用 `McpToolProvider`、工具目录、词法打分、调用结果契约与嵌套审批处理；而 `penguin mcp` 在未开启 `codemode` 或单条 Unix 管道比编写 JS 脚本更直接时可独立使用。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

1. **`network: none` 沙盒下挂载本地 IPC 通道的方案。** 与 [PRFC-0044](./PRFC-0044-codemode.zh.md#unresolved-questions) 共用运行绑定本地通道的选型，决定 `network: none` 沙盒是否在 `<root>/run` 下为 `penguin mcp` 与 `penguin codemode` 挂载单次运行专属的 Unix 域套接字/命名管道，还是让 CLI 入口在 `network: none` 下不可达；后一种情况下，此类会话只能在 PRFC-0044 纳入 MCP 工具后经由进程内 `codemode({ code })` 使用按需 MCP。
2. **MCP 服务器 `instructions` 字段的可选查看方式。** [MCP 规范](https://modelcontextprotocol.io/specification/)允许 `initialize` 响应携带 `instructions`。由于 `"on-demand"` 服务器在分片打开后懒连接，未来若暴露该字段应放在 `penguin mcp servers` / `penguin mcp schema` 输出中而非 `# Environment` 内，并在实现时审视提示词注入风险。

## Future possibilities
[future-possibilities]: #future-possibilities

- **与 Shell Vault 注入分离的宿主专用 MCP 密钥域。** 在 `.vault.toml` 中增加可选密钥域（或单条目 `shell: false` 标记），使专供 `McpToolProvider` 替换至 MCP 传输层的密钥不再由 `CommandSessionManager` 注入 `exec_command` 子进程环境变量。
- **MCP Prompts（`prompts/list`、`prompts/get`）与 `codemode` 资源辅助函数。** 在同一 Session 宿主桥接层上扩展 `penguin mcp prompts` / `penguin mcp get-prompt`，并在 `mcp_resource__<server>` 审批身份下向 [PRFC-0044](./PRFC-0044-codemode.zh.md) Worker 注入 `listMcpResources()` 与 `readMcpResource(server, uri)`。
- **会话中途显式重载目录（`penguin mcp reconnect <server>`）。** 支持本地开发调试 `"on-demand"` MCP 服务器时在会话中途主动关闭并重新发现单个服务器，全程零提示词缓存失效。

---

## Changes

### v1.0.0

- 初始版本：提出单服务器 `exposure`（`"on-demand"` 与 `"direct"`），省略该字段始终表示 `"direct"`，产品的每个写入方都以显式的 `exposure: "on-demand"` 创建条目；以 `exec_command` 内的 `penguin mcp` CLI 作为可独立成立的入口，提案中的 `PRFC-0044` CodeMode 在纳入 MCP 工具后作为第二个使用方加入；两者共用统一的 MCP 调用结果契约；分片打开时绝不与按需服务器握手、跟随其目录变化并停止空闲本地服务器的连接时机；按分片冻结的 `# Environment` 摘要中展示元数据的前置分离；分片保留的 `mcp__*` 别名及无歧义 `{ server, kind, remoteName }` / `mcp_resource__<server>` 身份；带默认拒绝钩子的单一内部 `Environment` 执行内核；子进程凭据与审批路由隔离，OAuth 登录交由 PRFC-0048；前台调用绑定的桥接令牌；对 HTTP/SSE MCP 传输层执行实时 `SandboxPolicy` 重验与套接字级回环检查；Session 级流式发现限额与可关联的 `.mcp.jsonl` 侧文件轨迹；精确还原 `tool_list_ready` 的已打开分片恢复与插件覆盖来源记录规则；以及七条概念级不变量。
