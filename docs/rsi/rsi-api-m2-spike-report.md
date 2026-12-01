# PRFC-0028 · M2 Phase 0 实测报告

**Go：可以开始 Codex Adapter 的三个采集入口和持久队列。No-Go：不能把 Hook 或 daemon 通知设为必达通道，也不能据此签收 M2 的六个集成场景。** 临时 TUI 与 daemon 目录的递归清理受到执行策略拦截，目录保留；实验未复制真实 auth/config。Windows 11，Codex CLI 0.172.0，2026-12-01。

1. 两次独立的真实 TUI 会话都在 `/hooks` 内完成信任，四个成功 turn 收到四次 Stop，两次正常退出收到两次 SessionEnd。第二次退出从提交 `/exit` 到 shim 刷盘为 **295 ms**，三个事件都能立即打开对应的 transcript。
2. 同一 managed daemon 的 A、B 两条 proxy 连接互收对方的 `thread/started`，B 用 A 通知里的 ID 读回同一 thread。该结果支持发现会话；断线补收仍由 watcher 承担。
3. 合成 50,001 行 rollout，真实全量 RPC 后三轮中位 **348.54 ms**，从游标解析新增 100 行 **0.53 ms**。首次读取与续读的工作量不同；建议有可信游标就续读，无游标且文件达到 4 MiB 时优先分页。

实施工单与需要拍板的参数见 [M2 提案](rsi-api-m2-proposal.md)。

## Spike 1 · TUI 信任、触发与退出预算

**问题。** 在 Windows 上，真实 TUI 能否在同一进程中信任新装 command hook，随后在每个成功 turn 和主会话退出时运行它？stdin 给出的 rollout 是否已经可读？

**方法。** Python 3.14 + pywinpty 驱动原生 codex.exe 的 ConPTY，pyte 读取终端画面。每个正式轮使用新的临时 HOME/USERPROFILE、CODEX_HOME、LOCALAPPDATA、APPDATA 与空工作区。Responses provider 是回环 HTTP fixture，每个请求返回固定文本 OK，未使用账户、真实 auth/config、计费模型或信任绕过参数。真实组件包括 TUI、turn 生命周期、原生信任 UI、command 派发、磁盘 rollout。fixture 不自行调用 shim。一次失败的预跑因 SSE 的 usage 缺少 total_tokens 导致 turn 未成功，从成功 turn 分母中排除。

**复现操作。** 在工作树启动命令，各路径使用本轮临时目录的绝对路径；给驱动设每个画面 30 秒、每轮 Stop 35 秒的截止时间，finally 关闭 PTY、回环服务及本次进程树。

1. 在临时 CODEX_HOME 创建 config.toml，启用 `[features] hooks=true`；设置 `model="gpt-5.4"`、`model_provider="fixture"`，在 `[model_providers.fixture]` 指定 name、`wire_api="responses"` 和测试服务的 `base_url="http://127.0.0.1:<port>/v1"`。服务对 POST 返回 text/event-stream，按序发送 response.created、response.output_item.added、response.output_text.delta、response.output_item.done、response.completed。message role 为 assistant、文本 OK，完成帧含 output 及 usage(input_tokens=5, output_tokens=1, total_tokens=6)。
2. 临时 hooks.json 安装下列配置。两个 CMD 均用 `subprocess.list2cmdline([sys.executable, shim_path])` 生成绝对命令。shim 用 `json.load(sys.stdin)` 接收一次对象，记录开始时刻，打开 transcript_path 读取首行 JSON，写出事件 JSONL 后 flush/fsync，另记完成时刻，空 stdout、exit 0。所有文件只写到临时目录。
3. 运行 `codex.exe --no-daemon --no-alt-screen -C <temp-work>`。首次启动在 hooks 提示中选 Continue without trusting；关闭 Windows sandbox 设置提示。输入 `/hooks`，确认画面含 `2 hooks need review`，按 `t`（trust all），确认 `enter details` 后 Esc 返回。提交两条 prompt，各等到 Stop 落盘再提交下一条，最后提交 `/exit`。第一次默认 daemon 启动碰到临时 socket 路径超过 SUN_LEN，正式轮以 --no-daemon 隔离 TUI 验证。
4. 复核两个 Stop 具有相同 session_id、不同 turn_id；SessionEnd 与二者同 session。临时 config 生成 `<hooks.json>:stop:0:0`、`<hooks.json>:session_end:0:0` 两个信任键。驱动正常结束，首轮临时 home 的 daemon stop 返回 `status=notRunning`，按实验路径复查无匹配的 Codex/Python/ConPTY 进程。

```json
{
  "hooks": {
    "Stop": [
      {
        "hooks": [
          { "type": "command", "command": "<CMD>", "commandWindows": "<CMD>", "timeout": 3 }
        ]
      }
    ],
    "SessionEnd": [
      {
        "hooks": [
          { "type": "command", "command": "<CMD>", "commandWindows": "<CMD>", "timeout": 3 }
        ]
      }
    ]
  }
}
```

**脱敏 stdin（第二次正式轮）。** T1、T2、S、W、P 替换实际 ID 和绝对路径。两个 Stop 的键相同。SessionEnd 样本没有 turn_id、model 或 permission_mode。应用方应按事件解析。

```jsonl
{"session_id":"S","turn_id":"T1","transcript_path":"P","cwd":"W","hook_event_name":"Stop","model":"gpt-5.4","permission_mode":"default","stop_hook_active":false,"last_assistant_message":"OK"}
{"session_id":"S","turn_id":"T2","transcript_path":"P","cwd":"W","hook_event_name":"Stop","model":"gpt-5.4","permission_mode":"default","stop_hook_active":false,"last_assistant_message":"OK"}
{"session_id":"S","transcript_path":"P","cwd":"W","hook_event_name":"SessionEnd","reason":"other"}
```

| 会话 / 事件    | stdin 指定文件字节 | shim 开始到 flush/fsync 后打点（ms） | 提交退出到刷盘（ms） |
| -------------- | -----------------: | -----------------------------------: | -------------------: |
| A / Stop T1    |             54,180 |                                22.25 |                    — |
| A / Stop T2    |             63,591 |                                20.48 |                    — |
| A / SessionEnd |             63,924 |                                53.65 |               348.45 |
| B / Stop T1    |             54,181 |                                19.42 |                    — |
| B / Stop T2    |             63,591 |                                23.21 |                    — |
| B / SessionEnd |             63,924 |                                22.84 |               294.94 |

A 检查了文件存在及长度；B 在三个回调内均打开文件并解码出 `session_meta` 首行。两次 `/exit` 的 Enter 写入前记录时间，均在 0.96 秒内观测到 TUI 退出；退出观测包含驱动的按键等待及轮询误差。shim 内部区间从 Python 解释器开始执行脚本计至 fsync 之后，不含解释器启动。本次证明正常退出时能在 1 秒内落盘，无高负载、异常终止、子线程或慢盘时限保证。Go：将 Stop / SessionEnd 用作低延迟通知，shim 只提交轻量本地事件；保留 watcher 及持久游标。

## Spike 2 · 共享 daemon 的跨客户端通知

**Go（可选实时发现），No-Go（唯一采集路径）。** Windows 上的 Codex CLI、managed daemon 和 app-server 均为 0.172.0。两条独立 proxy 连接共享一个 daemon 时，来自另一客户端的 `thread/started` 可以直接提供按 ID 读取的入口。

1. A 创建 X，A、B 均收到 X 的 `thread/started`，两端观测时间相差 1 ms。
2. B 创建 Y，A、B 在同一毫秒观测到 Y 的 `thread/started`。两端均已初始化，均未显式订阅或 resume 对方的 thread。
3. B 用 X 调用 `thread/read`，响应中的 `thread.id === X`。本次用 `includeTurns:false` 验证身份，未发送模型请求。

### 问题与复现

问题是一个旁观客户端能否发现同一 daemon 上其他客户端新建的 thread。实验在指定工作树启动命令，thread 的 cwd 指向空的临时工作区。实验 HOME、USERPROFILE、CODEX_HOME、APPDATA、LOCALAPPDATA、XDG_RUNTIME_DIR 全部指向本轮临时树；未复制 auth/config。临时 daemon 返回的 managedCodexPath 和 socketPath 均位于临时 CODEX_HOME 下。

| 顺序 | 命令或操作                                                                                                                                                                                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | 隔离环境后执行 `codex app-server daemon start`，从返回 JSON 取 `socketPath`。                                                                                                                                                                                      |
| 2    | 为 A、B 分别执行 `codex app-server proxy --sock <socketPath>`。每个 proxy 对应一个只绑定 127.0.0.1 随机端口的 TCP 中继，TCP 输入接 proxy stdin，proxy stdout 接 TCP 输出。                                                                                         |
| 3    | 两个 Node WebSocket 客户端分别连接自己的中继，握手后每帧发一个 JSON 对象。依次发 `{"id":1,"method":"initialize","params":{"clientInfo":{"name":"rsi-A","version":"0"},"capabilities":{"experimentalApi":true}}}`（B 替换 name），再发 `{"method":"initialized"}`。 |
| 4    | A 先发 `thread/start`，参数为临时 cwd、`approvalPolicy:"never"`、`sandbox:"read-only"`。记录返回 ID 和双方通知；间隔 1.8 秒后换 B 发相同请求，再等 1.8 秒。                                                                                                        |
| 5    | B 发 `{"id":3,"method":"thread/read","params":{"threadId":"<X>","includeTurns":false}}`，核对返回 ID。关闭中继连接和监听器，结束两个 proxy，在 finally 中对同一临时 HOME 执行 `codex app-server daemon stop`。                                                     |

### 原始证据与耗时

下列时间为同一 Node 驱动从启动起的相对毫秒值，X、Y 替代随机 thread ID。时间包含本机中继和事件循环调度；样本为每方向一次。

```text
 1222 start exit=0  {"status":"started","backend":"pid",...}
 1608 A ws open
 1660 B ws open
 1671 A initialize OK
 1674 B initialize OK
 1923 A thread/start OK
 1923 A thread/started X
 1924 B thread/started X
 3861 A thread/started Y
 3861 B thread/start OK
 3861 B thread/started Y
 5668 B thread/read OK
 5668 sameID true
 9087 stop exit=0  {"status":"stopped","backend":"pid",...}
```

首轮 `daemon start` 的 5 秒期限先于命令返回；该轮 finally 中的 stop 成功（376 ms）。改用较短临时路径和 20 秒期限后启动成功。直接向 proxy stdin 写 NDJSON 的对照轮中，A 的 initialize 在 6 秒截止时仍无响应；同一临时 HOME 上换用 WebSocket 握手和帧后 A、B 都成功。实现时要区分 `app-server（默认 stdio）` 与 `app-server proxy` 的传输层。

正式轮 start/stop 各限 20 秒，握手和每个 RPC 各限 6 秒。stop 返回后主 daemon 和两个 proxy PID 均已退出，另一个由 daemon 启动、可执行文件位于临时 managed 包下的进程仍在；核对路径后单独结束该 PID，3 秒内确认退出。对照轮同样处理。最后按两棵临时树的可执行路径核查，匹配的 codex.exe 数为 0。临时目录的递归删除被执行策略拦截，目录仍保留。

### M2 采用边界

B1 可将 `thread/started.params.thread.id` 投入按 ID 读取队列。来自 watcher 的相同 ID 进入同一队列，由单写者对规范化内容去重。代理只在明确连接到该共享 daemon 时启用；普通 TUI、独立 exec、断线窗口继续由 rollout watcher 发现。收到 started 仅表示 thread 已创建，不能据此判定 turn 完成。

此次覆盖另一 app-server 客户端创建 thread 的分支。未实测 TUI 连接相同 daemon、逐 turn/item 通知的跨客户端分发、历史通知重放、断线重连和多平台行为。M2 如需承诺其中任一项，应先把对应生产端和事件加入验收。

## Spike 3 · 大 rollout 读取阈值

**Go：M2 可以实现按大小切换的读取策略。建议先用 4 MiB 作为重复全量读取的软上限，允许配置。** 对已定位且持续追加的本地 rollout，无论大小，只要有可信游标，就从游标继续。首次按 ID 导入仍需完整历史。

1. Codex CLI 0.172.0 的真实 stdio `thread/read(includeTurns=true)` 成功读取 50,001 行合成数据。响应为 9,730,264 字节，逐个核对了 12,500 个 turn 中全部 25,000 个消息项的类型、顺序和文本。
2. 在同一已初始化进程里，10,001 行（2.09 MiB）的四次全量 RPC 用时 70–83 ms，20,001 行（4.19 MiB）升到 127–155 ms。以**每次读取约 100 ms** 为暂定后台调度预算，4 MiB 是可供试用的切换点。100 ms 属于提案参数。
3. 50,001 行（10.48 MiB）组的后三次中位数为：全量 RPC **348.54 ms**，从头解析 rollout **151.79 ms**，从游标解析末尾 100 行 **0.53 ms**。第三项只读取 22,025 字节，收益来自复用已消费的前缀。

### 问题与方法

要决定 watcher 每次唤醒后是否值得重读整个 thread，还需区分首次导入和断点续读的成本。主机为 Windows 11 build 28000，客户端为 CPython 3.14.5，服务端为 codex-cli 0.172.0。使用同一台机器上的本地文件、匿名临时 HOME 和临时工作区，无模型调用，无 auth/config 拷贝。

每个文件含一条 `session_meta`，每个 turn 依次含 `task_started`、`user_message`、`agent_message`、`task_complete` 四条 event。文本包含序号，助手消息另加 256 个 ASCII 字符。生成器记录最后 25 个 turn 之前的字节偏移。数据全部预写完毕，模拟 watcher 已持久化游标后收到 100 条新增记录。没有读取用户的会话文件。

每档用独立 session ID，按文件从小到大的顺序各测四次。每次依次执行以下三个操作，用单调时钟计时：

- 全量 RPC：按 ID 写入 NDJSON 请求，到读完匹配响应并在客户端完成 JSON 解码。服务端负责重建 turn。校验响应内容的时间在计时区间外。
- rollout 全扫：打开文件，从零逐行 JSON 解码并统计 event，关闭文件。每次校验数量。
- rollout 续读：重新打开同一文件，seek 至记录边界，逐行 JSON 解码到 EOF，校验恰好 100 个 event，关闭文件。

RPC 初始化及 fixture 生成均在计时区间外。生成文件后未清 OS 页缓存，第一轮代表该 ID 的第一次请求。两个文件读数均未包含从 event 重建 ThreadItem 的开销，三列也都未包含 AMSP 归一化、SQLite 提交、摘要重算与网络推送。

### 原始证据

每格按执行顺序保留四次耗时，单位 ms。响应长度包含 NDJSON 行终止符。所有组的 ID、turn 数、消息内容及文件记录数断言均通过，脚本退出码 0。

| rollout 行数 | 文件 / RPC 响应 / 游标后字节 | 全量 RPC                       | rollout 全扫                   | rollout 续读           |
| -----------: | ---------------------------: | ------------------------------ | ------------------------------ | ---------------------- |
|        1,001 |      219354 / 194011 / 21925 | 9.48, 9.80, 8.67, 8.82         | 3.10, 4.13, 4.13, 3.90         | 0.40, 0.54, 0.36, 0.49 |
|       10,001 |    2195604 / 1940262 / 21975 | 79.02, 71.34, 82.17, 70.39     | 34.99, 37.11, 35.22, 35.43     | 0.56, 0.54, 0.28, 0.52 |
|       20,001 |    4393104 / 3882764 / 21975 | 143.79, 140.22, 127.66, 154.92 | 61.88, 72.82, 71.30, 73.97     | 0.49, 0.51, 0.52, 0.51 |
|       40,001 |    8788104 / 7777764 / 21975 | 295.98, 283.67, 250.85, 267.98 | 151.78, 139.42, 128.98, 135.64 | 0.55, 0.55, 0.52, 0.55 |
|       50,001 |   10990604 / 9730264 / 22025 | 380.89, 358.70, 263.45, 348.54 | 174.95, 151.79, 131.60, 167.02 | 0.33, 0.49, 0.68, 0.53 |

一次较早的三档试跑中，50,001 行全量 RPC 为 234–258 ms。运行间有波动，以上样本量仅用于选初值。

### 复现

在该工作树根目录的 PowerShell 执行，使用 Windows Python 3.10+ 和 npm 安装的 x64 原生 Codex：

```powershell
$shim = (Get-Command codex.ps1).Source
$exe = (Get-Item "$(Split-Path $shim)/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe").FullName
python -B docs/rsi/rsi-m2-bench.py $exe
```

父进程创建临时目录，为子进程单独设置 HOME、USERPROFILE、CODEX_HOME、APPDATA、LOCALAPPDATA、TEMP 和 TMP。Worker 挂起启动，加入 Windows Job Object 后恢复执行，整个 worker 含所有读操作限时 120 秒。结束时关闭 app-server stdin 并等待退出，超时则杀进程，父进程在 finally 终止该 Job 下的进程树。临时目录随上下文退出清理。实验仅启动 stdio 服务。

### Adapter 实施与验收边界

- **有效游标**：走增量，与文件大小无关。在持久化记录的同一事务中推进到最后一条完整换行记录。文件替换、截断或游标边界校验失败时重新导入。尾部半行留给下次读取。
- **无游标或需要重建**：已知本地文件小于 4 MiB 时，按 ID 使用全量 RPC。文件达到 4 MiB 时，按 ID 优先分页获取规范 turn；需要从 transcript 恢复时，从零流式解析至同一边界并建立游标。仅知道 ID 时先定位文件或直接分页。在线路切换处以稳定源标识去重。
- **待拍板**：建议接受 4 MiB 可配置软上限，观察生产形状后再调。仅需文件大小即可判断，无需为选择路径先扫描行数。适用前提是增量解析器能保留与全量路径一致的记录语义。
- **未验证范围**：此次只测消息型 turn，未覆盖长工具输出、19 种 ThreadItem 混合、正在写入的半行、文件轮转、冷盘、并发和内存峰值。分页、文件到 AMSP 的等价性、token 补录及 TypeScript 端到端 p95 均需在 Adapter 实现时单独验收；本次结果足以放行读取策略开发。
