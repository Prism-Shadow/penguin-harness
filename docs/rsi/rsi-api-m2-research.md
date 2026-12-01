# RSI API M2 调研：外部 Harness Adapter（Codex CLI 0.172.0 首轮）

> 本文是 M2 的前置调研，2026-12-01 从 gitignored 的 `design/` 移到 `docs/rsi/`，随 `feat/rsi-api` 分支推送到 fork 供协作方查阅，因此会出现在 PR #1985 的 diff 里。
> 依据：PRFC-0028（`docs/prfc-0028-rsi-api` 分支）、M1 实现与验证记录、本机 `codex-cli 0.172.0` 实测、Claude Code / OpenCode 官方文档。

## 0. 结论

M2 可行，但应**收窄为“独立 Adapter 包 + Codex CLI 适配”**，不要同时摊开 Claude Code、OpenCode 与 AMCP：

1. **Codex 的 Hook 在无头进程里不可靠。** 本机 0.172.0 实测：`codex exec` 和 `codex app-server` 创建的 thread 都没有触发 `Stop` / `SessionEnd` / `SessionStart` / `UserPromptSubmit` hook，即使已写入可信哈希并带 `--dangerously-bypass-hook-trust`。上游 issue #18607、#26452 指向同一结论：Hook 信任审批只在交互式 TUI 完成，且 exec → app-server 的 `bypass_hook_trust` 配置传递有缺陷。**Adapter 不能把 Hook 当作唯一采集通道**，必须有 rollout 文件 watcher / app-server 读取兜底。
2. **Hook 信任生命周期可以完整实现。** 本机实测 `codex app-server` 的 `hooks/list` 能返回 `currentHash`、`trustStatus`（`untrusted` / `trusted` / `modified` / `managed`）、`key`、`sourcePath`、`command`；信任哈希存在 `config.toml` 的 `[hooks.state.'<path>:<event>:<i>:<j>'] trusted_hash`。新装 Hook 为 `untrusted`，改动后为 `modified`，写入匹配哈希并重启 app-server 后为 `trusted`。
3. **Codex 的 19 种 `ThreadItem` 已在 0.172.0 schema 中固定。** `codex app-server generate-json-schema` 可直接导出；`thread/read`（`includeTurns: true`）和 `thread/items/list` 都能读历史。`codex exec` 创建的 thread 也可被 app-server 按 ID 读取，因此 `eval.run` 可以继续用已跑通的 `codex exec`，再由 `traces.pull` 读取。
4. **平台侧出站客户端不是 M2 的硬前置。** M2 的 6 个验证场景可以由验证脚本扮演平台完成（与 M1 的 L2 做法一致）；真正卡住产品链路的是**控制 token 的持久化**——平台只存 token 哈希，自己无法在后续发起出站调用。建议把出站客户端、token 存储与 UI 留到 M3，M2 只交付 Adapter 与真机验证。
5. **Claude Code / OpenCode / AMCP 后置。** 前两者各有独立的 Hook/存储模型，需要各自的金样集；AMCP 到 `AmspRecord` 的映射在 PRFC 中仍是 M0 未决输入，仓库内没有样例，无法在 M2 收口。

Phase 0 已完成三个 spike。建议按 5 个 stacked PR、单人 22–30 个工程日实施（Phase 0 另计）。见[实测报告](rsi-api-m2-spike-report.md)与[实施工单](rsi-api-m2-proposal.md)。

---

## 1. M2 范围与 M1 差距

### 1.1 PRFC-0028 对 M2 的定义

- 来源机薄 Adapter 进程：本地持久队列（2 GB / 14 天，满额停采并记 `not_captured` gap）、单写者 `revision`、指数退避推送。
- Codex CLI 适配器：App Server JSON-RPC（`thread/read`、`thread/turns/list` + `itemsView: "full"`、`sortDirection: "asc"`）与 transcript 回退；19 种 `ThreadItem` 归一化与 `omitted_items` 诊断；`hooks.json` 备份安装、`/hooks` 信任态检测、`skills.*` 写回。
- 跑通 6 个首轮验证场景：按 ID 拉取；App Server 通知流（B1）与 command Hook 信任流转（B2）；幂等/冲突/stale/gap/pin；缺失域与父子 token 去重；Skill 推回与回滚；计分板与 Proof 一致。

### 1.2 M1 已具备、可直接复用的资产

| 资产 | 位置 | 复用方式 |
|---|---|---|
| 五步 Skill 写回 / 回滚原型 | `packages/server/scripts/verify-rsi-codex-loop.ts` L2 段（约 368 行起） | 抽成 Adapter 的持久化实现；补 backup/receipt/epoch 落库 |
| 真实 `codex exec` 运行器 | 同上 `runCodexExec`（约 912 行） | `eval.run` 的执行内核；超时、隔离、事件解析 |
| `codex exec` 事件 → AMSP 归一化 | 同上 `normalizeCodexEventsToAmsp`（约 793 行） | eval 会话的最小归一化；生产版另需 ThreadItem 映射 |
| 接收端合并 / 幂等 / gap / stale | `packages/server/src/rsi/ingest.ts` | 平台侧不变；Adapter 只需按协议发送并处理错误码 |
| 协议校验与摘要 | `packages/rsi-protocol` | 直接依赖；Adapter 与平台共用同一套哈希/Proof/包校验 |
| SQLite 运行时 | `library/db/src/database.ts`（`node:sqlite`） | Adapter 本地队列同样用 `node:sqlite`，零原生依赖 |

### 1.3 M1 明确没有、M2 必须补齐的

| 缺口 | 现状 |
|---|---|
| `hooks.install` / `hooks.status` / `hooks.uninstall` | 协议包只有 `HookStatus` 类型，没有 install/uninstall 请求/响应类型；原生 Adapter 已注册三条路由并在鉴权后返回 501 |
| `eval.run` | 协议包没有请求/响应类型；原生路由已注册并返回 501，真实执行仅在 M1 脚本里内联评测 |
| 独立 Adapter 包 | 不存在；L2 只存在于验证脚本，且 `traces.list` / `traces.pull` / hooks / eval 都未实现 |
| 本地持久队列 | 不存在；M1 脚本用内存 Map 存 receipt/backup |
| Codex 生产适配 | 只有 `codex exec` 事件的 5 种子集映射；没有 19 种 `ThreadItem`、rollout 读取、hooks 生命周期 |
| 平台出站客户端 | 不存在；`rsi_sources.endpoint_url` 字段已留，但没有调用方 |

---

## 2. Codex CLI 0.172.0 实测结论

### 2.1 App Server 协议

- 传输：`codex app-server` 的 stdio 是 **NDJSON**（一行一个 JSON-RPC 对象），先 `initialize`，之后可直接 `thread/read`、`thread/list`、`hooks/list`。
- 协议 schema：`codex app-server generate-json-schema --out <dir>` 可离线导出；本机导出后确认：
  - `ThreadItem` 恰好 **19 种**：`userMessage`、`hookPrompt`、`agentMessage`、`functionCallOutput`、`plan`、`reasoning`、`commandExecution`、`fileChange`、`mcpToolCall`、`dynamicToolCall`、`collabAgentToolCall`、`subAgentActivity`、`webSearch`、`imageView`、`sleep`、`imageGeneration`、`enteredReviewMode`、`exitedReviewMode`、`contextCompaction`。
  - 读历史：`thread/read`（`includeTurns: true`，legacy 可用但已被标记为对分页 thread 弃用）、`thread/turns/list`（`itemsView` / `sortDirection`）、`thread/items/list`。
  - Hook 只读：`hooks/list`；**没有** hook 写入 RPC。安装/卸载只能改 `hooks.json`。
- 实测：`codex exec` 创建的 thread 可由 app-server `thread/read` 按 ID 读出 1 个 turn 与 `userMessage` / `reasoning` / `agentMessage`。因此 `eval.run` 用 `codex exec` 执行、再用 `traces.pull` 读 thread 是可行的。
- 异常：临时 `CODEX_HOME` 下 `thread/list` 返回空，尽管 rollout 文件已落盘；真实用户 home 下 `thread/list` 正常。`traces.list` 不能只依赖 `thread/list`，应以 rollout 目录枚举为主。

### 2.2 Hooks

`hooks.json`（用户级 `$CODEX_HOME/hooks.json`）结构：

```json
{
  "hooks": {
    "Stop": [{ "hooks": [{ "type": "command", "command": "...", "commandWindows": "...", "timeout": 30 }] }],
    "SessionEnd": [{ "hooks": [{ "type": "command", "command": "...", "timeout": 1 }] }]
  }
}
```

- 事件名是 PascalCase；`hooks/list` 返回 camelCase（`sessionEnd` / `stop`）。
- 真机两个事件共有 `session_id`、`transcript_path`、`cwd`、`hook_event_name`。两轮会话共四个成功 turn，四个 Stop 另有 `turn_id`、`model`、`permission_mode`、`stop_hook_active`、`last_assistant_message`；两个 SessionEnd 仅另有 `reason`。第二次会话在三个回调内均成功打开 transcript 并解码首行。
- 两次正常退出的 SessionEnd 从提交退出到落盘为 348 ms 和 295 ms。样本使用 3 秒 hook 超时；前期 exec 观察到超限设置被钳到 3 秒。shim 仅投递本地事件。
- 信任：`config.toml` 的 `[hooks.state.'<hooks.json 路径>:<event_snake>:<matcher_idx>:<hook_idx>'] trusted_hash = "sha256:..."`。实测同一进程内：
  - 新 `hooks.json` → `hooks/list.trustStatus = "untrusted"`；
  - 写入匹配 `trusted_hash` 并**重启 app-server** → `"trusted"`；
  - 改动命令后重启 → `"modified"`；
  - `hooks.json` 的变更会被同一 app-server 立即重新读取，但 `config.toml` 的信任态在 app-server 启动时缓存。`hooks.status` 应直接解析 `config.toml` 的 `trusted_hash` 与 `hooks/list.currentHash` 比对，而不是只信 `trustStatus`。
- Windows 下 `hooks/list` 返回的 `command` 是**生效的 Windows 命令**（不是 `commandWindows` 原文）；按 command 匹配 Hook 时要兼容两端。

**关键限制（本机实测 + 上游 issue）：**

- `codex exec`：即使 `[features] hooks = true`、信任哈希已写入、带 `--dangerously-bypass-hook-trust`，`SessionStart` / `UserPromptSubmit` / `Stop` / `SessionEnd` 全部未触发。
- `codex app-server` 创建的 thread（`thread/start` + `turn/start`）：已 `trusted` 的同一组 Hook 也未触发。
- 上游 #18607 / #26452 的解释：exec 通过 app-server 起 thread 时没有把 `bypass_hook_trust` 传进 thread 的 Config；信任审批又只在 TUI 出现，所以无头路径静默丢弃 Hook。TUI 是唯一可靠的 Hook 触发面。
- **对 M2 的含义：** Hook 是“TUI 用户的低延迟通知”，不是采集的唯一事实来源。必须有 rollout watcher 或 app-server 读取兜底，否则 `codex exec` / eval / IDE 场景完全采不到。`hooks.status` 的 `pending_trust` 必须显著暴露，避免用户以为在采、实际全丢。

### 2.3 会话数据

- Rollout 路径：`$CODEX_HOME/sessions/YYYY/MM/DD/rollout-*.jsonl`（新）或 `*.jsonl.zst`（旧）。Node 24 的 `node:zlib` 已提供 `zstdDecompressSync`，无需原生依赖。
- Rollout 行类型（实测）：`session_meta`、`turn_context`、`response_item`、`event_msg`、`compacted`、`world_state`。
  - `session_meta`：`session_id`、`id`、`timestamp`、`cwd`、`originator`、`cli_version`、`source`、`model_provider`、`context_window`、`git` 等。
  - `turn_context`：`turn_id`、`model`、`effort`、`approval_policy`、`sandbox_policy` 等。
  - `event_msg`：`token_count`（`info.total_token_usage` / `last_token_usage` / `model_context_window`）、`task_started`、`user_message`、`agent_message`、`context_compacted`、`turn_aborted` 等。
  - `response_item`：`message`、`reasoning`、`custom_tool_call`、`custom_tool_call_output` 等，**与 app-server 的 19 种 ThreadItem 不是同一套形状**。
- `thread/read` 的 `Thread` 只有 `model` / `modelProvider`，**没有 token usage**；token 数只在 rollout 的 `token_count` 里。要完整快照，必须“ThreadItem 读内容 + rollout 读 token/上下文”混合。
- 大 thread 的 `thread/read includeTurns: true` 可能很慢（实测一个较大的真实 thread 30 秒未返回）；小/中 thread 正常。Adapter 应对大文件走 rollout 增量读取，而不是每次全量 app-server 读。

### 2.4 eval.run

- M1 的 `codex exec --json` 已在真实模型上跑通；`thread.started` 给出 `session_id`，之后 app-server 可按 ID 读回。
- 隔离要点沿用 M1：临时 `CODEX_HOME` + 临时工作区 + 只做不透明 `auth.json` 拷贝；M1 的 Windows runner 用 `danger-full-access`，`-C` 只指定 cwd，不能隔离文件访问；M2 需受限 runner；POSIX 用 `workspace-write`。
- `eval.run` 的 `candidate_skills` 必须先过 `validateAndDecodeSkillBundle`，写入隔离 home 的 `skills/`；`workspace_files` 必须做路径安全（绝对路径、`..`、反斜杠、Windows 保留名）。
- 响应里的 `session_id` 必须能被后续 `traces.pull` 找到：Adapter 要持久化 `session_id → eval CODEX_HOME` 索引。

### 2.5 Claude Code / OpenCode（供 M2.5 评估，不在 M2 首轮）

- Claude Code：`settings.json` 的 `hooks`，事件含 `Stop`、`SubagentStop`、`SessionEnd`；stdin 同样有 `session_id` / `transcript_path` / `cwd` / `hook_event_name`；`SessionEnd` 共享 1.5 秒预算（可配到 60s）；没有逐 Hook 信任弹窗，但有 workspace trust 与 `allowManagedHooksOnly` 策略。命令 Hook 必须 `exit 0`，绝不能 `exit 2`（会阻断对话）。transcript 是 JSONL，但官方明确不是稳定接口。
- OpenCode：插件是进程内 JS/TS，没有子进程 Hook；本机 `~/.local/share/opencode/opencode.db` 显示会话历史在 `session` / `message` / `part` 的 JSON blob 中。插件 API 的公开文档很薄，事件名与生命周期需要锁版本 + 真机金样；适配成本明显高于 Codex。
- AMCP：PRFC 仍标为 M0 未决输入；仓库内没有样例（`grep AMCP` 只命中两份 design 文档）。M2 无法实现“完整 AMCP → AmspRecord 映射”，只能等样例。

---

## 3. 推荐架构

### 3.1 包与部署形态

新增 `packages/rsi-adapter`（建议名 `@prismshadow/penguin-rsi-adapter`，可先 `private: true`）：

```
packages/rsi-adapter/
  src/cli.ts            # init / serve / status / install-hooks / uninstall-hooks / hook / eval / doctor
  src/config.ts         # ~/.penguin/rsi/config.toml + credentials(0600)
  src/state/            # node:sqlite：sessions / records / revisions / spool / hooks / backups / receipts
  src/http/             # Hono /api/rsi/v1，Bearer + RsiErrorEnvelope + 体长上限
  src/queue/            # 采集 spool、revision 分配、delta 构造、退避、2GB/14d 限额
  src/harness/codex/    # app-server NDJSON 客户端、rollout reader、normalizer、hooks、eval、skills
  src/harness/types.ts  # HarnessDriver 接口，为 Claude Code / OpenCode 留位
  tsup.config.ts        # 内联 @prismshadow/rsi-protocol 与 @prismshadow/amsp
```

不塞进 `packages/cli`：外部机器不应为了采集安装整套 PenguinHarness；独立包可以 `npx` / 全局安装，只带 Node 24 与零原生依赖（`node:sqlite`、`node:zlib`）。

### 3.2 采集路径（三条，按优先级）

1. **Hook（TUI）**：`Stop` 为主，`SessionEnd` 只做快速落盘。Hook 命令是一个极薄的 shim：读 stdin → 追加一行到 spool 文件 → 空 stdout、`exit 0`。不连 SQLite、不发网络、不启动 daemon，保证 1 秒内返回。
2. **Rollout watcher（兜底，始终开启）**：监听 `$CODEX_HOME/sessions/**`，按文件 offset 增量读取；`.jsonl.zst` 整文件重读。它能覆盖 `codex exec`、未信任 Hook、IDE/app-server 会话。
3. **App Server 读取（按 ID）**：已知 `session_id` 时用 `thread/read` 取 19 种 `ThreadItem`；可信游标优先增量；无游标时以 4 MiB 为全量读取软上限，更大或大小未知优先分页，失败再流式重建。可选共享 daemon 已验证跨客户端 thread/started，经 WebSocket proxy 取得 ID。

三者最终都落到同一个 `capture` 任务：读会话 → 归一化 → 分配 revision → 落库 → 推送。

### 3.3 本地状态与队列

- `node:sqlite` WAL + `busy_timeout`；daemon 是唯一 DB 写者，Hook 只写 spool，避免多进程锁。
- 关键表：`sessions`（last_revision / last_acked / header / visibility / gaps）、`records`（session_id, seq, record_json, bytes）、`revisions`（session_id, revision, record_count, content_sha256, acked_at）、`spool`（原始 Hook 事件，消费后删除）、`hooks`（hook_id, config_path, backup_path, marker）、`skill_receipts` / `skill_backups` / `skill_epochs`。
- 2 GB / 14 天是**停采线**，不是删除线：达到上限后停止新采集，写入 `not_captured` gap（仅受影响域，`lost_from` / `lost_to`），保留已有待发数据；平台恢复后先排空、再恢复采集，gap 保留在下一份快照里。
- revision 由 daemon 单写者分配；`traces.pull` 读到未采集过的新数据时也分配 revision 并持久化，保证 pull 与 push 使用同一条版本序列。
- delta：保存每条记录的 seq 与字节；同一 revision 的 `content_sha256` 必须能在本地重算。已 ack 且会话结束的 session 可以丢弃记录体、保留哈希元数据；会话恢复时重新从 rollout 全量读并发送 `snapshot`。`source_replay: false` 的 Harness 不允许这样丢。

### 3.4 Codex 归一化

- 以 `ThreadItem → AmspRecord` 为主映射；rollout 只负责 token usage、session meta 与兜底。
- 建议映射：
  - `userMessage` → `userText`（图片转 `imageUrl` / `inlineData`）
  - `hookPrompt` → `hookEvent`
  - `agentMessage` → `assistantText`
  - `reasoning` → `thinkingMessage`
  - `commandExecution` / `fileChange` / `mcpToolCall` / `dynamicToolCall` / `webSearch` / `imageView` / `imageGeneration` → `toolCall` + `toolCallOutput`
  - `collabAgentToolCall` → `toolCall` + `subagentEvent`
  - `subAgentActivity` → `subagentEvent`
  - `contextCompaction` → `compactionBegin` / `compactionEnd`
  - `functionCallOutput` → `toolCallOutput`
  - `plan` / `sleep` / `enteredReviewMode` / `exitedReviewMode` → 记入本地 `omitted_items` 诊断日志（AMSP 没有对应记录类型），不伪造。
- `token_usage` 从 rollout `token_count` 取；取不到就不写，不补 0。
- 可见性按域诚实声明：`messages`、`tool_calls`、`raw_log` 通常 `available`；`skill_usage` 默认 `unknown`（Codex 没有显式 Skill 调用事件时），有 `shell_read` 启发式才 `partial`；`subagents` 能枚举子 thread 才 `available`。`active_skills` 无证据时省略，不能写 `[]`。
- `omitted_items` 只进 Adapter 本地诊断日志；不要塞进 `gaps` 冒充域缺口。

### 3.5 Hook 生命周期

- 安装：读 `hooks.json` → 保留所有用户条目与未知字段 → 在 `Stop` / `SessionEnd`（可选 `SessionStart`）追加带 `--hook-id <id>` 标记的 handler → 持久化原文件备份与安装意图 → 写临时文件 + 原子替换 → 记录 `hook_id` / 路径 / 标记 / 备份。`dry_run` 只返回 diff。
- 状态：`hooks/list` 取 `currentHash` / `trustStatus` / `enabled` / `errors`，再读 `config.toml` 的 `trusted_hash` 比对。`untrusted` / `modified` / 哈希不等 → `pending_trust` + `action_required: "trust_hook"`；`managed` / `trusted` → `active`；解析失败或命令缺失 → `broken`。信任变更后 app-server 需要重启才能刷新，Adapter 自己比对哈希即可避免误报。
- 卸载：按 `--hook-id` 标记精确摘除；如果当前文件与安装时一致，恢复备份；如果用户之后改过，只做外科式删除并保留用户修改。默认保留本地缓冲，`purge_buffer: true` 才清。
- 限制要写进文档：Hook 只在 TUI 可靠；新装/改动后必须让用户在 `/hooks` 信任；索引变化会使信任哈希 key 失效，需要重新信任。

### 3.6 eval.run

- 请求 `{case_id, prompt, workspace_files?, candidate_skills?, timeout_s?}`；响应 `{status, session_id, duration_ms, cost_usd?}`。
- 隔离：`~/.penguin/rsi/eval/<run-id>/{home,work}`；拷贝 `auth.json`（不透明字节）；`--ignore-user-config` 默认，需要自定义 provider 时才拷贝 `config.toml`；环境变量白名单，绝不把 Adapter 的 ingest/control token 传给子进程。
- `codex exec --json` 执行；`timeout_s` 默认 600、上限 1800；超时杀进程树（Windows `taskkill /T /F`），返回 `timeout`。
- 记录 `session_id → eval home`，供 `traces.pull` 后续读取；评测用的 skill 目录与线上 `$CODEX_HOME/skills` 物理隔离。

### 3.7 Skill 写回

- 目录：`$CODEX_HOME/skills`；staging/backups 放 `$CODEX_HOME/.rsi/{staging,backups}`（同文件系统，保证 rename 原子）。
- 把 M1 脚本的五步链、幂等 receipt、backup manifest、epoch、M1 加固提交的并发锁与回滚补偿搬进 Adapter，并落 SQLite；不能再用内存 Map。
- `agent_id`：Codex 没有原生 Agent 概念，建议 Adapter 配置一个默认 `agent_id`（如 `"codex"`），并与平台连接绑定值一致；Proof 的 `target` 校验依赖它。

### 3.8 鉴权与部署

- 只监听 `127.0.0.1`；跨机走 TLS 反代或 SSH 隧道（PRFC 明确禁止裸奔公网）。
- inbound：`control` Bearer + scope（`control:read`、`hooks:read/manage`、`skills:write`、`eval:run`）；constant-time 比较；无 CORS。
- outbound：`ingest` Bearer + `source_id` 绑定；配置与凭据 0600。
- `source_id`：机器 + `CODEX_HOME` + profile 的稳定摘要，初始化时生成并持久化；禁止用 cwd。

---

## 4. 关键决策与风险

### 4.1 控制 token 的持久化（M3 阻塞项）

平台签发 `control` token 时只存哈希，之后无法再发起出站调用。可选方案：

- **A. 加密存储**：新增 `rsi_tokens.secret_ciphertext`，用 data root 下的 AES-256-GCM 密钥加密；平台出站时解密。需要新增密钥文件与轮换策略。
- **B. 确定性派生**：`token = HMAC(master_key, token_id)`，平台只存 `token_id` + 哈希，出站时重算；密钥仍需持久化。
- **C. 不做平台出站**：M2 由验证脚本扮演平台；M3 再补。

建议 M2 选 **C**，把 A/B 作为 M3 的设计题，避免 M2 被密钥管理拖住。M2 的 Adapter 端点仍按协议实现，验证脚本持有自己签发的 token 即可。

### 4.2 Hook 只在 TUI 可靠

这是 Codex 0.172.0 的上游缺陷，不是 Adapter 能修的。产品必须：
- 默认开启 rollout watcher 兜底；
- `hooks.status` 把 `pending_trust` 作为一等状态返回；
- 文档明确 `/hooks` 信任步骤；
- 不把“Hook 已安装”等同于“正在采集”。

### 4.3 原生 Penguin Adapter 的 4 个路由

核对 `packages/server/src/rsi/routes.ts`，四个路由已注册并按 scope 鉴权，随后返回 `501 unsupported_capability`（Penguin 没有原生 Hook；eval 可后续接原生 runner）。M2 应验证 /info 能力位与四个 handler 一致，覆盖已有来源显式启用不支持能力的情况。

### 4.4 队列容量与哈希重算

单会话 64 MB、单次 push 16 MB；delta 的 `content_sha256` 必须对全量记录重算。Adapter 必须保留会话记录（或可重读的 rollout）才能继续发 delta；已 ack 的会话可以丢记录、恢复时改发 snapshot。这个保留策略要在 M2 设计里写死，否则 2 GB 上限与哈希正确性会冲突。

### 4.5 Windows

- `hooks.json` / `skills` 的原子替换同样会遇到 `EPERM` / `EBUSY`；沿用 M1 的 staging + rename + 重试 + 单 Skill 锁。
- Hook 命令必须写 `commandWindows`；`hooks/list` 返回的是生效命令，匹配逻辑要兼容。
- `SessionEnd` 只有 1–3 秒；shim 必须极快，绝不能在这里做网络请求。

### 4.6 隐私与安全

- 采集会读取完整对话；必须显式 opt-in、支持 workspace 包含/排除、可 `purge_buffer`。
- eval 的 `workspace_files` / `candidate_skills` 是不可信输入；路径安全、大小上限、超时、环境变量白名单缺一不可。
- 队列与备份落盘 0600；日志不打印 token、auth、对话正文。

---

## 5. 实施切分与验收

### 5.1 Phase 0 实测

真实 TUI 两次通过 /hooks 信任并运行 Stop 和 SessionEnd。共享 daemon 两个客户端相互收到 thread/started；TUI 与 daemon 的组合、断线重放仍未验。50,001 行合成 rollout 支持把 4 MiB 作为全读软阈值。时间窗口、原始数据和限制见[实测报告](rsi-api-m2-spike-report.md)。

### 5.2 建议的 stacked PR

依次交付契约与队列、历史读取与归一化、Hook 与通知、隔离 eval 与 Skill 写回、六场景验收。逐文件范围、工程日和合并门槛见[实施工单 §8](rsi-api-m2-proposal.md)。

### 5.3 6 个验证场景的落地方式

1. **按 ID 拉取**：Adapter 从真实 Codex 会话读 `traces.pull`，平台导入，校验记录与摘要。
2. **B1 App Server 通知流 / B2 Hook 信任流转**：B1 由 Adapter 的 app-server 客户端读 thread + 通知；B2 安装 Hook → `pending_trust` → 真实 TUI /hooks 信任 → `active` → 触发并验证持久送达（可用 ConPTY 驱动）。
3. **幂等/冲突/stale/gap/pin**：沿用 M1 脚本的断言，改为 Adapter 发送。
4. **缺失域与父子 token 去重**：用构造的 partial/unknown fixture + 真实子 thread；不可读子会话标 `readable: false`。
5. **Skill 推回与回滚**：Adapter 持久化 receipt/backup；重启后重放仍 `already_applied` / `already_restored`。
6. **计分板与 Proof 一致**：`eval.run` v0/v1 → `traces.pull` → proof → `skills.push` → 线上复跑。

### 5.4 放行标准

- `pnpm --filter <adapter> build && typecheck && test` 全绿；真实 Codex 测试可 skip（CI 无 codex 时）。
- 验证脚本真实模型跑通 6 场景，退出码 0，输出哈希/分数锚点。
- 不改变现有 M1 行为；新增路由不影响 `/api/rsi/v1` 的鉴权与 CORS 边界。

---

## 6. 待拍板的问题

1. Adapter 包名与发布方式：`@prismshadow/penguin-rsi-adapter` 独立发布，还是先 `private: true` 随 monorepo 构建？
2. M2 是否包含平台出站客户端？建议不包含（选 4.1-C），M3 再补 token 加密与 admin 路由。
3. `hooks.install` 的 `delivery.mode` 是否支持 `native_log`？建议 M2 只实现 `local_buffer`，能力位如实声明。
4. Claude Code / OpenCode 是否放进 M2.5？建议不进；Codex 单独收口后再排。
5. `agent_id` 默认值：`"codex"` 还是连接时必填？
6. 是否默认启用共享 daemon 通知？建议显式配置才启用，watcher 常开。

---

## 7. 参考

- PRFC-0028：`docs/prfc-0028-rsi-api` 分支 `rfcs/PRFC-0028-rsi-api.zh.md`
- Codex Hooks 官方文档：https://learn.chatgpt.com/docs/hooks
- Codex hooks 无头不触发：https://github.com/openai/codex/issues/18607 、https://github.com/openai/codex/issues/26452
- Claude Code Hooks：https://code.claude.com/docs/en/hooks
- OpenCode Plugins：https://opencode.ai/docs/plugins/
