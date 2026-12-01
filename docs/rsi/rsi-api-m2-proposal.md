# RSI API M2 实施工单 · Codex CLI 0.172.0

**Go：可以开工来源机 Adapter、持久队列和按 ID 拉取。No-Go：暂不签收真机采集与全链路验收。** 依据是以下三项已有证据。本文的参数、接口补充和 PR 切分均为实施建议。

1. 前期研究记录了 `codex exec` 创建的 thread 可由 app-server 按 ID 读回，临时 home 的 `thread/list` 却可能为空。发现会话须扫描 rollout，读取已知会话可以独立走 RPC。
2. 前期研究在无头 exec 和 app-server thread 都没有观测到四类 command hook；同版本的 `hooks/list` 能报告命令及信任哈希。安装状态、TUI 触发和数据送达需要三个独立的验收断言。
3. 本树 M1 已有接收端版本仲裁、持久 pin、Skill/Proof 校验及真实 exec 验证器。薄 Adapter 脚本的 receipt、backup 索引和锁仍在内存；脚本的随机 fallback thread ID 也无法保证拉回真机轨迹。生产包应复用协议函数，重做来源端持久化。

### Phase 0 的实施取舍

| 入口             | 本机证据                                                                                                                             | 实施决定                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| TUI command hook | 两次真实 TUI 经 /hooks 信任，四个成功 turn 各触发一次 Stop，两次 SessionEnd 都在提交退出后 350 ms 内刷盘。模型端为本机 SSE fixture。 | 仅声明 Stop、SessionEnd；shim 读 stdin 后快速投 spool，验收要核实最终送达。                                       |
| 共享 daemon      | 两条 proxy 经 WebSocket 握手后互收 thread/started，旁观者按 ID 读回。                                                                | 明确接入同一 daemon 时才启用。proxy 需要 WebSocket 握手和帧；stdio app-server 仍走 NDJSON。通知只触发按 ID 补读。 |
| 本地 rollout     | 50,001 行全读 RPC 后三轮中位 348.54 ms，游标后 100 行 0.53 ms。                                                                      | 有有效游标即增量；无游标按 4 MiB 软上限选择全读或分页，失败时有界流式重建。                                       |

原始样本、命令、环境和未覆盖项见 [Phase 0 报告](rsi-api-m2-spike-report.md)。

### 实施依据与边界

基线为实现树 `f4433ea43`，PRFC 文档树 `356c109cb`（`git show docs/prfc-0028-rsi-api:rfcs/PRFC-0028-rsi-api.zh.md`）。范围见 `docs/rsi/rsi-api-implementation-plan.md` 的 M2 和 `docs/rsi/rsi-api-m2-research.md` 的 §2–5。只交付 Codex 驱动。平台调用 Adapter 的角色由验证脚本承担；生产平台出站客户端、token 加密、Claude Code、OpenCode、AMCP 留在本期之外。

| 已核对的代码                                                                                                                         | 对工单的影响                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/rsi-protocol/src/types.ts`、`index.ts`                                                                                     | 已有 HookStatus、DeliveryStatus、HarnessCapabilities、Trace/Skill 请求响应和 Proof。补三种 hooks 方法与 eval.run 的 wire types 和运行时校验；复用现有闭合错误码。                                      |
| `packages/server/src/rsi/routes.ts` 的 `rsiPublicRoutes`、`infoOf`                                                                   | 代码核对结果：四路由均已在通配 404 前注册，先验 control role/scope，再抛 501。/info 从 source 行读 capabilities，须测试声明与行为一致。                                                                |
| `packages/server/scripts/verify-rsi-codex-loop.ts` 的 `createL2CodexAdapter`、`runCodexExec`、`normalizeCodexEventsToAmsp`           | L2 的包校验、Proof、幂等、基线、备份次序可作对照。exec 运行器以 stdin 传 prompt、解析 thread.started；其超时仅 kill 子进程，继承全环境，归一化限五类 item，缺失 usage 补零。这三处在生产路径另行处理。 |
| `packages/rsi-protocol/src/{visibility,hash,merge,skill-bundle,proof,errors}.ts`、`packages/server/src/rsi/{ingest,admin-routes}.ts` | 直接调用协议包公开导出。保持 M1 接收端合并语义；pin 用已有 Project 管理 API。AMSP builder 签名以 `packages/amsp/src/records/{builders,types}.ts` 为准。                                                |

## 1. 包、进程和入口

新建私有 ESM workspace 包 `@prismshadow/penguin-rsi-adapter`，Node ≥24。以下为将来要改的文件。Adapter 独立构建，验证脚本只能通过公开 CLI/HTTP 启动和调用它。

| 文件（新包内相对路径）                                                                             | 实现责任                                                                                                                                         |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `package.json`、`tsconfig.json`、`tsup.config.ts`                                                  | 声明 bin、build/typecheck/test，依赖工作区 rsi-protocol/amsp 和 HTTP 服务；打包后在空目录启动 bin，更新根 pnpm-lock.yaml。                       |
| `src/cli.ts`、`src/config.ts`                                                                      | init、serve、status、doctor、install-hooks、uninstall-hooks、eval、内部 hook。安装、卸载、评测分别复用对应的 HTTP handler；hook 只投递本地事件。 |
| `src/http/routes.ts`、`auth.ts`（同目录）                                                          | Hono 下挂 /api/rsi/v1，逐方法校验 body、scope、能力与连接绑定，限制流式请求字节，统一 RsiErrorEnvelope。                                         |
| `src/state/db.ts`、`src/queue/{capture,deliver}.ts`                                                | 建表/迁移、单写者锁、游标与重试事务、配额与恢复。                                                                                                |
| `src/harness/codex/{app-server,rollout,normalize}.ts`                                              | NDJSON RPC 生命周期，发现/按 offset 读，源数据到稳定的有效记录。                                                                                 |
| `src/harness/codex/{hooks,shim,eval,skills}.ts`                                                    | 配置合并和信任读取、快速写 spool、隔离 exec、持久写回与补偿。                                                                                    |
| `test/{capture,delivery,normalize,hooks,eval,skills,http}.test.ts`、`test/fixtures/codex-0.172.0/` | 版本固定的去标识样本与故障注入用例。                                                                                                             |

`init --state-dir <dir> --codex-home <dir> --profile <name>` 建立 profile；缺省状态根建议为 ~/.penguin/rsi。config.toml 保存 source_id、agent_id、规范化的 codex_home、profile、connection_modes、listen、platform_url、eval_enabled。source_id 首次配置后持久化，绑定机器/home/profile，切换 cwd 保持不变。源端凭据与配置分文件，ingest 明文只供发送进程，control 入站只需摘要、scope 与绑定；POSIX 0600、Windows 限当前账户 ACL。status 输出能力、积压、最老未 ack 时间、停采区间和错误码；doctor 检查版本、路径、空间与 reader 可用性，均不打印凭据或会话正文。

`serve` 启动一个前台 daemon，持有 profile 排他锁；第二进程失败退出。停止时关 watcher/HTTP，提交游标，关闭 RPC、回收本进程启动的子进程树。双向连接只监听 loopback，跨机经 TLS 反代或 SSH 隧道。仅 push 的部署关闭远程控制入口，首次 POST traces/push 带绑定连接的 connection 摘要。源端出站只使用 ingest + traces:push；Control 接口只接受 Bearer，按常量时间比较摘要，不读取 cookie。/info、POST /traces/list、/traces/pull、/skills/pull 用 control:read；/skills/push、/skills/rollback 用 skills:write。scope 以外还检查目标 source、agent、skills.writable 等能力位。

## 2. 如何从三个入口得到同一份快照

1. **TUI Hook → 磁盘 spool。** Stop 和 SessionEnd 分别安装。shim 限长读 stdin，提取 session_id、turn_id（如有）、事件、时间和 transcript_path，逐事件写唯一临时文件，关闭后同卷 rename 为 ready。禁止在钩子里读 transcript、开 SQLite 或联网；空 stdout，离线或本地失败均 exit 0。daemon 将 ready 按 event_id 幂等入表，提交后摘除文件。路径必须真实位于该来源已登记的 sessions 根，否则按 ID 重找。Hook 只是唤醒来源重读；重复 Stop 不直接追加消息，SessionEnd 也不作为所有子会话结束的证据。
2. **Rollout → 索引 → 增量。** 启动先枚举 sessions/YYYY/MM/DD，再组合 fs.watch 与周期性补扫，覆盖无头、漏通知和关机窗口。按 session_meta 的 ID 建索引，支持运行中、历史和 eval 根。记录文件身份、分片顺序及最后完整换行的字节偏移，尾行写完再提交；坏行统计 dropped_lines，半行标 torn_tail。轮转、截短或身份改变时重建对应代。旧 .jsonl.zst 有界流式解压重放，用内容指纹避免多次扫描。traces.list 按 workspace 过滤并用稳定时间和 ID 排序分页，thread/list（含 sourceKinds 过滤）只能补充。
3. **按 ID 的 app-server → 结构化 turns。** 选择索引对应的 CODEX_HOME，启动 stdio JSON-RPC，initialize/initialized 后以请求 ID 分发响应、独立处理通知；所有 RPC 有 deadline、行长和响应总量限制。建议默认每个 RPC deadline 5 秒（待用工具型会话校准）。有游标走增量；无游标且文件小于 4 MiB 用 thread/read(includeTurns=true)，其余优先分页走 thread/turns/list(itemsView=full, sortDirection=asc) 直到末游标；读失败时从可信游标续读，缺游标时从头流式解析。通知只触发上述读取。thread 的 token 数据以 rollout 的 token_count 补齐。没有读到 usage 时保留缺失。

每次 capture 对同一会话串行。优先选择一套内容表示；rollout 的 response_item 与 event_msg 同一消息的两份投影也只选一份。补入 token 和结构事件时用源 turn/call ID、分片及原行顺序定位；关联不明时留诊断。跨读法缺乏可靠的前缀对应时重建整包。使用源时间戳；无 item 时间时固定使用可追溯的 turn/rollout 时间，禁止 builder 的当前时间随重读改变摘要。pull 对宿主纯读，Adapter 的索引、revision 分配和 push 共用 capture 事务。source 不存在报 session_not_found，读取被拒或损坏报 session_unreadable，不能返回空快照掩盖读取失败。

## 3. 本地状态与交付语义

Node SQLite 使用 WAL、busy_timeout、事务迁移。以下 S 表示 (source_id, session_id)，G 表示不可变记录代。记录顺序按分片索引和行序，seq 从 0 连续分配。

| 表             | 主键、关键列及回收条件                                                                                                                                                                       |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sessions       | PK S。home_ref、rollout 文件身份/offset、当前 G、last_revision、last_acked_revision、header、capture_state、loss_interval；eval 会话还存 run_id。按 source、更新时间、ID 建 list 索引。      |
| records        | PK (S,G,seq)，有效 record_json、byte_length。追加只扩展尾部；替换/重排新建 G，让旧 revision 仍能按原样重放。                                                                                 |
| revisions      | PK (S,revision)，G、end_seq_exclusive、不可变 header、双摘要、mode/base_revision、创建时间、重试次数/下次时间、acked_at；索引待发时间。一个 revision 引用一个记录前缀，可重建完整 snapshot。 |
| spool          | PK event_id，hook_id、S、观察时间、受限路径和消费状态。索引待消费项；capture 或等效去重提交后删除。ready 与 DB 行重复时保留一份。                                                            |
| hooks          | PK (source_id,hook_id)，原生 event/key/sourcePath、所有权 marker、配置前后摘要、备份路径/原文件缺席标记、安装意图与阶段；每个 handler 单独记录信任与路径。                                   |
| skill_receipts | PK (connection,agent_id,epoch,request_id)，intent_sha256、响应、backup_id；提交后可跨重启重放。epoch 在同作用域成功回滚后推进，持久保存在独立 skill_epochs 表。                              |
| skill_backups  | PK backup_id，绑定 connection/agent/name、同卷目录、manifest、pre/post hash、原目录是否存在、事务阶段、restored_at。完成和补偿都以 manifest 与目录实况核验。                                 |

**落库。** 单写者在同一事务提交 records、revision、header、offset 和 spool 消费。崩溃前未提交的字节下次重读。首次 revision=1；内容、纳入同步的头部或可见性改变才加一。保持已返回 revision 不可变，连协议元数据摘要未覆盖的 skill_evidence 等业务字段也要检测变化；只变读取时间不分配新号。raw_path 默认省略，只有明确请求、raw_log 可见且配置允许时纳入；它参与 metadata_sha256，投影改变也必须经单写者分配版本。发送队列按 S 有序，各会话可并行。

**构造 delta。** 每次先以 filterSnapshotByVisibility 得到最终 records/header，再用协议的 computeSessionContentSha256 对**整个有效数组**做 JCS 域分隔摘要，用 computeSessionMetadataSha256 重算头部固定子集。只有已确认接收端基线、可见性相同、旧记录逐项为新记录前缀时才发 delta，base_revision 指向该确认版本；append_records 取后缀。纯 header 更新可发空后缀。可见性升降、替换前缀或缺少基线发 snapshot。禁止把旧 hash 与后缀 hash 拼接。按序保留每个已分配版本的重放材料。

**确认与恢复。** 接收端事务后给 stored/duplicate，源端再事务标 ack。丢 ack 用原版本、原载荷重发。网络错误、限流和暂时性 5xx 按指数退避加 jitter 并持久化下次时间；401/403 暂停该连接等待修复。revision_gap 以同一目标版本改发完整 snapshot，revision_conflict 隔离并比较双方摘要，禁止自动覆盖。同会话 stale_ignored/strict snapshot_stale 遇到已知较新确认版本可跳过被覆盖的旧投递；接收端声称本地未知的领先版本时暂停核对 source 身份。DeliveryStatus 报本地状态，sync 仅由平台填写。

**配额。** 建议 2 GB 取 2,000,000,000 B，14 天按最老未确认项的 UTC 年龄，任一触线即停止接纳新内容，继续投递。计入 ready、未消费 spool、被引用的记录/版本及其实际存储开销，预留 WAL、短期写入和 loss marker 的空间。入队前预检增量，shim 也须执行容量约束（固定总容量/槽数的 inbox，关闭采集标记可原子读）；daemon 停机或磁盘写满时重启通过 rollout 游标补扫，无法重放的区间显式报告。停采开始、恢复各写一次持久 UTC 边界，合并连续区间；不逐条保存被拒的正文。恢复后对受影响会话/域在下一版带 `{domain,reason:"not_captured",detail:{lost_from,lost_to}}`，有缺失的可观察域降 partial；本来无权限/未知的域保留相应 gap。纯传输积压不生成 gap。无法识别会话的丢失窗口先保存在来源级状态，重扫后归属并在 status 保留未归属诊断。

**保留。** 未 ack 一律保留。活动会话、待发 delta 基线、不可重放来源的记录保留；已结束、全 ack 且 source_replay=true 的会话只在验证可重读后才能释放无引用 G 的正文，长期保留 revision/header/count/双摘要和位置。恢复时先按冻结边界重算并核对；变化分配新 revision 发 snapshot，缺失则显式报错/gap。平台的 pin 持有自身不可变版本，与源端回收独立。v1 单会话 ≤50,000 条、records JSON ≤64 MiB、单 push ≤16 MiB；在宣布 revision 前按实际序列化大小预算。可追加流按多个真实前缀逐版交付；整包超 16 MiB 又不能合法拆成追加时保留本地、暴露 payload_too_large，双向部署可 pull。禁止对同号发送分片或静默截尾；仅 push 的大整包风险见待决策项。

## 4. Codex 归一化金样

每种输入在固定版本 fixture 中至少一次。右栏为有证据时调用的 AMSP builder；输入不足时写本地 omitted_items（版本、session/turn/item ID、类型、原因、数量），同一项可保留可表示的部分。诊断中不含 prompt、命令正文或文件内容。

| ThreadItem          | 输出、关联键或省略原因                                                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| userMessage         | 按 content 顺序 userText、imageUrlMessage、inlineData；仅处理已有 URL/数据，本地未附字节的图片记 missing_media。                              |
| hookPrompt          | 有可映射的 hook 点和名称时 hookEvent；只有注入文本时记 missing_hook_identity，不推断 stop 决策。                                              |
| agentMessage        | assistantText，保留原文与消息顺序。                                                                                                           |
| functionCallOutput  | 有原调用 ID、可判定终态和输出时 toolCallOutput；与聚合 item 内相同结果去重，无法关联记 missing_call_id。                                      |
| plan                | omitted: no_plan_payload，避免当成用户指令或工具执行。                                                                                        |
| reasoning           | 对可见 reasoning 文本用 thinkingMessage，只有不透明引用时记 opaque_reasoning。                                                                |
| commandExecution    | toolCall(命令、cwd 等已报告参数)；已结束且有输出证据时用相同 ID 发 toolCallOutput，按退出状态映射。                                           |
| fileChange          | toolCall(已知 changes)，完成/失败的改动报告作同 ID 的结果；没有 diff 时不构造 diff。                                                          |
| mcpToolCall         | toolCall(服务器、工具、参数)，结果/错误为 toolCallOutput。                                                                                    |
| dynamicToolCall     | 以实际工具名、参数、item/call ID 发 toolCall，已报告的返回内容与状态发 toolCallOutput。                                                       |
| collabAgentToolCall | toolCall，已知结果可发 output。只对明确新建的直接子 thread 发 subagentEvent 和 ChildRef，普通通信不创建亲子关系。                             |
| subAgentActivity    | 已确认的直接子会话发 subagentEvent（与同一创建事件去重）；只有活动状态则记 missing_child_relation。                                           |
| webSearch           | toolCall(实际 query/action)，报告了结果与终态才发 output。                                                                                    |
| imageView           | toolCall(来源标识)，有结果及状态才发 output；不跟随任意本机路径。                                                                             |
| sleep               | omitted: no_sleep_payload，不虚增工具数。                                                                                                     |
| imageGeneration     | toolCall(已知输入)，可用的生成结果用同 ID 输出，图片遵守体积限制。                                                                            |
| enteredReviewMode   | omitted: no_review_mode_payload，保留本地进入标记。                                                                                           |
| exitedReviewMode    | omitted: no_review_mode_payload，保留本地退出标记。                                                                                           |
| contextCompaction   | 按来源已知边界分别用 compactionBegin/End。begin 需 reason/mode/context/turns，end 需 reason/mode/status；裸标记记 missing_compaction_fields。 |

固定顺序与时间的同一 fixture 经两次 capture 必须得到同一摘要。未知未来类型记 unknown_item_type；不扩展 AMSP 枚举。messages/tool_calls 按能读到的范围声明，tool 回传缺失影响覆盖度时另记对应域 gap。token_count 用同一 session 的累计值及最后一次增量，忽略重复快照，不跨 turn 相加累计值；取不到所需计数则省略相应记录。skill_usage 默认 unknown，asset_scan 仅说明 installed，shell_read 只给 heuristic/partial，无证据省略 active_skills。subagents 只列直接 ChildRef；跨 source 标 readable=false、reason=cross_source，遍历按 (source_id,session_id) 去重、深度默认 8，评测汇总同一会话 token 只计一次。raw_log 依据读取权限。五域 gap 遵循协议；保留最小 session_meta 和实际结构事件，排除 partial_*、展开的 origin 子记录与内部索引。

## 5. 控制接口、信任与配置恢复

以下均相对 `/api/rsi/v1`。命名、scope、四态、备份、dry_run 以及默认保留缓冲来自 PRFC。下表的集合包装、事件粒度、输入文件形状属于需要冻结的 v1 细节。建议一个 hook_id 对应一个原生 handler，CLI 默认分别为 Stop 和 SessionEnd 调 install，两项可独立重试；同一路径的不同 handler 有不同的 current_hash。

| 方法与 scope                                            | 请求                                                                                                                                                            | 成功响应与重试行为                                                                                                                                                                                                         |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| hooks.install · POST /hooks · hooks:manage              | `{hook_id:string,event:"Stop"\|"SessionEnd",delivery:{mode:"local_buffer"\|"native_log"},dry_run?:boolean}`；ID 为限长安全标识，handler 命令由 Adapter 固定生成 | 建议 `{changed:boolean, dry_run:boolean, hook:HookStatus, changes:string[]}`。dry_run 返回当前观测和脱敏的拟变更字段，不创建备份或状态。重试相同 ID/意图为 no-op，参数冲突报 invalid_request。新装成功可为 pending_trust。 |
| hooks.status · GET /hooks/status · hooks:read           | 可选 query hook_id；空查询列出本来源管理的条目                                                                                                                  | 建议 `{hooks:HookStatus[]}`。按 hook_id 查未知 ID 报 hook_not_found。历史已卸载 ID 可查到 not_installed。                                                                                                                  |
| hooks.uninstall · DELETE /hooks/:hook_id · hooks:manage | 可选 JSON `{purge_buffer?:boolean}`，默认 false                                                                                                                 | 建议 `{hook_id,removed:boolean,purged_count:number}`。重复已完成的删除回 removed=false；首次显式清空只移除该 ID 独占的未处理通知并记损失，不动其他 Hook、共享 revision、receipt 或 backup。                                |
| eval.run · POST /eval/run · eval:run                    | `{case_id:string,prompt:string,workspace_files?:SkillBundleFile[],candidate_skills?:SkillBundle[],timeout_s?:number}`                                           | `{status:"completed"\|"failed"\|"timeout",session_id:string,duration_ms:number,cost_usd?:number}`。每次 POST 是一次新运行；只在真实计费可查时返回成本。                                                                    |

所有请求拒绝显式非 v1 版本与无效参数；认证失败 401，role/scope 不匹配 403，能力关闭 501。使用协议 errors.ts 的错误状态、retryable 和 repair_hint。分配的 hook_id 不接受客户端传入任意命令、路径或出站地址。M2 建议仅实现 local_buffer；native_log 请求返回 400 invalid_request，尤其在 source_replay=false 时强制 local_buffer。现有 HarnessCapabilities 没有 delivery_modes 字段，先通过契约说明支持值。

**安装与备份。** 独占目标配置的写操作，保存 hooks.json 原字节、摘要及权限（原文件不存在则记 absent）。先持久化备份与 intent；重新核对文件身份及摘要才把同目录临时文件原子换入。保留未知字段及其他 handler，永不重排；用精确 argv marker `--hook-id <id>`、期望可执行文件与所在事件匹配归属，Windows 生成正确引用的 commandWindows。完成后重读并记录 sourcePath/key 和安装后摘要。若进程崩溃，按磁盘前/后摘要恢复事务；若用户同时修改则重新读取合并，有歧义报错并保留备份。损坏 JSON 报 hook_config_corrupted，目录不可写报 hook_write_denied。安装路径与备份路径均通过 HookStatus 返回。

| 观察                                                                      | HookStatus.status / trust_status / action_required                                                                    |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 无配置且无未完成安装意图                                                  | not_installed / unknown。installed_paths=[]，current_hash 按必填 string 约定取空串表示无 handler，trusted_hash 省略。 |
| 配置里有 marker，原生命令匹配，尚未被信任或被改动                         | pending_trust / untrusted 或 modified / trust_hook。提示到实际 TUI 输入 /hooks。                                      |
| 原生 enabled、无错误，key 对应当前命令且可信                              | active / trusted；受管规则须原生确认为 managed 且无哈希冲突，is_managed=true。                                        |
| 无法解析、命令不可执行、条目被禁用、marker 歧义，或持久意图与磁盘无法对齐 | broken，保留能观测到的原生 trust_status，否则 unknown；action_required 指向修复配置或重新安装。                       |

查询 `hooks/list` 取 key、sourcePath、currentHash、trustStatus、enabled、errors，按 sourcePath 与 event 验证对应关系。只读解析 config.toml 中 `[hooks.state.'<path>:<event>:<i>:<j>']` 的 trusted_hash；命令变化、索引位移或不相等均待重新信任。缓存的 RPC 信任态与新配置矛盾时用独立短命 app-server 复查，仍矛盾就保守报告；绝不代用户写 trusted_hash。DeliveryStatus 的 pending_count/buffer_bytes 使用同一来源队列的总计。revision/last_acked 只在同一会话内有序，建议取最近一次 capture 会话的一对值（尚无会话时 source_revision=0、无 last_acked），status CLI 同时列该会话 ID。跨会话读法须由协议负责人确认。

**卸载与恢复。** 仅当当前字节等于该次安装的后摘要且恢复不会移除其他安装时整文件还原；原本 absent 则撤去仅由本次创建的文件。否则针对最新文件精准摘除该 handler，保留其余条目及用户修改；同样执行重读和摘要比较。marker 已被人为改变时进 broken 并给备份位置，不能猜测所有权。脱机/重启不影响已入队的投递。显式 purge 的作用域和计数见上表；若要清空来源级共享队列，须独立确定数据治理接口。

## 6. eval 与 Skill 写入

**运行步骤。** 请求通过 scope/能力/大小校验后，按随机 run_id 建立私有 `state/eval/<run_id>/{home,work,tmp}`。case_id 不用作路径。先验证全部 workspace_files 的 rel_path、编码、解码大小和规范化后唯一性（Windows 大小写、设备名、ADS、反斜杠、绝对路径、点段、符号链接/junction）；只在空 work 根内写普通文件。每个候选包用 validateAndDecodeSkillBundle 验证名称、frontmatter、路径、总量与摘要，拒绝重复包名；写 home/skills/<name>，校验通过才启动。baseline 和 candidate 各有全新运行目录。

环境按白名单构造，HOME、USERPROFILE、CODEX_HOME、TEMP 全指隔离根，仅按需复制 auth/config 的不透明字节，日志、错误和模型输入均不含凭据、评分细则或盲测答案。默认忽略用户配置。直接 spawn 解析出的可信可执行文件，stdin 传 prompt，流式读 `exec --json`，不给 shell 拼接用户参数。临时 cwd 与 -C 只能选择工作目录；Windows M1 用 danger-full-access 的方式没有建立文件访问隔离。M2 在目标系统须验证子进程读写范围；受限沙箱不可用时仅在可丢弃的隔离 OS 账户/VM runner 启用，否则 /info 宣告 eval.run=false。

建议默认 600 秒、上限 1800 秒；整数越界在创建目录前拒绝。收到 thread.started 立即持久化 `session_id → run_id/home_ref/work` 到 sessions；成功、非零退出和超时均先回收整个进程树（Windows Job Object 或对本次 PID 的树终止，POSIX 进程组），等 close、刷出最后完整行并尝试 capture。仅真实可检索的 session 才返回上述三态；未产生 thread 或轨迹始终不可读时返回 phase=eval 的 source_unavailable/session_unreadable 信封，禁止生成替代 ID。重启后用索引选 eval home 做 traces.pull；已物化完整快照后尽快清理工作区和凭据。回收 eval home 前将仅需重放的 transcript 置于受控归档并更新索引，或保留持久快照直到约定的保留期。fixture 要覆盖 timeout 后子进程数归零、close 与 timer 同时触发只结算一次。

**线上 Skill。** 可写目录由绑定配置解析为 CODEX_HOME/skills，调用者不能传根目录。skills.pull 只打包普通文件，按协议限额计算摘要；安装/回滚的 staging、停车目录和 backup 放在同卷私有目录，避开 skills 枚举。写回沿用 L2 五步顺序：

1. 校验 mode=merge、单个包、backup_before_write=true、stage 和 bundle 摘要。
2. 调 verifyVerificationProof 做八步校验，绑定本机 source/agent、候选包和 baseline；失败回 verification_gate_failed，dry_run 也须通过。
3. 锁定同一物理目标 Skill，按 connection/agent/epoch/request_id 查 receipt，复用 L2 的 intent 摘要；同 key 异意图回 request_id_conflict，已应用重试返回原备份信息。正确处理磁盘已是候选的 already_applied。
4. 锁内重读当前树并核对 base_hashes（新增为 absent），冲突回 skill_conflict_detected。dry_run 只返回 diff 和拟应用集合。
5. 写 staging，持久化含前后摘要的 prepared manifest，原目录 rename 到备份、staging rename 就位，读回磁盘摘要，再事务提交 backup 与 receipt。rollback 检查 backup 归属及 expected_current_hashes，先把现目录停放再恢复旧目录；新增包回滚后消失。成功后推进 epoch，重复回滚返回 already_restored。故障注入覆盖每个 rename 和 DB 提交间隙；重启按 journal 与文件摘要完成或逆转，遇外部修改停止并返回可修复错误。trust_state 表示 Skill 的生效证据，需人工批准时返回 pending_trust。

## 7. 原生 Penguin 四条路由

`packages/server/src/rsi/routes.ts` 已有 POST /hooks、GET /hooks/status、DELETE /hooks/:hook_id、POST /eval/run。保留其 requireRsiAuth middleware 与 phase=hook/eval，认证通过后一律 501 unsupported_capability；未知路径仍走 404。原生 /info 强制反映实际处理能力（hooks.install=false、events=[]、eval.run=false）；现有 infoOf 直接投影已存 source.capabilities，默认值无法约束早先写入或显式开启的行。建议只对原生 Penguin 来源裁剪这两组字段，无须迁移已有行；远端 Codex 的声明按其驱动返回。测试用显式为 true 的原生 source 验证发现与调用一致。四个原生 handler 均不派发到远程 Adapter。

## 8. PR 切分与验收

单人预算 **22–30 个工程日**（约 4.5–6 周，Phase 0 另计）；每层依赖上一层，分支从当前 M1 基线叠加。每层各自能运行，有真实环境依赖的结果另存脱敏记录。

| PR                   | 文件级范围                                                                                                                 | 合并门槛                                                                                             | 工程日 |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------ |
| 1 · 契约与来源机队列 | protocol/src/types.ts（index.ts 已 type export *）；新包 package/cli/config/http、state/db、queue、codex/rollout；根锁文件 | 真实 rollout 能 list/pull/push，重启、离线、两路同时读与 2 GB/14 天边界过测                          | 5–7    |
| 2 · Codex 历史读取   | codex/app-server、normalize，扩展 rollout；normalize 金样                                                                  | 19 类逐项产出记录或省略原因，按 ID 读 exec，会话元数据与 token 对齐；验证 4 MiB 分界及两路径的等价性 | 4–6    |
| 3 · Hook 与通知      | codex/hooks、shim，queue 接 spool，http 三个 hooks 入口                                                                    | 幂等安装/恢复、真实 TUI 信任路径与通知拓扑分别取证，失败时可重放                                     | 3–4    |
| 4 · 隔离评测与写回   | codex/eval、skills，state 的 journal/receipt 与 http/eval；server/src/rsi/routes.ts 与 test/rsi-native-adapter.test.ts     | 崩溃点恢复、超时清树、按 ID 重拉、Proof 与回滚，原生 401/403/501                                     | 6–8    |
| 5 · 对接验证         | 新增 packages/server/scripts/verify-rsi-adapter-codex.ts，沿用 M1 平台与 grader fixture；补包级运行说明和相应变更记录      | 脚本驱动真实 Adapter 与平台，逐项给出下列六场景证据与未通过项                                        | 4–5    |

### 自动测试矩阵

| 边界         | 输入与故障注入                                                                                                   | 可观察断言                                                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 队列/事务    | 断网重启、确认丢失、并发 pull/push、到达字节或年龄上限、恢复时磁盘仍满                                           | revision 单调、重发字节相同、未 ack 无损、一次连续停采区间、恢复后 gap 留存           |
| 读取与归一化 | 空 thread/list、迟到半行、坏行、轮转、压缩、RPC 断流/分页、正好及超过 50k、16/64 MiB 边界                        | 顺序可复现、游标不跳、摘要可复算、超限显式可见；19 类包含字段缺失及一个未来类型       |
| 协议与平台   | 两种摘要分别篡改、非前缀变化、可见性变更、pin、仅出站首次连接                                                    | M1 接收端三分支及错误码正确，能力不能借 ingest 扩权，恢复发送完整版本                 |
| Hook         | 配置缺席/损坏、用户条目、修改命令、索引位移、部分安装、写入中断、满盘、带空格路径、并发 shim                     | 原配置可恢复，用户编辑保留，四态可辨，shim 无 stdout，损失有边界                      |
| eval/Skill   | 越界路径与重解析点、半包、重复名、无 thread ID、超时、有/无 candidate、同 key 不同请求、备份交换失败、重启后回滚 | 不向真实 home 写入、无子进程/凭据残留、无伪 session、同一请求不重复上线、旧版本可恢复 |
| HTTP         | cookie/缺 token、错 role/scope/agent、禁用能力、非 v1、过大 body、scope 完整但原生能力 false                     | 401/403/501/400/413 及结构化信封；四路由与未知路由 404 分别断言                       |

测试落点见第 1 节。涉及协议导出先 `pnpm build`、`pnpm typecheck`；执行 `pnpm --filter @prismshadow/rsi-protocol test`、`pnpm --filter @prismshadow/penguin-rsi-adapter test` 和 `pnpm --filter @prismshadow/penguin-server exec vitest run test/rsi-native-adapter.test.ts test/rsi-ingest.test.ts`。改锁文件验证 frozen install，PR 执行 `pnpm format:check`（Prettier）、`pnpm lint`（oxlint）。快测用临时 SQLite/目录、固定时间和边缘 RPC fixture；真机单列，所有进程和 RPC 设 deadline，finally 关闭，核对临时进程和文件归属。

### PRFC 六场景签收单

| 场景                  | 执行与签收证据                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 · 发现与按 ID 纯读  | 隔离 home 生成 exec 会话，记真实 ID；列出后按 ID pull 两次，比较记录及双摘要，检查宿主配置未被修改。再用空 thread/list fixture 检查枚举兜底。                                                                                                                                                                                                                                     |
| 2 · B1 通知与 B2 信任 | B1 记录 RPC 通知方法、发起/观察客户端和会话归属，断开后 watcher 补全。B2 在真实 TUI 操作 /hooks，跟踪未信任→受信→改动→重新信任，核对 shim 到 spool 到 revision；将两份原始证据单独签收。                                                                                                                                                                                          |
| 3 · 仲裁与 pin        | v1 入库并 pin，重复发送 duplicate；同号异摘要 409 revision_conflict；送 v2 后重放 v1 得 stale_ignored，strict 得 409 snapshot_stale；错 base 得 409 revision_gap，整包恢复。在 Project revisions/:rev 读回冻结 v1，删除被 pin 的旧版应得 409 revision_pinned。                                                                                                                    |
| 4 · 缺口与子会话      | 同时导入父、子和不可读 ChildRef，覆盖已知为空、partial、unknown、跨源与循环引用。比较去重前后 session ID 和 token 分母；未知字段省略、gap 带域与原因，分母不含不可观测样本。                                                                                                                                                                                                      |
| 5 · 写回与回滚        | 用 skills.pull 得到 review-helper 基线；无效 Proof 和外部修改分别触发拒绝；有效单包上线并重启，同键重放不产生第二份备份；rollback 后逐文件对比基线、重试同一 backup，并核对 trust_state。                                                                                                                                                                                         |
| 6 · 评测与 Proof      | 隔离工作区预置失败 TypeScript 测试、合成 review-helper；先冻结 3 dev + 3 held-out + 2 negative 与阈值。v0/v1 各 8 案 × 至少 2 次（合计至少 32 次），通过 eval.run 获取真 ID 后 pull。以同一 benchmark_content_sha256、对称 runs、可见域覆盖与计分板重算 evaluation_id/proof_sha256，交给真实 skills.push 校验。不以模型分数必然改善作为标准；闸门拒绝和获准写回分别保留测试证据。 |

## 9. 需要拍板的事项

| 决策               | 推荐选项与后果                                                                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 包发布与绑定       | M2 私有 workspace 包，agent_id 默认 codex，允许显式绑定；上线前用实际安装包从空目录启动验证。                                                                                          |
| Hook wire 格式     | 冻结单 handler 单 ID、status 集合响应、local_buffer、定向 purge 及未安装 hash 的表示；如需跨会话 delivery 精确归属，优先在兼容扩展中增加 session_id，而非自行比较不同会话的 revision。 |
| Windows eval 隔离  | 有已验证的受限 runner 才声明 eval.run=true。无此环境优先使用隔离 VM 做真机验收。                                                                                                       |
| 缓冲与超大整包     | 采用十进制 2 GB、14 天停采和已确认可重放后回收。仅 push 遇到不可拆的超 16 MiB 整包时保留本地并报错；如要求跨机自动恢复此类整包，需要另订传输扩展。                                     |
| 实时通知与读取阈值 | 推荐 watcher 常开，shared daemon 发现默认关闭，管理员显式指定 socket 才启用；全量读软阈值默认 4 MiB 且可配置。                                                                         |

本工单的验收命令与六个场景留给实施阶段执行。Phase 0 实测详见随附 spike 报告。
