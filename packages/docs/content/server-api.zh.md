---
title: Server API
description: PenguinHarness 服务器的 HTTP API 参考：认证、全部路由分组、SSE 流式协议和 DTO 类型导入。
---

PenguinHarness 服务器提供一组同源 HTTP API，内置 Web App 和其他任何 HTTP 客户端用的都是它。本页先讲认证，再按功能分组介绍路由（每组先给路由表，再补充细节），最后讲 SSE 流式协议。启动服务器的方法见[快速开始](/quickstart)。PenguinHarness 之外的程序凭 Agent 的密钥调用的 API 另有专页，见 [Agent API](/agent-api)。

## 概览

- 技术栈：Hono 和 `@hono/node-server`，要求 Node >= 24。
- 存储：SQLite（内置的 `node:sqlite`，WAL 模式）只保存索引和聚合数据：用户、认证会话、Project 授权、Agent 与 Session 索引、用量、UI 偏好、错误记录和定时任务状态。所有 Agent、Trace 和 Workspace 数据都以文件形式存放在 `~/.penguin/data` 下，与 CLI 和 SDK 共享；参见[配置参考](/configuration)。
- 绑定地址：默认 `127.0.0.1:7364`，可通过 `PORT` / `HOST` 环境变量调整。
- 请求体：写操作只接受 JSON，检查 Content-Type 是防 CSRF 的手段之一。请求体大小上限并非固定值，而是由附件额度推导出来的。附件以 base64 `data:` URL 的形式随请求传输，体积会膨胀 4/3，所以上限按 `base64(attachmentTotalMb)` 计算，再为一张内嵌图片和 JSON 封装留出余量。按默认 120MB 的总量计，约为 190MB；管理员调低总量，上限也会随之下降。服务器边读请求体边统计字节数，因此不声明长度（chunked）的请求同样受此限制。
- JSON 应答：`/api` 与 `/server` 下 1 KiB 及以上的 JSON 应答，按调用方的接受情况压缩——接受 brotli 即用 brotli，否则 gzip，两者都不接受即原文（`q=0` 视为拒绝）。`GET` 的 `200` JSON 应答带一枚由其字节算出的弱 `ETag`（路由自己设了的除外），请求的 `If-None-Match` 与之相符即答 `304`、不带正文。
- 所有错误共用同一种结构：

```text
{ "error": { "code": "<machine-readable code>", "message": "<user-facing text>" } }
```

错误若指明了客户端要据以行动的对象，会在 `code` 与 `message` 旁另带 `details`，一个值为字符串的对象：409 `benchmark_exists` 用 `details.benchmarkId` 给出那个 id。这类信息从 `details` 读取，不要从 message 里解析——message 是给人看的文字。

## 源码结构

```text
packages/server/src
├── index.ts / config.ts / app.ts   # startup entry · env config · the HMR layer's app (network guards, /api/hmr, the platform seam, static hosting; binds no port, testable)
├── api/types.ts                    # the outward DTO contract (type-only import via the "./api" subpath)
├── auth/                           # scrypt passwords, admin seeding, cookie sessions, auth middleware
├── db/                             # node:sqlite connection, schema SQL, one repo per table
├── hmr/                            # hot update: the platform seam and the /api/hmr routes
├── http/                           # the business routes' assembly (app.ts), error bodies, request validation, SSE adapter, routes/
├── machines/                       # remote machines: ssh config, install and connect jobs, the /server/<machineId> proxy
├── organization/                   # company mode's files: chart, tickets, channels, handbook
├── runtime/                        # session-manager (runtime driving) · channel (SSE ring buffer)
│                                   # approvals · usage-recorder · scheduler · title-generator · messaging/ · organization/
├── services/                       # authorization rules, TOML/YAML config IO, Session/Trace/usage/snapshot services
└── terminal/                       # terminals: /api/terminals and the byte-stream WebSocket
```

## 认证

API 接受两种凭证：Cookie 会话和本地 API token。

- Cookie 会话：浏览器（通过带 `Origin` 的登录请求）拿到的会话 Cookie 名为 `penguin_session_<port>`（HttpOnly，SameSite=Lax），`<port>` 是它访问服务器所用地址的端口。地址里没有端口，或客户端（CLI、curl）不发送 `Origin` 时，名字是 `penguin_session`；浏览器沿用旧名的 Cookie 仍被接受。普通登录会话有效期为 30 天，并采用滑动续期；由 CLI 和 Remote 铸造的短期会话保持签发时设置的到期时间。
- 密码以 scrypt 哈希存储。会话是 `auth_sessions` 表中的一行，以随机 Cookie token 的 sha256 为键；原始 token 从不存储。会话重启后依然有效，符合条件的会话会在原地续期；登出则删除这一行。
- 不开放注册。启动时，服务器会用一个随机密码初始化内置管理员 `admin`：密码哈希后保存，明文随即丢弃，没有任何人见过它。在设置密码之前，每次启动都会打印一条首次登录链接，用来认领账户。自动化场景可以改用 `PENGUIN_SEED_ADMIN_PASSWORD` 固定一个已知密码。其余所有账户都由管理员创建。
- 仅限同源：未启用任何 CORS 中间件。例外是 Agent API 的 `/api/amsp/v1`：它应答任何来源的预检，并在带 `Authorization` 的请求上返回 `Access-Control-Allow-Origin: *`。这组路由不接受上面两种凭证：请求出示的是该 Agent 的 API 密钥；Agent 允许无密钥访问时，也可以不出示。见 [Agent API](/agent-api)。
- 标为「仅管理员」的路由，对其他用户一律返回 `403` `admin_required`。

```bash
# Use the password you set when claiming the account from the first-login link.
curl -c cookies.txt -H "Content-Type: application/json" \
  -d '{"userId":"admin","password":"<your password>"}' \
  http://localhost:7364/api/auth/login
```

### 本地 API token（Bearer）

所有受保护的路由也接受携带**本地 API token** 的 `Authorization: Bearer <token>`。CLI，以及通过 CLI 驱动 harness 的 Agent，都用这个本机凭证代替登录。

- 服务器每次启动都生成一个新 token，写入 `<root>/api-token`，文件权限仅限所有者（`0600`）。新 token 一经生成，上一次启动的 token 立即失效。
- 有效的 Bearer token 以内置 `admin` 的身份通过认证。这是有意设计的授权模型：在本机文件系统上能访问数据根目录，本身就等于管理员权限，因为能读 `api-token` 的人也能读它旁边的 `web.db`。`penguin server reset-admin-password` 依赖的正是这条规则。
- 服务器驱动的会话会把当前 token 注入每个工具子进程的环境变量 `PENGUIN_API_TOKEN`，同时注入 `PENGUIN_API_URL`、`PENGUIN_PROJECT_ID`、`PENGUIN_AGENT_ID` 和 `PENGUIN_SESSION_ID`。Agent 自己的 `penguin` 命令和 API 调用正是靠这些变量获得授权，才能连上运行自己的服务器。
- 这个 token 不能改变 Agent 的对外暴露。`PUT …/agents/:agentId/api`、`POST …/api/keys`、`DELETE …/api/keys/:keyId`、`POST …/api/try`，以及请求体带 `agentApiEnabled` 的 `PUT /api/admin/settings`，对它一律答 `403` `human_required`，不写入任何内容；这些路由只接受 Cookie 会话。[Agent 浏览器](#agent-浏览器)的选择后端与生成配对码对它也是同一种拒绝。读取路由对它照常开放。每个工具子进程都持有这个 token，否则 Agent 就能在自己的 shell 里把自己开放到网络上。这收窄了交给 Agent 的凭据，但不是边界：在沙箱之外、以数据根目录所属操作系统账号运行的进程可以用 `penguin auth token` 自行铸造会话。边界是沙箱。
- SSE 端点和其他路由一样接受这个请求头。消费它们要用 `fetch`，不要用 `EventSource`——后者无法发送请求头。
- 写请求只接受 JSON 的 Content-Type 检查，对 Bearer 请求同样生效。

```bash
curl -H "Authorization: Bearer $(cat ~/.penguin/data/api-token)" \
  http://127.0.0.1:7364/api/me
```

### Penguin Remote 会话兑换

`POST /api/remote/session` 将当前本地 API token 所代表的权限兑换为一个以内置管理员身份创建的短期浏览器会话。接口只接受 `Authorization: Bearer <本地 API token>`：未提供或提供错误的 Bearer token 返回 `401`；已通过密码、桌面、首次登录或 Remote Cookie 认证的请求返回 `403`。请求必须使用 `Content-Type: application/json`，请求体为空对象（`{}`）。该接口不会新增任何 CORS 开放。

有效期固定为一小时，调用方不能自行指定。持久化的会话来源在内部标记为 `remote`，不会进入 30 天滑动续期路径。`/api/me` 对它返回 `sessionVia: "remote"`，它算作人的登录：以 `human_required` 拒绝本地 API token 的写操作接受它；Agent 身份规则也把它当作普通的 Cookie 会话，它携带的 `sessionId` 或 `agentId` 不会被当作 Agent 的身份声明。它打不开只属于桌面应用自己窗口的路由，用它修改密码仍需提供当前密码。持有本地 API token 的 Agent 同样能兑换这样的会话，所以这也不是边界，边界是沙箱。Remote Cookie 不能再次兑换会话；兑换请求必须在 Bearer 头中携带真正的本地 API token。成功响应带有 `Cache-Control: no-store`，不包含 `Set-Cookie`，并返回：

```json
{
  "cookieName": "penguin_session",
  "sessionToken": "<新生成的不透明会话 token>",
  "expiresAt": "2026-10-14T01:00:00.000Z",
  "maxAgeSeconds": 3600
}
```

`sessionToken` 是原始管理员凭据。Penguin Remote 的本地代理负责在公网域名的响应中把它写入上述名称的 Cookie。客户端不得记录或缓存本地 API token 以及返回的会话 token。

桌面端的服务端信任转发头，并据此得出浏览器所在的地址（见[安全](/security#网络暴露面)）。因此本地代理转发每个请求时（含 WebSocket 升级），都应当让 `Host` 保持为公网主机名，并把 `X-Forwarded-Proto` 覆盖为 `https`、把 `X-Forwarded-Host` 覆盖为公网主机名，各只带一个值。对于在此之前发布的桌面端，它还把浏览器的 `Origin` 由 `https://<公网主机名>` 改写为 `http://<公网主机名>`，只有桌面端的服务端接受这个改写后的值；0.3.0 之前它不再改写 `Origin`，只发送这两个头；从 0.3.0 起，服务端不再接受改写后的 `http://` Origin。

## 认证与账户

登录、登出、账户认领，以及当前用户的密码、资料、偏好设置、已归档对话和存储空间。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/login` | 登录：`{userId, password}` → `{user}` |
| POST | `/api/auth/logout` | 登出，返回 `204` |
| GET | `/api/auth/claim?token=…` | 兑换登录链接：设置 Cookie 并重定向到 `/` |
| GET | `/api/install` | 公开：返回 `{installId}`，即当前数据根目录的 id |
| GET | `/api/me` | 当前用户的信息 |
| PUT | `/api/me/password` | 修改密码：`{oldPassword, newPassword}` |
| PUT | `/api/me/profile` | 设置头像和昵称：`{displayName?, avatar?}` → `{user}` |
| GET | `/api/me/prefs` | 读取 UI 偏好 |
| PUT | `/api/me/prefs` | 写入 UI 偏好（浅合并）；拒绝 `browserBackend`（`400`），它经由 [`PUT /api/builtin-browser/backend`](#agent-浏览器) 选择；同样拒绝 `backgroundImageId`，它只由背景图片接口写入 |
| GET | `/api/me/drafts` | 你尚未发送的草稿：`{drafts: {<kind>:<id>: value}}` |
| PATCH | `/api/me/drafts` | 按键写入草稿，值为 `null` 即删除：`{drafts, browser?, read?}` → `{kept}`，每次至多 50 条。带上写入方浏览器的标识 `browser` 时，「新建对话」草稿（`chat:<projectId>`）会连同它和版本 `rev` 一起保存；不带时会覆盖原有草稿，只附上版本。`kept` 列出未写入的草稿：那里存有另一浏览器的文字，且其版本不在 `read: {<键>: rev}` 中 |
| GET | `/api/me/background-image` | 你的背景图片：`{image, imageId}`，没有时两者都为 `null` |
| PUT | `/api/me/background-image` | 设置背景图片（不超过 1 MiB 的 PNG、JPEG 或 WebP data URL），传 `null` 即移除：`{image}` → `{imageId}` |
| GET | `/api/me/archived-sessions/groups` | [设置 › 存储与备份 › 已归档对话](/settings#已归档对话)的分组：`?q=&source=&projectId=&servers=` → `{groups, total, asOf}` |
| GET | `/api/me/archived-sessions` | 一个分组中的已归档 Session：`?projectId=&workspace=&limit=&before=&q=&source=` → `{sessions, hasMore}` |
| POST | `/api/me/archived-sessions/unarchive` | 批量取消归档：`{sessionIds}` 或 `{filter}` → `{done, missing}` |
| POST | `/api/me/archived-sessions/delete` | 批量删除：`{sessionIds}` 或 `{filter}` → `{done, missing}`；`sessionIds` 旁带上 `until` 时，此后又有活动、归档或取消归档过的会话，以及正在使用的会话会保留，并列在 `kept` 中，其子 Agent 会话一并计算；过滤条件带 `until` 时也这样列出。`until` 旁再带上 `evenInUse: true` 时，运行中的会话会先中止再删除，只保留此后归档或取消归档过的；带上 `stopRunning: true` 时，会先停止其中运行的任务或后台进程再删除，此后又用过的仍会保留；没能删除的列在 `failed` 中 |
| GET | `/api/me/storage` | [设置 › 存储与备份](/settings#存储空间)的数字：按分类的字节数，按 Project 与 Agent 分项，管理员另有整个数据根 |
| POST | `/api/me/storage/refresh` | 重新测量；应答同 `GET /api/me/storage` |
| GET | `/api/me/storage/freeable` | 每种腾出空间的办法最多能腾出多少：→ `{temporary: {count, bytes}, oldChats: {olderThanDays, count, bytes}}` |
| GET | `/api/me/storage/cleanup` | 此刻可以安全删除的条目：`?olderThanDays=` → `{measuredAt, olderThanDays, items}` |
| POST | `/api/me/storage/cleanup` | 删除所选的条目：`{items, olderThanDays}` → `{removed, bytes, skipped}` |
| GET | `/api/me/storage/sessions` | 按大小与时间列出的会话：`?projectId=&agentId=&listing=&olderThanDays=&sort=` → `{sessions, total, totalBytes, truncated}` |
| POST | `/api/me/storage/reveal` | 在文件管理器中显示 Project 的文件夹或数据根：`{projectId?}`，应答 `204` |

- `GET /api/auth/claim` 用于兑换首次登录链接。链接无效或已被使用时，会改为重定向到 `/login?claimFailed=…`，Web App 会在那里说明如何获取一条有效链接。
- `GET /api/install` 无需身份验证。`installId` 是一个不透明的 id，存储在 `<root>/install-id`，在数据根目录首次使用时生成。Web App 将它与本地保存的 id 比对，不一致时清空浏览器端引用服务器实体的 UI 状态，这样替换数据根目录后就不会残留旧的 Workspace、草稿和置顶项。返回 `null` 表示服务器无法确立 id，此时客户端不得改动任何状态。
- `PUT /api/me/password`：桌面会话和首次登录会话可以省略 `oldPassword`，因为这类会话的当前密码是随机生成的，从未展示过。
- `PUT /api/me/profile` 是补丁式更新：省略的字段保留原值，`null` 表示清除这个字段，请求体若两个字段都不含则返回 `400`。
  - `displayName` 去除首尾空白后必须在 1–32 个字符之间，按字符计数（因此中文名可以满 32 个），且不能包含控制字符。
  - `avatar` 必须是 `data:image/(png|jpeg|webp);base64,…` 形式的 URL，最长 131072 个字符，且其中的数据能够正常解码。
  - 任何已认证的会话都可以调用，包括桌面 shell 的 token 会话。与修改密码的接口不同，修改资料没有旧凭证需要校验。
- `/api/me/archived-sessions` 及其三个子路由为[设置 › 存储与备份 › 已归档对话](/settings#已归档对话)提供数据。它们覆盖调用者拥有或参与的所有 Project 中已归档的 Session，只含本服务器；Project 的所有者或成员可以操作其中任何 Session，不论由谁创建。用户归档的 Session，以及 `source` 为 `api`、`schedule`、`cli` 或 `workbench` 且用户没有取消归档的 Session，都是已归档的；见 [Session 创建与目录浏览](#session-创建与目录浏览)。
  - 过滤参数通用。`q` 按标题做不区分大小写的匹配，最多 200 个字符；没有标题的 Session 按其 Trace 的首轮标题匹配。`source` 取 `user`（亲手归档的）、`api`、`schedule`、`cli` 或 `workbench`。`projectId` 只看一个 Project，不存在或调用者无权进入时返回 `404` `project_not_found`。
  - `GET /api/me/archived-sessions/groups` 返回 `{groups: [{projectId, projectName, workspace, count, latest}], total, asOf}`，每个 Project 的每个 Workspace 一组。`workspace` 是 Workspace 路径，合并的临时 Workspace 记为 `temp`。`latest` 是组内最新的 `lastActiveAt`，分组按它从新到旧排列。`total` 是各组计数之和，`asOf` 是服务端取这些计数的时刻。`servers=here` 只返回本服务端的分组、不询问任何机器，`servers=machines` 只返回机器上的分组；Web App 分两次询问，一台不应答的机器因此不会拖住本服务端的分组。
  - `GET /api/me/archived-sessions` 按最近活动从新到旧分页读取一个分组。`projectId`、`workspace` 和 `limit`（1–100）必填，`before=<lastActiveAt>,<sessionId>` 与 Session 列表一样从已持有的最后一行之后继续。没有标题的行带上其 Trace 的首轮标题。
  - 两个批量路由接受 `{sessionIds: [...]}`（1–500 个 id）或 `{filter: {q?, source?, projectId?, workspace?, until?, exclude?, limit?}}`（代表过滤条件匹配的全部已归档 Session），返回 `{done, missing}`。过滤条件的 `until` 是某次分组响应的 `asOf`：此时批量操作只作用于那一刻已归档、此后没有活动的 Session，计数之后才归档、新开或运行过的 Session 不受影响。`exclude`（1–500 个 id）把这些 Session 排除在外，即**全选**之后又取消勾选的行。过滤条件带 `limit`（1–500）时，删除满这个数量就停下，还有剩余时返回 `more: true`；已归档对话页就这样每次删除十个。每个 Session 都走与 `PATCH` 或 `DELETE /api/sessions/:id` 相同的路径，每个 Session 一个事件。取消归档时 `done` 只计原本已归档的 Session；删除则删除点名的每一个 Session，无论是否已归档，运行中的先中止，但按过滤条件删除时会跳过使用中的 Session，也不计入 `done`。从接受一条消息起 Session 就算使用中，还在加载时也是。另一个批量请求正在删除的 Session，等它删完后计为已完成。`missing` 列出不存在或调用者无权访问的 id；过滤形式不会产生 `missing`。
- `/api/me/storage` 及其子路由为[设置 › 存储与备份](/settings#存储空间)与 [`penguin storage`](/cli#penguin-storage) 提供数据。它们由预装的 `storage` 插件的服务端模块提供，没有任何 Project 运行该模块的服务器对它们答 `404`。它们只测量本服务器的数据根，不含已连接的机器。
  - 数字在后台逐个单元测量——每个 Project 的文件夹一个单元，服务器自己的条目一个单元——只保存在内存中。`GET /api/me/storage` 对从未测量过的单元开始测量并立即应答：`measuring` 表示还有测量在进行，`measuredAt` 是所含单元中最早的测量时刻，在每个单元都测量过之前为 `null`。`POST /api/me/storage/refresh` 重新测量全部单元，正在进行的测量直接沿用。
  - `categories` 给出 `traces`、`agentState`、`workspaces`、`scratchpads`、`caches`、`logs`、`plugins` 与 `other` 的字节数，每个字节恰好计入其中一类。`bytes` 与 `categories` 是调用者拥有或参与的 Project 之和，`projects` 逐个列出这些 Project 及其 Agent。管理员另有 `server`：整个数据根的 `bytes` 与 `categories`、以 `otherProjects: {count, bytes}` 合计的其不能进入的 Project，以及 `entries` 中顶层每个非 Project 条目。
  - `GET /api/me/storage/freeable` 不做测量：`temporary` 是按最近一次测量清理会列出的全部条目，`oldChats` 是列表中最近活动早于 30 天的会话。
  - `GET /api/me/storage/cleanup` 先测量（数字不到一分钟的除外），再列出 `items`。每项带不透明的 `id`、`kind`（`scratchpad`、`workspace`、`agentCache` 或 `serverCache`）、`reason`（`orphan` 或 `idle`）、大小，以及缺省是否勾选（`selected`）。会话的草稿区在两种情况下列出：会话已不在且文件夹一天内没有改动；或会话未在使用、最近活动早于 `olderThanDays` 天（1–3650，缺省 7）。临时工作区只在没有任何 Project 的会话以它或其中的文件夹为 Workspace、且一天内没有改动时列出。Agent 的 `shared_env/<名称>/` 在它的会话都未在使用时列出，数据根的 `.cache/<名称>/` 只对管理员列出。给其他机器安装用的程序副本也只对管理员列出，且要求没有已安装的机器或任务需要它；该项带 `is: "installImage"`。
  - `POST /api/me/storage/cleanup` 需要本人登录：本地 API 令牌答 `403` `human_required`，与其他只能由本人进行的写操作相同。它逐条重新判定，并在同一步里把通过的文件夹移开，之后才开始的 Task 不会写进正在删除的文件夹；内容在后台删除，删完后重新测量。`skipped` 逐条写明留下的条目与原因：`in_use`、`gone`（调用者无权清理的条目也这样答）或 `failed`。成员只能清理自己可进入的 Project，管理员可以清理数据根上的一切。
  - `GET /api/me/storage/sessions` 列出调用者的 Project 中属于某个列表的会话（子 Agent 会话随其父会话），按大小降序或按最近活动升序（`sort=size|age`），至多 500 条。`listing` 为 `all`、`active` 或 `archived`，`olderThanDays` 只留最近活动早于该天数的会话。每行的 `traceBytes` 是其 Trace 文件的大小，`scratchpadBytes` 是最近一次测量看到的草稿区大小，`running` 标出在使用中的会话。`asOf` 是读取列表的时间。删除用 `POST /api/me/archived-sessions/delete` 与 `{sessionIds, until}`，`until` 填勾选时那份列表的 `asOf`，不要用后来读到的，此后又有活动的会话就会保留。
  - `POST /api/me/storage/reveal` 只在桌面应用自己的窗口中可用，同 Workspace 文件的 reveal；只有管理员可以显示数据根。

## 用户管理（仅管理员）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/admin/users` | 列出用户 |
| POST | `/api/admin/users` | 创建用户：`{userId, password}` |
| POST | `/api/admin/users/:userId/password` | 重置密码，并使这个用户的所有登录会话失效 |
| DELETE | `/api/admin/users/:userId` | 删除用户 |

用户列表的每一行都会带上账户昵称（如果设置过）。列表中刻意不放头像：列表不分页，每个账户再附一个 data URL 会让响应体膨胀到淹没其他内容。

## 服务器设置（仅管理员）

服务器全局的代理、附件、公司模式、Chrome 扩展和 Agent API 设置，以及插件声明的设置分组。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/admin/settings` | 服务器全局设置：`{settings: {proxyForApp, proxyForAgent, proxyUrl, attachmentMaxMb, attachmentTotalMb, companyMode, browserExtensionsEnabled, agentApiEnabled}}` |
| PUT | `/api/admin/settings` | 更新设置；省略的字段保持当前值，任何字段非法都会拒绝整个 PUT。返回更新后的完整设置 |
| GET | `/api/admin/settings/proxy-probe` | 可达性探测的目标：`{targets: [{provider, url}]}`。不发起任何请求 |
| POST | `/api/admin/settings/proxy-probe/:provider` | 经服务器的出站链路探测其中一个目标，不发送任何凭证：`{probe: {provider, url, outcome, ms, status?}}` |
| GET | `/api/admin/plugin-config` | 模块声明的每个设置分组，沙箱的排在最前：`{plugins: [{name, configuration, values, parent?, notices?}]}`。见[插件设置](#插件设置) |
| PUT | `/api/admin/plugin-config` | 保存一个分组的值：`{name, values}`。返回全部分组，与 GET 相同。需要人的登录：本机 API token 得到 `403` `human_required` |
| POST | `/api/admin/plugin-config/action` | 执行某个分组的一个动作：`{name, action}`。返回执行结果，以及执行后的全部分组。与 PUT 一样需要人的登录 |

只要有 HTTP 响应返回，探测的 `outcome` 就是 `reachable`，否则为 `timeout`、`dns`、`refused`、`tls` 或 `network`。`:provider` 不在目标列表里时返回 `404` `probe_target_not_found`。

### 代理设置

代理设置是两个相互独立的开关，共用一个可选的显式地址。改动立即作用于新建连接和新启动的进程，无需重启。

`proxyForApp`（即**应用程序使用代理**开关，默认开启）管理服务器自身的出站流量：LLM 请求、更新检查和图片拉取。

- 开启且设置了 `proxyUrl`：http 和 https 都走这个地址，优先于代理环境变量，无需配置任何环境变量。
- 开启但未设置地址：服务器遵循 `HTTP_PROXY`、`HTTPS_PROXY` 和 `NO_PROXY` 环境变量，大小写两种拼写都认。
- 关闭：始终直连。

`proxyForAgent`（即 **Agent 环境使用代理**开关，默认开启）管理 Agent 命令子进程的环境。

- 开启且设置了 `proxyUrl`：注入 `HTTP_PROXY` 和 `HTTPS_PROXY`（含对应的小写变量），值为这个地址，同时注入合并后的 `NO_PROXY`，覆盖继承来的值。`socks5://` 地址原样注入；各工具能否在这些变量中接受 SOCKS URL 并不一致。
- 开启但未设置地址：宿主环境原样透传。
- 关闭：移除代理变量，保留 `NO_PROXY`。

`proxyUrl` 是共用的显式地址，默认为 `null`，即跟随环境变量。PUT 按如下规则校验：

- 先去除首尾空白，空值或 `null` 表示清除这个地址。
- 可接受的值是 undici dispatcher 支持的代理 URL（`http://`、`https://`，以及实验性的 `socks5://` / `socks://`，允许带凭证），另外也接受裸的 `host[:port]`，并归一化为 `http://host[:port]`。只存储归一化后的值，响应返回的也是这个值。
- 其他任何值——无论是无法解析，还是 undici 不接受的协议（如 `socks4://`）——都返回 `400`，错误码为 `invalid_proxy_url`，且这次 PUT 不会写入任何内容。

无论哪种开启状态，最终生效的 `NO_PROXY` 都包含 `localhost,127.0.0.1,::1`，所以回环流量永远不会走代理。

服务器自己访问本地目标时，无论哪种状态都直连：回环、私有网段和链路本地地址（`127.0.0.0/8`、`::1`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`、`fc00::/7`、`fe80::/10`），以及 `localhost` 和 `*.local` 名称，例如局域网里的模型端点。你自己的 `NO_PROXY` 条目照常生效。这些目标按字面匹配，不做 DNS 解析：解析到私有地址的名称和其他名称一样，按 `NO_PROXY` 处理。注入的 `NO_PROXY`（Agent 环境开启且设置了 `proxyUrl`）以 CIDR 形式列出同样的网段，再加 `.local`；curl 7.86 及以上、Python 和 Go 都能识别，不识别 CIDR 的工具会跳过这些条目。原样传递的环境保留它自己的 `NO_PROXY`。

访问已连接机器的流量从不走代理。机器的 API、事件和终端都走本服务器与它之间的那条 ssh 会话，代理变量和 `proxyUrl` 都不作用于它们。

### 附件上限

输入框中的文件附件由两个以整数 MB 为单位的值控制。两者都从下一个请求起生效，无需重启，因为校验逻辑和请求体上限在每次请求时都会读取它们。

- `attachmentMaxMb`（默认 100）是单个文件的大小上限，超过则返回 `413` `file_too_large`。
- `attachmentTotalMb`（默认 120）是单条消息解码后字节总数的上限，超过则返回 `413` `payload_too_large`。

PUT 按如下规则校验：

- 两者都必须是 1–200 之间的整数。
- 生效的总量（本次 PUT 传入的值；若本次未修改，则为已存储的值）不得低于生效的单文件上限。
- 其余情况返回 `400`，错误码为 `invalid_attachment_limit`，且这次 PUT 不会写入任何内容。

有三项限制不可更改：每条消息的文件数量上限（20）、单张图片上限（20MB，超限返回 `413` `image_too_large`）和单段音频上限（20MB，超限返回 `413` `audio_too_large`）。图片和音频本身要发给模型，而 Provider 拒收的媒体远小于附件的上限，因此这两项刻意不随附件上限一同调大。图片和音频的字节计入单条消息的合计上限：它们与文件一样落在 Session scratchpad 中。`GET /api/me` 会在 `uploadLimits` 中返回上述全部限制，客户端发送文件前可以先对照实际生效的限制检查文件。

### 公司模式开关

`companyMode` 是服务器的**启用公司模式**开关，默认关闭。修改无需重启即生效：开关关闭期间，所有组织路由都返回 `404` `company_mode_off`，组织的调度器也不会触发任何事件。

### Chrome 扩展开关

`browserExtensionsEnabled` 是服务器的**允许 Chrome 扩展连接**开关，默认开启。关闭后立即断开所有已连接的 PenguinHarness Browser 扩展（WebSocket 关闭码 `4009`），拒绝新的连接和配对码，所有用户的 Chrome 后端都不可用（`extension_disabled`）。配对会保留，重新开启后扩展可以重新连上。见 [Agent 浏览器](#agent-浏览器)。

### Agent API 开关

`agentApiEnabled` 是服务器的**允许 Agent API** 开关，默认开启。关闭后，`/api/amsp/v1` 下除 CORS 预检以外的所有请求都以 `403` `agent_api_disabled` 拒绝。各 Agent 的 API 开关、审批模式和密钥都会保留，[Agent API 设置](#agent-api-设置)下的路由照常可用。修改从下一个请求起生效，无需重启。修改它需要登录：本地 API token 可以修改这里的其余各项设置，但请求体带 `agentApiEnabled` 时，对它答 `403` `human_required`，该请求体中的字段一项也不写入。所有成员都能从 Agent 的 API 设置中的 `serverEnabled` 读到这个开关。见[管理员开关](/agent-api#管理员开关)。

### 插件设置

设置分组是投给 `PluginConfigProvider.groups` 的 contribution，沙箱的排在最前。列表中的每个分组带有它的 schema（`configuration`）、合并到缺省值上的存储值（密钥掩码）、它被画在哪个分组的卡片里（`parent`），以及实时状态行（`notices`）。

字段类型有 `string`、`secret`、`boolean`、`number`、`enum`（带 `options`）和 `list`（每行一个值，可选 `maxItems`）。`number` 可声明 `minimum` 与 `maximum`；`string` 与 `list` 可声明每个值或每一行都须匹配的 `pattern`（配 `patternErrorMessage`；若拒绝时要由 Web App 用读者的语言说明，再配 `patternErrorCode`）。标记 `advanced: true` 的字段画在卡片默认折叠的「高级选项」里，存储与校验与其他字段相同。字段的 `description` 说明其含义，收在标题旁的「?」里；`hint` 是取值须符合的格式，显示在字段下方。`table` 字段有固定的 `rows` 与 `columns`（`string`、`boolean` 或 `enum`，各可带 `description`，用于列标题的「?」），并可声明 `rowChoice`（单选一行，存入该组的一个 `enum` 字段，画作被选行名称后带括号的标题，在该行的「…」菜单里选定）、`pin`（把一个布尔列画成图钉按钮，带 `on` 与 `off` 两种提示）、`columnGroup`（相邻几列上方的分组标题）与 `extensible`（可新增行并调整顺序，在改动的单元格旁存于 `"$added"` 与 `"$order"`；只有新增的行可删除，单选列不指向任何行的保存会被拒绝）。行可带 `description`，`enum` 的选项也可带 `description`，都用于行名称后的「?」。配置可把一个布尔字段声明为 `switch`：它关闭时，卡片只画这一个字段。

沙箱条目另带 `backend`：`installed` 表示是否装有适用于本机操作系统的沙箱后端，`recommended` 列出本系统默认一并安装的后端包（Linux 为 `@penguinharness/sandbox-bwrap` 与 `@penguinharness/sandbox-dsh`，macOS 为 `@penguinharness/sandbox-seatbelt`，Windows 为 `@penguinharness/sandbox-wsl`）。它的第一条提示写明本机实施什么、由什么实施；提示可以带 `details`（及 `detailsZh`），折叠显示在其下方——这里是每个已安装但未启用的后端及原因。其 `enabled` 开关决定新建 Session 是否进入沙箱，`defaultPreset`（预设表的 `rowChoice`，画作行名称后的「（默认）」）指定新 Session 取哪一行的封禁模式、网络与审批方式。开关出现之前保存的设置，旧策略有任何封禁（封禁模式不是「关闭」、网络不是完全开放，或设置了屏蔽路径）即视为打开；默认预设出现之前保存的设置（带自身的 `mode` 或 `network`、或设置了屏蔽路径，且没有 `defaultPreset`），新 Session 仍按其自身的 `mode` 与 `network` 开始，直到管理员选定默认行。对这类文档，`values.defaultPreset` 是起点与之完全相同的第一行，保存时写入它；没有这样的行时（网络为 `none` 或 `local`，或模式为关闭而设了屏蔽路径），`defaultPreset` 缺省，一条提示写明实际生效的值，保存别的字段也不写入 `defaultPreset`。读取时都不改写文档。表的 `rowChoice` 可以不指向任何一行：保存不因此被拒，只有让它指向表里已不存在的行时才被拒。chat defaults 的 `sandbox.defaultApprovalMode` 是开关打开时默认预设的审批方式；`sandbox.refusesCommands` 为 `true` 表示没有后端能实施新 Session 的策略，它的每条命令都会被拒绝；`sandbox.closedTemp` 为 `true` 表示新 Session 不能写临时文件夹，`sandbox.closedTempSupported` 说明是否有后端能做到这一点。

PUT 时，请求省略的字段保持原值，`null` 或 `""` 清除该字段，密钥按掩码原样送回即保持存储值。被拒的字段返回 `400` `plugin_config_invalid`，字段名在 `details.field`；不符合 `pattern` 的值另在 `details.value` 中给出，字段声明了 `patternErrorCode` 时以它为错误码（插件索引地址为 `invalid_http_url`）；没有分组叫这个名字时返回 `404` `plugin_config_unknown`。声明它的模块自己经 watch 或下次读取拿到改动，无需重启。

## 备份（仅管理员）

即[设置 › 存储与备份](/settings#备份)与 [`penguin backup`](/cli#penguin-backup)。这些路由由预装的 `backup` 插件的服务端模块提供，服务器上没有任何 Project 运行该模块时一律回答 `404`。所有路由都要求管理员，并要求本人登录：本地 API 令牌会被拒绝（`403` `human_required`），下载也一样。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/admin/backup/:parts` | 所列部分的备份，以 `.tar.gz` 流式下载：`projects`、`plugins`、`agent-state`、`traces` 中的一个或几个，用逗号分隔，或 `all`（四部分都要） |
| POST | `/api/admin/backup/restore/plan` | 备份中的每一项在本机会怎样处理：`{projects?, plugins?, agents?, traces?}` → 相同的键，每项带 `action`（`add`、`replace` 或 `skip`），跳过时带 `reason` |
| POST | `/api/admin/backup/restore/projects` | 写入一个 Project 的配置：`{project, config}` → `{result, reason?, todo}` |
| POST | `/api/admin/backup/restore/agent-state` | 从 Agent 包添加一个 Agent，或替换它的 State：`{agent, dataBase64, replace}` → `{result, reason?, todo}` |
| POST | `/api/admin/backup/restore/traces` | 导入一个 Agent 的对话，放入已归档：`{projectId, agentId, sessions}` → `{imported, skipped}` |

- 备份文件是 gzip 压缩的 tar：最前面是 `backup.json`（格式、所含部分、制作它的版本与系统），中间按恢复顺序放各部分，最后是 `summary.json`；缺少它即说明文件不完整。文件中不含任何秘密：Project 配置中的 API key 全部去掉，`[plugins]` 表不带；Agent 包不含 Vault 的值；账户、登录、消息机器人、Workspace 文件夹与用量一概不含。Agent 包超出上限或无法读取的 Agent 不会被包含，并在 summary 中列出。
- 恢复由客户端回放：读取文件、请求计划，然后按文件顺序每项发一个请求——缺少的 Project 先经 `POST /api/projects` 创建，插件经 `POST /api/projects/:projectId/plugins/installed` 安装到使用它的 Project。服务器不保留上传内容，也不保留恢复状态。
- `restore/projects` 按宿主读取配置文件的方式读取配置，读不了时以 `400` `invalid_config` 拒绝，不写入任何内容。替换时，备份中也有的供应商与模型保留本机已填的 API key，本机自己的 `[plugins]` 表也保留；不在这台电脑上的默认 Workspace 文件夹会被去掉。`todo` 列出仍没有 key 的位置与被去掉的 Workspace。
- `restore/agent-state` 在 id 未被占用时添加 Agent；本机已有时跳过（`present`），除非 `replace`。替换会保留该 Agent 的对话、Vault 与 Workspace，并先为它的 State 保存一个快照；系统 Agent 从不被替换。Agent 的定时任务恢复后处于关闭状态。`todo` 列出它的 Vault key 与被关闭的定时任务。
- `restore/traces` 导入本机没有的 Session 并放入已归档，跳过已有的；所属 Agent 必须在本机（`404` `agent_not_found`）。

## 机器（仅管理员）

通过 ssh 在其他主机上安装本服务器的构建，并管理与这些主机的连接。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/projects/:projectId/machines` | 本机以及服务器自身 `~/.ssh/config` 中的主机别名，连同本 Project 的安装记录、最近状态和每台机器的任务：`{machines: [{id, alias, machineId, installed, elsewhere?, member?, local, connection, socket, keepConnected?, reconnect?, api, configSync?, status}], imageVersion, job, jobs}` |
| GET | `/api/projects/:projectId/machines/ssh-hosts` | ssh 配置（包括 Include 的文件）中的每台主机，以及它自己的配置段原样写明的 `user`、`hostName` 与 `port`：`{hosts: [{alias, hostName?, user?, port?}]}` |
| POST | `/api/projects/:projectId/machines/add` | 把 `{machines: [id…]}` 加入本 Project 的列表，不安装任何东西；返回列表，以及按 id 列出的 `refused` |
| GET | `/api/projects/:projectId/machines/events` | 本 Project 已连接机器的一条 SSE 流：每台机器自己的事件，各自带上来源机器的标记，由 hub 每台机器唯一的那次订阅合并而来——见 **socket hub 内每台机器一条事件流** |
| POST | `/api/projects/:projectId/machines/probe` | 逐台询问本 Project 已安装机器正在做什么（每台一次 ssh 往返，最多 5 台并发），返回携带最新状态的列表 |
| POST | `/api/projects/:projectId/machines/use` | 把 `{machines: [id…]}` 作为一批启用——按需安装或更新、启动、连接并下发 Project 配置——并加入本 Project 的列表；返回 `202`、列表，以及按 id 列出的 `refused` |
| POST | `/api/projects/:projectId/machines/stop-using` | 把 `{machines: [id…]}` 从本 Project 删除：断开各自的连接，不再保持连接；那台机器上的程序与数据都保留，ssh 配置里的主机也不变 |
| POST | `/api/projects/:projectId/machines/:machineId/install` | 开始在这台主机上安装当前构建，并将这台主机分配给本 Project；任务运行期间返回 `202`，响应体相同 |
| POST | `/api/projects/:projectId/machines/:machineId/connect` | 启动那台机器的服务器，并维持那条唯一的连接，此后保持连接；connect 任务运行期间返回 `202`，响应体相同 |
| POST | `/api/projects/:projectId/machines/:machineId/reconnect` | 重试连回本服务端保持连接的机器：跳过下次尝试前剩余的等待（次数不变），或在自动重连停止后（连续失败 5 次、重试也不会好转的 ssh 失败，或已放弃重试）重新开始一轮；正在尝试或已连接时什么都不做。返回 `200` 与列表，或 `409`（`job_running`、`password_refused`、`not_kept_connected`） |
| POST | `/api/projects/:projectId/machines/:machineId/stop-reconnecting` | 放弃重试：停止连回这台机器（`reconnect.gaveUp: "cancelled"`），直到再次重试；正在进行的那次尝试会跑完，之后不再安排。没有可停的不算错误。返回 `200` 与列表 |
| POST | `/api/projects/:projectId/machines/:machineId/disconnect` | 断开连接、不再保持连接，远端服务器继续运行 |
| POST | `/api/projects/:projectId/machines/:machineId/restart` | 停止那台机器的服务器，并在同一端口重新启动；返回 `202`，那台机器有任务在运行时返回 `409` |
| POST | `/api/projects/:projectId/machines/:machineId/stop` | 停止那台机器的服务器，不再保持连接，安装保留；返回 `202` 或 `409` |
| POST | `/api/projects/:projectId/machines/:machineId/uninstall` | 停止那台机器的服务器并删除程序，带 `{removeData: true}` 时连同数据目录；机器留在列表中，显示为未安装。返回 `202` 或 `409` |
| POST | `/api/projects/:projectId/machines/:machineId/sync` | 立即把使用这台已连接机器的各 Project 的配置下发给它；返回 `202` 或 `409`（`not_connected`、`job_running` 等） |
| GET | `/api/projects/:projectId/machines/:machineId/dirs?path=` | 那台机器上 `path` 的子目录，经由保持中的连接读取；Workspace 选择器浏览的就是这些目录 |
| POST | `/api/projects/:projectId/machines/:machineId/release` | 将那台机器移出本 Project；机器上的安装保持不变 |
| POST | `/api/projects/:projectId/machines/:machineId/diagnose` | 检查有什么会妨碍安装或连接，不改动那台机器：`{machineId, checkedAt, checks: [{id, state, …}]}`；有任务在处理它时返回 `409` |

无论个人服务器还是多用户服务器，这组路由都仅限管理员：安装会以服务器账号的密钥运行 ssh，并在另一台机器上写入程序目录——这是所有者才有的能力，不是访客该有的。服务器只在有人从页面上添加或配置主机时写入自己的 ssh 配置，也从不解析它。机器列表就是配置文件的原文，不管声明了多少台主机都只读取一次；每个别名都按原样传给 ssh，因此每次都由 ssh 套用自己的配置。

- `POST …/install` 可以携带请求体 `{replaceProgram: true}`，用来回应任务过程中提出的这个要求：即使版本已经一致，服务器也会重新安装程序并重启它。
- 主机可以用密码代替密钥登录。`POST …/ssh-hosts` 与 `PUT …/ssh-hosts/:alias` 接受 `password`：字符串即保存；`PUT` 时 `null` 删除已保存的密码，不带则保持不变。对手写的配置段，`PUT` 可以只设置密码，其余字段原样传回该段的内容。`GET …/ssh-hosts/:alias` 与机器列表在保存了密码时答 `passwordSaved: true`，从不返回密码本身。密码存放在 `<root>/machines/ssh-passwords/` 下权限为 0600 的文件里，不写进 ssh 配置、数据库或日志，只经 `SSH_ASKPASS` 出现在那一个 ssh 进程的环境变量里；这样的机器不提供密钥，每种方式只问一次。ssh 拒绝了的密码不再重试，直到为这台机器重新保存或删除密码：任务立即以 `sshReason: "password-rejected"` 失败（主机不接受密码时为 `"password-not-offered"`），保持连接的机器带上 `reconnect.waitsForPassword` 并停止重试。把机器从最后一个使用它的 Project 中删除时，它的密码一并删除。密码为空或不止一行时返回 `400` `ssh_password_invalid`；本机的 OpenSSH 无法接收密码时（Windows 上低于 8.4）返回 `409` `ssh_password_unsupported`，`details.ssh` 为 `ssh -V` 的输出。
- `POST …/connect` 维持一条 `ssh -T -D` 会话，空闲时永不超时。Windows 机器返回 `409` `connect_unsupported`，因为没有 shell 可以维持会话。
- 连接过的机器会被**保持连接**（`keepConnected`），直到被停止（`POST …/stop`）、删除（`POST …/stop-using`）或断开：它的 ssh 会话断开、服务停止或重启、本服务器自身重启时，服务器都会自己把它连回来——探测它，服务没在运行就启动它，重新持有连接并下发 Project 配置。每次失败后的等待是上一次的两倍，从 5 秒起、封顶 5 分钟，连续失败 8 次（约 15 分钟）后停止自动重连；重试也不会好转的 ssh 失败——主机密钥未知或已变、私钥文件不可用、密钥被拒、ssh 配置有误——第一次失败即停止。`POST …/reconnect` 重试：立即尝试，停止后则从第 1 次重新开始。其间这台机器带 `reconnect`，连续失败 3 次后自动运行下文的连接检查，结果保存在其中。有任务在处理这台机器时不重连；本服务器重启后每一轮都重新开始。
- 下发给一台机器的，是使用它的每个 Project 的配置：模型及各分组的连接、默认模型与视觉模型、工具模型绑定（机器上的绑定与本服务器一致）、Project 名称，沙箱命令策略（对端的 `PUT …/command-policy`），新对话默认值（对端的 `PUT …/chat-defaults`；工作区是本服务器上的目录，保留那台机器自己的，那台机器没有的默认 Agent 也保留它自己的），以及插件列表。某个 Project 的某一部分被拒绝时写进日志，其余照常下发。对端按名拒绝的模型条目（`model_not_addable`、`model_not_routable`，见 `PUT /models`）被跳过，表中其余条目照常写入；指向它的默认模型或视觉模型不下发。本服务器取自环境变量的值（模型条目自己没有的 Key 或 base URL）不在配置里，从不随同下发。每次连接、`POST …/sync`，以及本服务器上每次写入 Project 配置之后（模型、默认模型、工具模型绑定、命令策略、新对话默认值、重命名、插件列表），都会下发给运行本服务器镜像的已连接机器。
- 向一台机器下发 Project 配置之前（连接、启用，或服务器自己把它连回来时），服务器先问那台机器的服务在运行什么（`GET /api/version`）。服务没有在运行那里安装的构建（例如在那个数据目录上启动的正式版自带的服务），就把它重启到这个构建上。服务运行的构建与本服务器的镜像不同，就先通过它的更新通道把镜像交给它。两样都做不到时，任务停在 `sync`，说明那台机器在运行什么、需要先更新，什么都不下发。服务应答自己仍在启动（带 `retry-after` 的 `503`，见 [Server 启动与子系统](/server-boot)）时，按它要求的间隔再问，最长一分钟。问不到的机器照常连接，但不下发，日志里写明原因，并在状态码之后附上那台服务给出的理由。修改配置时，只有运行本服务器镜像的已连接机器会收到。
- `POST …/sync` 是带 `check`、`sync` 两步的任务。`check` 像连接时一样问那台机器在运行什么，但不做任何改动：运行其他构建的机器以同样的话失败于 `check`，要靠更新把它带到本服务器的构建。没有连接的机器返回 `409` `not_connected`。
- `POST …/disconnect` 断开后远端服务器继续运行：它属于那台机器，其他人可能还在使用。
- `POST …/stop` 与 `POST …/uninstall` 都是任务：`stop` 的步骤为 `check`、`stop`，`uninstall` 为 `check`、`stop`、`remove`。连不上机器时两者都不改动任何东西（任务停在 `check`，ssh 拒绝时带 `sshReason`）。`uninstall` 删除安装脚本放进程序目录的内容——`bin`、`lib`、`web`、`node`，以及仍指向这里的 release 档 `~/.local/bin/penguin`——带 `removeData` 时连同数据目录，以及存在其中的机器 id；本服务器忘掉这次安装，机器留在 Project 的列表中。两者对 Windows 机器都返回 `409` `connect_unsupported`。
- `POST …/restart` 之所以是独立操作，是因为机器上的文件可以在运行期间更新，只有重启才能让进程与文件保持一致。重启以重启后服务的 App 作答为完成，而不是端口可连。
- `POST …/diagnose`（服务器也会自己运行它：任务失败在它能解释的步骤之后，以及保持连接的机器连续 3 次连不回来之后）依次做六项检查，每项为 `pass`、`warn`、`fail` 或 `skip`：`ssh`（按每个任务的方式登录，失败时附原因与 ssh 的原话）、`platform`（`fail` 时带 `reason`：`unsupported`、`glibc`——低于发布版 Node 所需的 `need`——或 `musl`；机器的 `glibc` 能运行发布版但打不开终端时为 `warn`，带 `terminalsNeed`）、`tools`（发布版安装脚本要用的工具；只缺 `curl` 时为 `warn`）、`download`（那台机器能否从 GitHub 或镜像拿到 `version` 发布版；两边都连不上时为 `warn`，因为安装会改由本服务器经 ssh 发送安装包）、`disk`（主目录的可用空间，以 MB 计，对照安装所需）与 `port`（`free`、`penguin` 或 `other`）。
- 无法自行下载发布版的机器，由本服务器为它取安装包：只下载一次，核对发布时附带的校验和，存放在 `<root>/machines/releases/v<version>/`，经 ssh 会话发送过去。
- `GET …/dirs` 与下文的 API 代理一样，用机器自身的 id 寻址。机器未连接时返回 `404`，因为读取操作绝不会自行建立 ssh 连接；那台机器拒绝列出的目录返回 `403 dir_permission_denied`。其条目只有文件夹，不带 `kind` 与 `mtime`。

### 机器字段

- `elsewhere`：这台主机已由其他 Project 安装，可以直接接管，而不必重新安装。
- `keepConnected`：本服务器保持这台机器连接期间为 `true`（见上文）；只添加过、已停止、已删除或已断开的机器没有这个字段。
- `configSync`：最近一次向这台机器下发配置的结果，只存在内存中，本服务器启动后第一次下发之前没有这个字段：`{at, ok, detail?, envOnly, skipped}`。`detail` 逐行列出没有下发成功的部分。`envOnly` 为模型条目取自本服务器环境变量、因而无法下发的每个值列出 `{projectId, provider, modelId, variable}`；`skipped` 为对端拒绝的每个模型条目列出 `{projectId, provider, modelId, code, reason, builtInHere?}`；`builtInHere: true` 表示这是本服务器的内置模型、却被对端以 `model_not_addable` 拒绝，说明对端的构建还没有这个模型，更新那台机器后即可同步过去。两者都只含本 Project 的条目。
- `reconnect`：服务器正在把一台保持连接的机器连回来时出现：`{since, attempts, maxAttempts, nextAt, gaveUp?, lastError, sshReason?, diagnosis, waitsForPassword?}`——这一轮从何时开始、已失败几次与失败几次即停止、下次何时尝试（正在尝试时与停止后为 `null`）、停止的原因（`attempts` 或 `ssh`，重试后清除）、最近一次失败的对端原话、ssh 拒绝时的原因、连续失败 3 次后运行的连接检查（此前为 `null`），以及保存的密码被拒后的 `waitsForPassword: true`——此后在密码改变之前不再尝试。
- `passwordSaved`：本服务器用自己保存的密码登录这台机器时为 `true`（见上文）。
- `member`：机器在本 Project 的列表中时为 `true`，机器管理页为它显示一张卡片。`POST …/add` 只把它加入列表而不安装；`POST …/use` 在被要求时就把它加入列表，因此首次安装失败的机器连同它的任务留在列表中，直到被删除。
- `checkoutImage`：仅当本服务器从源码检出运行（`pnpm dev`、`pnpm desktop`）时出现。这样的服务器在每次安装或启用机器时，用与热推送相同的打包器（`scripts/deploy.mjs --out`）从检出构建安装镜像，存放在 `<root>/machines/checkout-image/` 下，从不写进自己的 `hmr/`。字段为 `{state}`：`unbuilt`、`building`、`built`，或 `failed` 并在 `detail` 中带上构建输出的最后几行。构建失败时，该任务停在 `build the install image` 这一步。
- `imageVersion`：安装会在机器上留下的版本，即基础发布版本，再加上随它一起安装的构建的 `+hmr.<平台 bundle 哈希>`。tarball 或打包安装报告自己的发布版本加上推送状态；从未被推送过时，加上发布版自带的安装镜像（`dist/install-image.gz`）。第一台机器需要时，镜像才会解开到 `<root>/machines/release-image/` 下：还没有在任何机器上安装过的服务器只报告发布版本；已经安装过的，升级后新镜像解开之前的片刻为 `null`。源码检出报告检出的发布版本加上最近一次构建的镜像，第一次构建之前为 `null`。除此之外，`null` 表示本服务器既没有安装镜像也不会构建，此时每次安装都会失败，返回 `409` `no_install_image`。
- `installed`：本服务器最近一次在那台机器上执行的安装，格式为 `{version, at}`；从未安装过则为 `null`。它保存在数据根目录下，因此重启、热推送和其他机器上的安装都不会使它丢失。它记录的是实际执行过的操作，并不核对远端状态，所以手动清空过的机器仍会显示为已安装，直到下一次安装把它纠正过来。安装失败不会留下任何记录。
- `machineId`：机器自身的 id，由运行在那台机器上的服务器生成（记录在它的 `machine` 表中），共 16 个 base64url 字符。重命名、修改别名和重新安装都不会改变它，持久化引用应指向它。在那台机器上启动过服务器之前，它为 `null`，因为还没有任何东西生成过它。本服务器在与 `status` 同一次往返中获知它，并把它与安装记录存放在一起。同一主机的两个别名报告相同的 `machineId`。
- `local`：标记本服务器所在的机器。由于应答请求的正是它，这条记录始终在列表中，始终显示为已安装且正在运行；它也永远不会成为安装目标：对它调用 `POST …/install` 返回 `409` `self_install`。
- `socket`：本服务器对那台机器持有的 API 套接字，形如 `{state, since, detail?}`——握手完成后为 `connected`，拨号尚未结束时为 `dialling`，机器对握手回了状态码时为 `refused`，它的服务端应答 HTTP 却始终不应答握手时为 `unanswered`，拨号本身失败时为 `failed`——`since` 是进入该状态的时刻，`detail` 在有话可说时携带传输层自己的原话。本地这条记录为 `null`；在有任何流索要过套接字之前同样为 `null`。它与 `connection` 一样，是关于本侧某个进程的事实；Machines 页读它，卡住的流就不必再去浏览器控制台里找。`unanswered` 说明那台机器的服务进程早于套接字：交给运行中服务端的更新只替换它的平台，从不替换接收升级请求的那个进程，于是机器报告的是当前构建，却仍然没有套接字：它运行的不是本服务器的版本，而远程机器必须与本服务器运行同一版本。Machines 页把它读作需要重启；再次拨号期间保持不变，一次握手完成后清除。
- `status`：`{state, checkedAt, port?, detail?}`，其中 `state` 为 `running`、`stopped` 或 `unreachable`；从未探测过的机器为 `null`。没有单独的 ssh 状态。ssh 就是传输通道，连不上的机器即为 `unreachable`，`detail` 携带 OpenSSH 自己的报错信息。`GET` 从不主动探测，只报告最近一次的结果，因为每探测一台机器都要花费一次 ssh 往返，而列表本身只是配置文本。只有 `POST …/machines/probe` 会付出这些往返开销，而且只针对已安装的机器。

### 已连接机器的 API

已连接机器的 API 可以通过本服务器 origin 上的 `/server/<machineId>/api/…` 访问。请求经由本服务器与那台机器之间唯一的那条 ssh 会话传输，走的是会话内部经由它的 SOCKS 端口的一条通道，绝不另开第二条连接。

URL 使用机器自身的 id，而不是连接所用的 ssh 别名。别名只存在于某个配置文件里，若以别名为准，主机一改名，机器的 URL 就会跟着变。id 采用 base64url 编码，放进路径无需百分号转义。

该代理仅限管理员，且只使用单一身份：请求在对端以那台机器的管理员身份执行，所用会话由本服务器凭借自身的 ssh 访问能力签发（在那台机器上执行 `penguin auth token`）。浏览器的 Cookie 不会传到对端，机器上的 Cookie 也不会带回本地。只有 `/api` 会转发，前端仍在本地运行。

到机器的链路可能很慢，所以经它传送的内容要尽量少。本服务器转发每个请求时都以自己的名义向机器询问 `br, gzip`，并在交给调用方之前先解码；调用方的 `Accept-Encoding`、`If-None-Match` 与 `If-Modified-Since` 不会转交，调用方收到的应答按本服务器对 JSON 应答的规则处理（见[概览](#概览)）。本服务器还在内存中保留每项读取最近一次带 `ETag` 的 `GET` `200` JSON 应答（标了 `no-store` 的除外），按机器、发起请求的用户和带查询的路径分开存放。Session 的历史读取——历史流、折叠的正文、记录的图片、Trace 文件的事件与分析——不在其列，即使本服务器的副本答不了、转而询问机器也是如此：这些字节由副本保存。下一次转发同一读取时，`If-None-Match` 带上这枚 `ETag`；机器答 `304`，即以保留的正文逐字节作答——对调用方是一个 `200`。新的应答替换保留的那份。每次读取仍要问机器：机器连不上时，读取照旧失败。超过 2 MiB 的应答不保留，保留总量超过 16 MiB 时最久未用的先丢；机器被移出 Project 或卸载时它的应答一并丢弃；重启或热推送之后从空开始。不发送编码与 `ETag` 的机器，其应答原样转交。

**机器上的 Session 也可以只凭 id 访问。** 管理员发出的 `/api/sessions/:sessionId/…` 请求，若本服务器自己的索引里没有该 Session，就会转发到持有它的机器，转发方式、身份与请求头规则都与 `/server/<machineId>/api/sessions/:sessionId/…` 相同，流也同样只走 socket。本服务器从内存中的索引查出机器：索引由各机器的 `session_created` 与 `session_deleted` 事件填充；遇到没见过的 id，则同时询问调用方各 Project 的每台已连接机器（`GET /api/sessions/:sessionId`），先答 `200` 的机器即持有该 Session。所有机器都否认的 id 会被记为未知 10 秒。本服务器自己索引里的 Session 一律在本地应答，非管理员调用方照常得到 `404` `session_not_found`。除机器自己的应答外，还有五种结果：

- `404` `session_not_found`——可能持有该 id 的每台已连接机器都答复没有。
- `403` `session_forbidden`——有机器持有该 id，但不让本服务器查看；`details` 给出它的 `machineId` 与 `alias`。这从不被当作删除，该 id 也不会被记为未知。
- `503` `machine_no_answer`——没有机器答复持有该 id，而有可能持有它的机器在 5 秒内没有应答，或应答无法使用；`details` 给出第一台的 `machineId` 与 `alias`，有多台时另给 `machineIds` 与 `aliases`（以逗号分隔）。该 id 不会被记为未知，再次请求会再次询问这些机器。
- `503` `not_connected`——持有该 Session 的机器未连接；`details` 给出它的 `machineId` 与 `alias`。
- `502` `machine_refused`——机器拒绝了本服务器的会话（对端答 `401` 或 `403`）；`details` 同样指明机器。机器的拒绝从不以 `401` 转交，因为客户端会把本服务器答的 `401` 当作自己被登出。

启用机器人之前，本服务器还会询问 Project 的每台已连接机器启用了哪些机器人账号（`GET /api/messaging/accounts`），见[跨服务器的机器人账号](#跨服务器的机器人账号)。

已连接机器自己的用户级事件经由 Project 的机器聚合流（`GET /api/projects/:projectId/machines/events`，**socket hub 内每台机器一条事件流**）而不是代理送到页面：hub 经它的套接字对每台机器的 `/api/events` 只持有唯一的一次订阅，给每个服务端事件标上来源机器，只发给管理员。因此无论连了多少台机器，页面都只持有一条事件流——浏览器对同一来源只允许 6 条 HTTP/1.1 连接，每台机器一条流的做法连上 5 台就会把它们占满。订阅断开后按上次的事件 id 续订；缓存无法满足的重放以 `resync_required` 作答，页面据此重新拉取列表。运行着不带 socket hub 版本的机器会对聚合流的拨号回以拒绝，它的事件因此不会实时到达页面；它的行数据仍可经 HTTP 读取，更新该机器后即恢复。

**流只走套接字。** `accept` 要求 `text/event-stream` 的请求，经本服务器对该机器持有的那条套接字转发；若把流经 HTTP 转发，每条流都要占住一条永不结束的响应——即 ssh 会话内的一条通道——每台机器、每条流各一条，正是套接字本应消除的那堆被占住的连接。因此当没有套接字能承载一条流时，代理自己作答，形状即上文的错误形状，浏览器随后按该流自己的退避（1 s 起倍增到 30 s，流打开后归零）重新发起它，而不是去要一个 HTTP 孪生：

- `502` `machine_socket_refused`——机器对套接字握手回了状态码。这正是构建早于套接字的程序，或拒绝了本服务器的程序；该拒绝会被记住一分钟，这一分钟内的流直接作答而不再拨号，旧程序需要 API socket 能力才能使用这些 socket 代理流。
- `502` `machine_socket_unavailable`——拨号失败。既未打开、也未在 10 s 内失败的拨号会被拆掉而不是继续等待，因此一次卡住的握手永远不能把它之后该机器的所有流堵在后面。此回答不被记忆：下一条流会重新拨号。拨号超时而机器的服务端在同一端口上应答 HTTP 时，错误信息是写给使用页面的人看的，前面不带机器 id：这台机器的版本不一致，请在 Machines 页点 Restart server，还不行就重新安装它。
- `504` `machine_stream_not_opened`——套接字在，但机器 8 s 内未打开该流。那是热推把这条套接字留在了已 dispose 的 App 上：心跳让它看起来还活着，实则什么都不答。此时套接字在这里被拆掉，其上每一条流随之结束、由浏览器重新发起，下一条流拨向机器当前的程序。

套接字属于拨出它的那条 ssh 会话，而不只属于机器 id：传输层重开会话时——掉线、重连——旧套接字被关闭，下一条流重新拨号，因此没有哪条套接字能比它所在的连接活得更久。机器自己的非流式回答（`403`、`404`）原样透传；只有上述三个码是代理自己的。

### socket hub 内每台机器一条事件流

Web App 本身就是聚合读取方：它从 Project 聚合流消费远端机器事件，聚合流由 socket hub 供给，因此对一台被关注的机器，唯一的那次订阅同时覆盖 Web App 与每个显式读取方。这里现在是单上游保证——可能另持第二条上游订阅的 HTTP 用户事件 relay 已退役，随它一起退役的还有它不问一声就对每台机器开出的那条服务端订阅。

盯住 N 台机器，过去要花掉标签页 N 条流：它对每台机器各调用一次 `/server/<machineId>/api/events`，于是有 T 个标签页的 hub 就持有 T × N 条上游订阅，一台机器静默下来，其重发风暴还要乘以标签页数。现在 hub 对一台机器的 `/api/events` 只持有唯一的那一次订阅，走的就是它对该机器持有的那条套接字，由它供给 aggregate 与 proxy 读取方。机器事件的每个读取方都由这唯一的一次订阅供给：

- `GET /api/projects/:projectId/machines/events` 是聚合流（与上文路由一样仅限管理员，且调用方须是该 Project 的成员）：无论机器多少，每个标签页只有一条流，承载每台已连接机器的事件，各自带上来源机器的标记。它的帧是 `event: machine_event`，`data: {"machineId": "…", "event": {…ServerEvent}}`，另有按 SSE 节奏发出的 `event: heartbeat`——标签页凭帧判断聚合流是活着还是停住了，与它在 `/api/events` 上的判断方式完全一致。
- `/server/<machineId>/api/events` 仍然回答单台机器的那条流，取自同一次订阅、用的仍是机器自己的说法：同样的事件、同样的 id、同样按缓冲区尚能覆盖的边界用 `last-event-id` 重放。

每次订阅都按机器带自己的重放缓冲区——最近 10,000 个事件或 8MB，先到者为准，与通道相同。读取方带回的 `last-event-id` 由它作答：仍在缓冲区内的 id 从其后重放；缓冲区从未持有过（或已被挤出）的 id 先得到 `resync_required`；不带 id 的新读取方先得到 `hello`，与 `/api/events` 一致。缓冲区按**机器**有界，绝不按读取方有界：不再消费的读取方，其流被结束，而不是无界地替它缓存，之后它带着自己的 last event id 重新发起。

**静默下来的流会被发现。** 机器的 `/api/events` 每 20 秒写入一个 `heartbeat` 服务器事件，节奏与套接字自身的心跳相同——但它在流上，而套接字的心跳是看不见的。这正是董事会那份控制台报告里第二种情形得以显形的原因：热推送把某台机器的 App dispose 掉之后，套接字心跳照旧，流上却什么都不来。hub 在漏掉两拍后结束这条上游订阅，并用机器给出的 last event id 重新订阅；浏览器按同样的规则结束自己那条流，并带着 `last-event-id` 重新发起。两拍是对"还在"最省也最诚实的读法：没话可说的机器也照样打拍。

**一次拨号失败不会结束标签页的盯守。** 标签页从不为某一台机器重新发起——无论背后的机器怎样，它的聚合流都靠 hub 自己的心跳保持打开——所以只要标签页还连着，hub 就替它聚合流盯着的每台机器持续拨号。拨号失败时（10 秒内没有套接字握手、当前没有持有到该机器的 ssh 会话、机器始终没有打开流），hub 按浏览器同样的退避再拨：1 秒起、逐次翻倍、最长 30 秒。每次重拨前它都重新读取一次该机器的连接，因为失败那次拨号所走的 ssh 会话可能已被替换。此期间，Machines 页上该机器的 `socket` 在 `dialling` 与 `failed` 之间切换，一次拨号成功后读作 `connected`。随后流从机器给出的最后一个 event id 续上，与静默之后的重订相同：机器自己的缓冲还留着时，标签页补收错过的事件，否则收到 `resync_required`。同一个失败反复出现时，每一轮只写一次日志、只记一行错误表，而不是每次拨号都记。`/server/<machineId>/api/events` 的读取方照旧立刻收到失败并按自己的退避重新发起；没有标签页再盯着这台机器时，hub 停止拨号。

**后来连上的机器会加入已打开的标签页流。** 标签页聚合流承载哪些机器，并不在开流那一刻定死。聚合流每打一次心跳，就重新读取一次本 Project 的机器里本服务器持有连接的有哪些，把还没接上的接进来：从这个标签页启用的机器、重启或热推送之后重新持有的机器、标签页打开时 ssh 会话正在重开的机器，都属此列。这样的机器在它的连接可读之后一次心跳（20 秒）之内，加入标签页已持有的那条流，此后与上文其他机器一样被盯守。已经接上的机器不会在每次心跳时再读一遍。

### 任务

安装是一个任务，而不是单次请求。它要探测对端，可能还要下载并校验 Node 运行时，再经 ssh 会话复制镜像，整个过程可能耗时数分钟。`POST` 启动任务后立即返回。任务的每次变化——排队、开始、进入下一步、输出一行日志、结束——都以 `machines_changed` 推送到用户事件流（参见[流式传输（SSE）](#流式传输sse)），客户端据此重新读取 `GET` 获取 `jobs[].log`，其中是对端自己的输出（ssh 的诊断信息和远端安装器的输出）。

启用、连接（`POST …/connect`）、重启、停止、卸载与同步配置也是同样形式的任务，通过 `job.kind`（`install`、`use`、`connect`、`restart`、`stop`、`uninstall` 或 `sync`）区分。`job.steps` 按顺序列出任务要经过的步骤——启用为 `check`、`install`、`handover`、`restart`、`connect`、`sync`，源码检出另在最前加 `build`——`job.phase` 是当前所在的那一步，只前进不后退；用不上的步骤直接越过。任务运行期间 `job.result` 为 `null`，结束后为以下之一：

- 安装：`{ok: true, installed: "installed" | "already-installed", version}`
- 启用、连接或重启：`{ok: true, connected: true}`
- 停止：`{ok: true, stopped: true}`
- 卸载：`{ok: true, uninstalled: true, dataRemoved}`
- 同步配置且全部下发成功：`{ok: true, synced: true}`
- 失败：`{ok: false, step, message, canReplaceProgram?, sshReason?}`

失败在连接检查能解释的步骤上的启用、安装或连接任务带 `job.diagnosis`：先为 `{state: "running"}`，再为 `{state: "done", machineId, checkedAt, checks}`。

`canReplaceProgram` 表示这次失败的后续步骤可以是强行安装程序：调用 `POST …/install` 并附带 `{replaceProgram: true}`。服务器只提供这一步而不擅自执行，因为它会重启一台可能还有其他人在使用的服务器。ssh 本身拒绝时带 `sshReason`（取值与连接检查中 `ssh` 一项相同）；这种拒绝发生在任何操作之前时，任务失败于 `step: "check"`，且不提供 `canReplaceProgram`。

每台机器同一时刻只运行一个任务，几台机器可以同时处理。任务只存于内存，热推送或重启后就会丢失。要恢复就重新执行一遍：每一步都是幂等的。

### 拒绝情形

这些拒绝在运行任何 ssh 命令之前就已判定，每个都有专属错误码：

- `409` `install_running`、`connect_running`、`job_running`：那台机器已有任务在排队或运行
- `404` `unknown_machine`
- `409` `not_installed`：那台机器上没有本服务器安装过的程序（连接、重启、停止、卸载）
- `409` `no_install_image`
- `409` `self_install`：本服务器不会把自己的构建推送覆盖到自身正在运行的程序目录上。除了 `local` 这一行，指回本主机的别名（例如 `Host localhost` 或本主机的另一个名字）同样会拒绝，前提是某次探测已从它那里读到本服务器自己的 id。

## 版本与自更新

查看当前运行的构建，检查 GitHub 上是否有更新的 release，并执行自更新。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/version` | 当前构建的标识，以及这个数据根目录收到的 harness 推送 |
| GET | `/api/version/update-check` | 将 GitHub 上的最新 release 与当前运行版本对比 |
| GET | `/api/version/update` | 仅管理员。自更新任务的状态 |
| POST | `/api/version/update` | 仅管理员。启动自更新任务 |
| POST | `/api/version/restart` | 仅管理员。通过托管进程重启该进程 |

### GET /api/version

返回当前构建的标识以及这个数据根目录收到的 harness 推送：`{version, describe, channel, buildDate, commit, branch, dirty, runtime, harness}`。与 `penguin version --json` 打印的记录完全一致。

- `describe` 是一行式的版本标识：release 构建形如 `v0.2.3`，源码检出的构建形如 `v0.2.3-14-g9e8f7d6-dirty`。
- `channel` 为 `release` 或 `source`。
- `buildDate`（UTC yyyy-mm-dd）和 `commit` 在构建时写入，读取时无需联网。源码构建，以及早于这一写入机制的 release，这两项为 null。
- `branch` 和 `dirty` 记录源码构建的 git 位置，release 中为 null。
- `harness` 以 `{source, pushedAt, bundles}` 描述数据根目录的 HMR 存储，其中 `source` 是执行推送的检出的 `{repo, revision}`。这个数据根目录从未接收过推送时为 null。

### GET /api/version/update-check

将 GitHub 上的最新 release 与当前运行版本对比：`{currentVersion, latestVersion, updateAvailable, releaseUrl, publishedAt, checkedAt, disabled?, error?}`。手动**检查更新**发送的 `?force=1` 可绕过 TTL 缓存，结果仍按常规缓存。

这次查询失败时平稳降级：

- 查询失败仍返回 200，只是 `error` 会带值（`network`、`rate_limited` 或 `bad_response`），且 `latestVersion` 为 null。
- 结果缓存在内存中：成功后缓存 1 小时，失败后缓存 10 分钟。
- `PENGUIN_UPDATE_CHECK=off` 可彻底关闭查询：响应带 `disabled: true`，且不发起任何网络请求。

这个开关只关掉这一项检查。无论它取什么值，模型请求、已启用的远程控制连接、由所有者发起的供应商 Key 授权和代理测试都照常出站。

### GET /api/version/update

仅管理员。返回自更新任务的状态：`{state: idle | running | done, targetVersion, phase?, percent?, output, result?, startedAt?, finishedAt?}`。更新运行期间，Web App 会轮询这个接口。

- 任务运行期间，`phase` 为 `resolving`、`downloading` 或 `installing`，`percent` 取自安装器的进度条。
- 任务完成后，`result` 为 `{status, reason?, output, needsRestart}`。

`result` 中的 `status` 为以下之一：

- `updated`：重启服务即可运行新版本。
- `failed`。
- `unsupported`：要么服务器不是通过 `penguin server` 或 `penguin web` 启动的（`reason: "not_launched_via_cli"`），要么 CLI 拒绝更新（源码检出、无法识别的安装布局，或 Windows）。

`output` 保存 CLI 自身输出的最后一段。

### POST /api/version/update

仅管理员。启动自更新任务，任务会在服务器主机后台运行 `penguin update --yes`。如果已有任务在运行，这个请求会并入其中。响应即任务状态，与 `GET /api/version/update` 的返回完全一致。已完成的任务可以重新启动，作为重试。

### POST /api/version/restart

仅管理员。让进程在优雅关闭后以托管进程的重启码退出，`penguin server` 或 `penguin web` 随即会在已安装的 release 上重新拉起它。返回 `{restarting: true}`；如果没有托管进程在管理这个进程，则返回 `{restarting: false, reason: "no_supervisor"}`。

## Project 与成员

Project、Project 成员，以及保存在 `.project_config.toml` 中的 Project 级设置。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/projects` | 当前用户可见的 Project |
| POST | `/api/projects` | 创建 Project：`{projectId, name?}` → 201 `{project}` |
| PATCH | `/api/projects/:projectId` | 重命名 Project：`{name}` → `{project}` |
| DELETE | `/api/projects/:projectId` | 删除 Project |
| GET | `/api/projects/:projectId/members` | 列出成员 |
| POST | `/api/projects/:projectId/members` | 添加成员：`{userId}` |
| DELETE | `/api/projects/:projectId/members/:userId` | 移除成员 |
| GET / PUT | `/api/projects/:projectId/chat-defaults` | 读取 / 替换新建对话的默认值 |
| GET / PUT | `/api/projects/:projectId/command-policy` | 读取 / 替换沙箱命令策略 |
| POST | `/api/projects/:projectId/suggest-id` | 为正在创建的对象的显示名提议一个语义化 id |

- 如果 Project 的 `.project_config.toml` 不是合法的 TOML，列表中这一项没有 `name`，而带有 `configFault: {file, line, column, reason}`：文件从哪里开始不是 TOML，以及原因。改好之前，凡是需要其中设置的请求都返回 `500` `project_config_unreadable`，`details` 中是同样的字段。两者都不引用文件内容，因为其中有 API key。
- `PATCH /api/projects/:projectId` 仅限所有者，且只能修改显示名称（1–100 个字符）。Project id 就是它的目录名，永不改变。
- `DELETE /api/projects/:projectId` 仅限所有者。`default_project` 与 CLI 共享，无法删除：返回 `409` `cannot_delete_default_project`。
- 成员的写操作仅限所有者。
- `chat-defaults` 对应 `[default_chat]` 配置块：`{agentId?, workspace?, approvalMode?, thinkingLevel?}`。任何成员都可以读取，只有所有者可以替换。PUT 会替换整个块：省略的键清除对应默认值，空请求体则移除整个块。`agentId` 必须指向 Project 中已存在的 Agent（否则返回 `400` `unknown_agent`）。`workspace` 只是预填值，创建 Session 时才会校验；留空表示临时 Workspace。文件里的审批模式无法识别时，`approvalMode` 为 `always-ask`，`approvalModeUnread` 给出文件里的原文；PUT 忽略这个字段。`unknownKeys` 列出这个块里当前版本不认识的键，它们不起作用；PUT 会去掉它们。`thinkingLevel` 用作未在自身配置里设置思考等级的 Agent 的兜底值，不接受 `none`。默认模型不属于这个块，由模型相关路由管理。
- `command-policy` 对应 `[command_policy]` 配置块：`{enabled?, rules: [{name, pattern, description?, enabled?, action?}]}`，`action` 取 `"deny"`（缺省）或 `"ask"`。文件里存着 `enabled = true` 或不是布尔值的内容时，策略打开；PUT 不带 `enabled` 即存为关闭。文件里有无法识别的内容时，响应带 `unread`：`enabled` 与 `rules` 给出原文，`noPattern` 列出没有正则表达式的规则名。`unknownKeys` 与 `chat-defaults` 的一样，列出这个块里当前版本不认识的键。响应还带 `revision`，配置块变化时它随之改变：PUT 传回旧的 `revision` 会被拒绝（`409` `command_policy_changed`），不写入任何内容；不带它的 PUT 总会写入。任何成员都可以读取，只有所有者可以替换。PUT 必须携带完整的规则列表（空数组表示没有任何规则），规则最多 64 条。文件中没有正则表达式的规则不属于这个列表：它们留在文件里，直到 PUT 新增同名规则。每条规则需要名称（最多 64 个字符）和 pattern（最多 512 个字符，且必须能编译为正则表达式），description 最多 300 个字符。pattern 在服务端的引擎上编译失败返回 `400` `invalid_rule_pattern`，其 `details` 给出规则名 `rule`、规则在列表中从 0 起的下标 `index` 与引擎给的原因 `reason`；其他格式错误的规则返回 `400` `invalid_rules`，`enabled` 不是布尔值返回 `400` `invalid_enabled`。参见[命令策略](/configuration#命令策略)。

### 语义化 id 提议

`POST /api/projects/:projectId/suggest-id` 接收 `{name, kind, taken?}`，返回 `{id, source, reason?}`。`kind` 取 `project`、`agent`、`org` 或 `channel`，或服务端模块经数据槽 `SemanticIdModule.kinds` 贡献的种类；`taken` 是提议必须避开的一批 id。没有模块贡献的种类返回 `400`。id 输入框旁边的**用 AI 生成**按钮，背后都是这一条路由。

- 路径里这个 Project 的默认模型把名称翻译成一个符合该 kind 拼写风格的英文 id（`source: model`）；**新建 Project** 对话框借用的是打开它时所在的那个 Project。回答没有得出 id 时，会带着明确的格式要求再问模型一次。
- 没有配置模型，或两次回答都不可用时，改用名称生成的 ASCII slug（`source: fallback`）。
- 两条路径都生成不出 id 时，给出一个带日期的占位 id（`source: placeholder`），`reason` 为 `no_default_model`、`model_failed`、`unusable_answer` 或 `no_ascii`：`project_<yyyymmdd>`、`agent_<yyyymmdd>`、贡献的种类为 `<kind>-<yyyymmdd>`、`co_org_<yyyymmdd>` 或 `ch_channel_<yyyymmdd>`；非管理员的 Project id 前面还带用户名。
- 各个 kind 的差别只有三处：id 的形状、服务端自己要避开的 id，以及谁可以请求。`project` 对管理员是 snake_case，对其他人是 `<username>-<后缀>`，要避开服务器上的每一个 Project id；`agent` 是 snake_case，要避开这个 Project 的 Agent；贡献的种类是 kebab-case（字母、数字、`_` 与 `-`，至多 100 个字符），要避开该贡献报告为已占用的 id，贡献写明 `access: "owner"` 时仅限所有者；`org` 和 `channel` 带 `co_`、`ch_` 前缀，回答里已有前缀时不会重复添加，公司模式关闭时返回 `404` `company_mode_off`。其余情况下调用者必须是这个 Project 的成员。
- 服务端自己要避开的，是该 kind 的创建路由会以「已占用」拒绝的那些名称，包括任何列表都不显示的残留目录。它们不会进入提示词；发生冲突时只会加上 `_2` / `-2` 后缀。核心词因为以数字开头或只有一个字符而被该 kind 的规则拒绝时，会放到这个 kind 的名词后面再试一次（`3D Viewer` → `agent_3d_viewer`）。
- 名称翻译不出来时路由也不会失败，因此请求 id 的对话框总能拿到结果。模型侧的每一次失败都会记录为 `id_suggest_failed` 错误，`org` 和 `channel` 记在 `organization` 来源下，其余记在 `id_suggest` 下。这次补全关闭思考运行，使用共享的元请求预算，不属于任何 Session，也不计量。

## 模型

管理 Project 的模型表，并探测模型端点。模型表与分组余额对所有成员开放读取；本节其余路由仅限所有者。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/projects/:projectId/models` | 列出模型（`api_key` 做掩码处理）；正在促销的条目会带上促销折扣 `discount` |
| PUT | `/api/projects/:projectId/models` | 整表替换，以 `(provider, modelId)` 为键；条目的 `discount` 用来保存或清除它的促销 |
| PUT | `/api/projects/:projectId/models/providers/:provider` | 逐字段设置或清除一个分组在 `[providers.<provider>]` 里的连接信息：`{apiKey?, clearApiKey?, baseUrl?, clientType?}`（`null` 清除该项）→ 模型表 |
| POST | `/api/projects/:projectId/models/sync-presets` | 按内置目录**同步新增模型**或**恢复默认**：`{mode: add\|restore}` → 模型表，外加 `added` 与 `restored` 计数 |
| GET | `/api/projects/:projectId/models/balance?provider=<分组>` | 用分组密钥（没有时用其端点允许的环境变量）查询分组的账户余额（`force=1` 跳过一分钟缓存）；分组的请求发往服务商以外的地址时不发起查询，`error` 为 `custom_base_url`：`{ok, provider, amount?, currency?, error?, fetchedAt, …}` |
| PUT | `/api/projects/:projectId/models/default` | 设置默认模型：`{provider, modelId}` → `{defaultModel}` |
| GET | `/api/projects/:projectId/models/tool-bindings` | 已加载插件声明的工具模型绑定：`{bindings: [{key, title, package, model?, candidates}]}`——`candidates` 是该绑定接受的已配置模型 |
| PATCH | `/api/projects/:projectId/models/tool-bindings` | 仅所有者。绑定一个键，或以 `model: null` 解除：`{key, model}` → 绑定列表；没有插件声明的键答 `404 unknown_binding`，绑定不接受的模型答 `400 model_not_accepted` |
| POST | `/api/projects/:projectId/models/test` | 测试连通性：`{provider, modelId, …}` → `{ok, latencyMs?, message?}` |
| POST | `/api/projects/:projectId/models/detect` | 检测自定义 base URL 使用的协议 |
| POST | `/api/projects/:projectId/models/list` | 列出端点提供的模型 id，供添加分组时导入 |
| POST | `/api/projects/:projectId/models/detect-vision` | 探测模型是否接受图片 |
| POST | `/api/projects/:projectId/models/detect-audio` | 检测模型是否接受音频 |

凡是指定模型的路由都要求完整的 `(provider, modelId)` 组合，不做任何推断：只带一半的请求一律返回 400，绝不会退化为一次查找。在模型引用本身可选的场景（创建 Session、定时任务）里，两个都不填则使用 Project 的默认模型。

条目的 `pricing` 记的始终是牌价。促销是一个大于 0、小于 1 的折扣率，从牌价中扣除，但从不写进 `.project_config.toml`：服务端按条目把它保存在 `web.db` 里，计算用量成本时再扣除。`PUT /models` 里，条目带的 `discount` 说了算——数字表示保存这个促销，`null` 表示清除，其他取值会在写入任何内容之前返回 `400`。条目不带 `discount` 时保留已存的促销，除非它改名（`renamedFrom` 指向另一对引用）或 `pricing` 与已存的不同，这两种情况下促销会被清除。新表里没有的条目，其促销随之删除。

- `PUT /models` 还会使 Project 缓存的 Session 运行时失效，生效值的语义与 vault 更新相同。已经开始的运行不会切换，但 Project 内任何 Session 的下一个 Task 都会重新加载运行时，读取新的 `api_key` / `base_url`。这条路由还会向 Project 已打开的 Session 通道发布 `credentials_updated` 事件（参见[流式传输（SSE）](#流式传输sse)）。模型响应带有 `updatedAt`，即配置文件的修改时间；Web App 拿它和最近一次认证失败的时间对比，决定那次失败导致禁用的输入框是否继续保持禁用。
- `PUT /models` 新加入的条目若在厂商分组中、而模型 ID 无法路由，返回 `400` `model_not_routable`；若在只承载自带预置模型的内置分组中，返回 `400` `model_not_addable`。两者都在 `details.provider` 与 `details.modelId` 中给出该条目。
- `PUT /models/default` 只修改默认模型，无需重发模型表或凭证。这对组合必须指向一条已配置的条目，否则返回 400。已有的 Session 沿用创建时的模型，因此这条路由既不会使运行时失效，也不会发布 `credentials_updated`。
- `POST /models/detect` 依次探测 `openai-responses`、`ant-messages`、`openai-chat` 和 `google-genai`。先尝试归一化后的 base URL，再尝试为同一 URL 加上或去掉 `/v1`。Google 探测需要通过 `GET /v1beta/models?pageSize=1` 成功读取模型列表。使用 MMSP 或 Vertex 服务账号时，请手动选择协议。请求是 `{baseUrl, apiKey?, …}`，响应是 `{detected?, baseUrl?, probes}`。
- `POST /models/list` 返回端点在检测到的协议下提供的模型 id：`{baseUrl, clientType, apiKey?}` → `{ok, models?, unsupported?, message?}`。
- `POST /models/detect-vision` 用这个模型的凭证发送一张 1x1 图片，这是一次真实计费的补全请求：`{provider, modelId, apiKey?, baseUrl?, clientType?}` → `{outcome: supported|unsupported|failed, message?}`。
- `POST /models/detect-audio` 沿用视觉检测的请求参数和结果字段。项目所有者可发送一段合成 WAV 进行检测，可能产生费用。检测不写入配置。
- 用 `PUT /models` 新增自定义模型时，可通过布尔字段 `audioInput` 声明音频能力。响应中的只读字段 `audio` 表示当前连接是否支持音频输入。

### 签发供应商 API key

内置模型目录中发布了授权流程的供应商分组，可以在浏览器里直接为用户签发新的 API key，用户不必再去控制台复制。这些路由仅限所有者使用，唯一的例外是重定向接收端 `GET /callback`：它无需会话即可响应，且只能把跳转带来的授权码交给对应流程（见下文）。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/projects/:projectId/model-oauth/start` | 发起流程：`{provider, mode?: callback\|manual}` → `{flowId, authorizeUrl, mode}` |
| GET | `/api/projects/:projectId/model-oauth/callback` | 供应商跳转回来的地址（`?flow=&code=`）：把授权码存到流程上，并返回一个 HTML 页面。`HEAD` 返回 405 |
| GET | `/api/projects/:projectId/model-oauth/:flowId` | 轮询流程，兑换已存下的授权码并写入 key：`{status: pending\|done\|error, provider, error?}` |
| POST | `/api/projects/:projectId/model-oauth/:flowId/code` | 兑换用户粘贴的授权码：`{code}` → `{ok, applied?, error?}` |

PKCE verifier 由服务器生成，只在内存中保存 10 分钟，从不发送给客户端。签发出的 key 只写一次，作为这个供应商分组的分组密钥，从不返回、从不记录日志，也从不放进 URL。一个流程只属于一个 Project 中的一个用户，且只能使用一次：不接受第二次兑换，除这个用户外，任何人都无法调用 `/start`、`/:flowId` 和 `/:flowId/code`。

`GET /callback` 必须是例外。回环地址上的 OAuth 跳转，由供应商跳转到的那个浏览器接收，而它未必是发起流程的浏览器。比如桌面 shell 会在*系统*浏览器中打开授权页，而系统浏览器没有这个应用的源的 Cookie。因此只有这一条路径挂在会话校验之外，改用 flow id 鉴权：32 个随机字节，10 分钟内有效，且只允许存入一次。授权码只能存入发起这个流程的 Project，而且只有要求过回调的流程才接受：`manual` 流程一律拒绝，因为它从未拿到过回调 URL。

回调能做的事还有第二重限制：它只把授权码存到流程上，此外什么都不做。与供应商的兑换、写入 Project 模型，都发生在 `GET /:flowId`，也就是所有者自己的轮询里，仍在会话校验之后。除非所有者主动查询流程状态，否则任何 key 都进不了 Project；兑换失败也在那里以 `{status: error, error}` 报告，而不是显示在跳转页面上。回调周边的一切同样不在豁免之列：更长的路径、其他任何请求方法（这一路径本身的 `HEAD` 返回 405），以及另外三条同组路由，都仍然需要会话。

回调 URL 以浏览器的[公共源](/security#网络暴露面)为准：浏览器访问服务器时用的地址，在受信任的代理之后则是代理报告的地址，因此经 Penguin Remote 访问的桌面端会跳回它的 `https://` 中继地址。供应商只会跳转到 HTTPS，或 `localhost`、`[::1]`、`127.x.x.x` 上的明文 HTTP；来自其他明文 HTTP 源的 `callback` 请求会以 `manual` 打开，返回中的 `mode` 写明流程实际以哪种模式打开。

`mode: manual` 不发送回调 URL，授权页会显示一个一次性授权码，由用户手动粘贴回来，适用于跳转回不来的部署。无论由哪条路由兑换授权码，流程完成后都会使缓存的运行时失效并发布 `credentials_updated`，与 `PUT /models` 完全一致。

### Penguin Go Key 授权

Penguin Go 的 key 通过服务端轮询的设备授权交付，而不是浏览器跳转，因此它有自己的一组路由。这些路由都仅限所有者。浏览器只拿到本地的 flow id 和授权 URL，拿不到设备密钥、交付的 key，也拿不到平台返回的其他内容。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/projects/:projectId/platform-auth/start` | 开启一次性授权流程，平台给出的截止时间在本地最多按十分钟计：→ 201 `{flowId, authorizeUrl, expiresAt}` |
| POST | `/api/projects/:projectId/platform-auth/sync` | 用分组密钥拉取平台模型目录，补齐缺少的模型并更新已有模型的价格、促销和 Go 管理的路由：→ 模型表，外加 `added` 与 `updated` 计数 |
| GET | `/api/projects/:projectId/platform-auth/:flowId/status` | 由服务端向 Penguin Go 轮询，随后把交付的 key 写为分组密钥并补齐平台的模型：`{status: pending\|applying\|completed\|cancelled\|apply_failed\|error, error?, applied?}` |
| POST | `/api/projects/:projectId/platform-auth/:flowId/retry` | 本地写入失败后重试写入；不会再次索取这次一次性交付，流程处于其他状态时返回 `409 platform_auth_not_retryable` |
| POST | `/api/projects/:projectId/platform-auth/:flowId/cancel` | 取消本地流程；平台侧的待处理记录按自己的 TTL 过期 |

服务端先校验交付的 key、端点和模型目录，然后才写入任何内容。校验通过后，它把 key 只写一次，作为 `[providers.penguin-go]` 的分组密钥，组内没有自己 key 的模型都使用它；再补入平台提供而 Project 没有的模型，带上牌价、协议与促销。补入模型的端点与**同步新增模型**同一规则：分组设置里有 base URL 时，只在与平台自己的中转地址不同时写在模型上，因此指向代理的分组会把它一并带过去；分组设置里没有 base URL 时，模型带上完整的地址。平台返回的已有模型会更新牌价和促销，已结束的促销会被清除，其他标注和用户重定向的连接保持不变，Go 管理的路由会更新。响应中没有的模型保留价格和折扣，不删除模型。写入完成后会使缓存的运行时失效并发布 `credentials_updated`，与 `PUT /models` 完全一致。

flow id 指向的流程不存在时返回 `404 platform_auth_flow_not_found`。`sync` 在没有已存 key 或平台拒绝这把 key 时返回 `409 platform_reauthorization_required`，平台拒绝提供目录或返回的目录无法解析时返回 `502 platform_sync_failed`，平台不可达则是 `502 platform_unreachable`。交付的 key 未能写入本地时，流程停在 `apply_failed`，重试路由正是为此准备的。

## Agent

下面的路径省略了 `/api/projects/:projectId` 前缀，全局的 `/api/plugins` 路由是例外。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/agents` | 列出 Agent / 创建 Agent |
| DELETE | `/agents/:agentId` | 删除一个 Agent（仅所有者）：目录以一次 rename 移出 agents 目录，文件在后台删除 → `202 {deletion}`；其他程序打开着目录里的文件时返回 `409 agent_folder_busy`，什么都不删 |
| GET | `/agent-deletions/:deletionId` | 一次删除在后台进行到哪一步（仅所有者）：`{deletion: {phase: counting\|removing\|done\|failed, total, removed, error?}}` |
| GET / PUT | `/agents/:agentId/config` | 读取 / 写入配置（`AGENTS.md` 和 `system_config.yaml`；PUT 保留 YAML 注释） |
| POST | `/agents/:agentId/config/mcp-test` | 测试一条 MCP 服务器配置：`{name, config}` → `{ok, tools?, error?, latencyMs?, saveFirst?}` |
| POST | `/agents/:agentId/config/kernel-update` | 将配置合并升级到当前默认值：→ `{advanced, kept, kernelVersion}` |
| POST | `/agents/:agentId/config/reset` | 用当前默认值覆盖 `system_config.yaml`，并返回新生成的配置 |
| GET / PUT | `/agents/:agentId/vault` | Vault 环境变量（值做掩码处理；PUT 替换全部值，仅限所有者） |
| POST | `/agents/:agentId/vault/template-placeholder` | 在 Prompt 模板中插入 `{{VAULT}}` 占位符（仅所有者） |
| GET | `/agents/:agentId/memory` | 记忆概览 |
| POST | `/agents/:agentId/memory/template-placeholder` | 在 Prompt 模板中插入 `{{MEMORY}}` 占位符 |
| GET | `/agents/:agentId/memory/scopes/:key/files` | 列出一个作用域的主题文件、各自附带的文件，以及不属于任何主题的文件 |
| GET / DELETE | `/agents/:agentId/memory/scopes/:key/files/:path` | 读取一个文件（主题或其附带的文件）/ 删除它（主题连同其文件夹） |
| GET | `/agents/:agentId/memory/scopes/:key/export` | 将一个作用域的文件夹导出为 zip |
| POST | `/agents/:agentId/memory/scopes/:key/import` | 将导出的 zip 写回（仅所有者） |
| GET | `/agents/:agentId/archive` | 把 Agent 导出为其目录的 zip；查询参数选择部件与 Trace |
| POST | `/agents/import` | 从 zip 或 tar.gz 快照包导入 Agent，请求体为原始文件 → 201 `{agent, mode, version, backup?, sessions}` |
| GET | `/agents/:agentId/skills` | 已安装的 Skill（从插件库安装需通过 `/plugins`） |
| POST | `/agents/:agentId/skills/template-placeholder` | 在 Prompt 模板中插入 `{{SKILLS}}` 占位符 |
| POST | `/agents/:agentId/skills/archive` | 从 zip 安装 Skill：`{dataBase64, overwrite?}` → 返回 201 和 Skill 列表 |
| GET | `/agents/:agentId/skills/:name/archive` | 将已安装的 Skill 导出为 zip |
| DELETE | `/agents/:agentId/skills/:name` | 卸载一个 Skill |
| POST | `/agents/:agentId/plugins` | 按名称从插件库安装插件：`{names}` → 201 `{skills, hooks, mcpServers}` |
| GET | `/agents/:agentId/hooks` | 已安装的钩子包 |
| POST | `/agents/:agentId/hooks/archive` | 从 zip 安装钩子包：`{dataBase64, overwrite?}` |
| GET | `/agents/:agentId/hooks/:name/archive` | 将已安装的钩子包导出为 zip |
| DELETE | `/agents/:agentId/hooks/:name` | 卸载一个钩子包 |
| GET | `/agents/:agentId/mcp-servers` | Agent 的 MCP 服务器条目，连同来源插件和尚缺的设置：`{servers}` |
| DELETE | `/agents/:agentId/mcp-servers/:name` | 移除一条 MCP 服务器条目 |
| GET / PUT | `/agents/:agentId/api` | Agent 的 API 设置：开关、无密钥访问、审批模式和密钥（PUT 仅限所有者） |
| POST | `/agents/:agentId/api/keys` | 新建 API 密钥：`{name}` → 201 `{key, secret}`（仅所有者） |
| DELETE | `/agents/:agentId/api/keys/:keyId` | 删除 API 密钥（仅所有者） |
| GET | `/api/plugins`（全局） | 按分类返回插件库（任何已登录用户） |
| GET | `/api/plugins/:plugin/files`（全局） | 单个插件库插件自带的所有文件，以路径为键返回文本（任何已登录用户） |
| GET | `/api/plugins/:plugin/readme`（全局） | 插件库插件包根目录的 `README.md`：`{name, readme}`；没有时返回 404（任何已登录用户） |
| GET | `/api/plugins/:plugin/archive`（全局） | 将插件库插件的包导出为 zip（任何已登录用户） |

### Agent 路由

- `GET /agents` 给每个 Agent 带上 `author`（`user`、`agent` 或 `company`；配置里没有时视为 `user`）。Project 中某个组织的员工若配置里没有 `author`，列表第一次被读取时会为它写入 `author: company`。这是为该字段出现之前创建的 Agent 做的一次性迁移。
- `POST /agents` 接受 `{agentId, name?, description?, author?, plugins?, skillsDirectory?, directorySkills?}`，返回 201 和 `{agent}`。`author` 缺省为 `user`，`user`、`agent`、`company` 以外的取值返回 400。`plugins` 指定要预装的插件库插件；遇到未知名称会拒绝请求，且不会创建 Agent 目录。`skillsDirectory` 和 `directorySkills` 从用户选择的目录导入 Skill（参见 [Session 创建与目录浏览](#session-创建与目录浏览)中的 `GET /dir-skills`），两者必须一起发送。
- `GET …/archive` 返回 `<agentId>-<yyyymmdd>.zip`，即磁盘上的 Agent 目录：`<agentId>/agent_state/…`，以及所选 Session 全部分文件的 `<agentId>/traces/<date>/<session>_<index>.jsonl`。查询参数 `skills`、`hooks`、`memory`、`workbenches`、`workbenchData`（各 Workbench 的 `state.json` 与数据文件夹 `<agentId>/app/data/<id>/…`）与 `schedules` 取 `0` 或 `1`，除 `schedules` 外缺省都为 `1`；`traces` 取 `none`（缺省）、`last:<N>`（1~500，按最近活跃，Subagent 会话随其父）或 `<yyyy-mm-dd>..<yyyy-mm-dd>`（按日期目录，含两端）。快照排除的内容从不进包：`.vault.toml`、`*.penguin-tmp*`、`.git` 条目，以及 Workbench 的 `.build/` 与 `node_modules/`。Trace 中不少于 8 个字符的 vault 值写作 `[vault:<KEY>]`；配置原样导出，直接写在配置里的凭据也会随包带出。超出导入上限的导出返回 413 `archive_too_large`。
- `POST /agents/import?agentId=<id>&overwrite=1` 的请求体就是文件本身，以 `application/octet-stream` 发送：最大 64MB，解包后至多 512MB、20 000 个条目。id 先取查询参数，没有则取 zip 的顶层目录名；tar.gz 快照包（1.0 之前仍接受）必须带查询参数。id 未被占用时新建 Agent，任何成员都可以。已被占用时返回 409 `agent_exists`（`details.agentId`），除非带 `overwrite=1`：仅 Project 所有者可用（否则 403），先把当前 State 打包为 `snapshots/import-backup-v<version>-<time>-<random>.tar.gz`（即 `backup`）。两种情况都以改名换入包内的 `agent_state/` 并保留 vault；Agent 的 Session、其他 Trace 与 API 密钥都保留。zip 含链接、条目越出顶层目录、名字含控制字符或两个名字只差大小写，或包里没有可读的 `system_config.yaml` 时返回 400，什么也不写。缺 `system_prompt` 的 `system_config.yaml` 叠加在模板配置之上（对象逐键合并，数组与标量整体替换），并按配置写入的同一套校验检查。随后 `traces/` 中的每个 Session 落为该 Agent 的 Session；本安装已有同 id 的跳过，并列在 `sessions.skipped` 中。导入的 Agent 保留其 `system_config.yaml` 里的 `author`（没有时视为 `user`）。
- `POST …/config/mcp-test` 从本机连接一条 MCP 服务器配置，列出它的工具后断开，不写入任何 Agent State。配置条目格式有误时返回 400。服务器连不上不算 HTTP 错误，照常返回 `{ok: false, error}`。只有当条目与该 Agent 已保存的某个条目完全一致（名称与 `config` 都相同）时，才会像对话连接时一样，从 Agent 的 Vault 填入条目中的 `${KEY}` 引用；Vault 缺键时返回 `{ok: false, error}`，`error` 以 `needs setup:` 开头并列出键名，不会连接任何服务器。新的或改动过、又引用了 Vault 的条目返回 `{ok: false, saveFirst: true, error}`：什么都不填入，也不连接任何服务器，调用方因此无法把 Vault 中的值发往自己指定的地址。先保存条目，再测试。响应从不回显条目内容。
- `POST …/config/kernel-update` 是 `reset` 的无损版本。它把缺失或仍保持旧默认值的设置标签页升级到当前默认值（记入 `advanced`），完整保留已自定义的标签页（记入 `kept`），并写入新的默认值版本（`kernelVersion`）。
- `template-placeholder` 路由都是幂等的。Vault 和 Skills 两个路由会在 Prompt 模板中插入 `{{VAULT}}` 或 `{{SKILLS}}`；如果模板里是旧版硬编码的 `# Vault` 或 `# Skills` 小节，则替换成对应的占位符。记忆路由插入 `{{MEMORY}}`，在记忆功能推出之前创建的 Agent 就是通过它接入记忆的。
- `POST …/skills/archive` 接受最大 14MB 的 zip。不带 `overwrite` 时，同名 Skill 已安装会返回 409 `skill_exists`。`GET …/skills/:name/archive` 导出的文件名为 `<name>.zip`；如果 Skill 的 `SKILL.md` 声明了版本，则为 `<name>-v<version>.zip`。Skill 未安装时，导出和卸载路由都返回 404 `not_found`。

### 记忆

- `GET …/memory` 返回记忆开关、Prompt 模板是否带有 `{{MEMORY}}`，以及每个作用域的条目：用户作用域（`user`，`kind: "user"`）排在最前，随后是各个 Workspace。
- 在这些作用域路由中，`:key` 是某个 Workspace 的 key 或 `user`。
- `GET …/scopes/:key/files` 列出一个作用域的主题文件，包括各自的 frontmatter 和文件统计信息。每个主题带 `files`：其文件夹（主题文件名去掉 `.md`，如 `csv-tools.md` 的 `csv-tools/`）中任意层级的文件，各带在作用域中的 `path`（`csv-tools/lib/io.py`）、`size` 和 `modifiedAt`。`orphanFiles` 以同样形式列出旁边没有同名主题的文件夹中的文件。
- `…/scopes/:key/files/:path` 接受文件在作用域中的路径，路径的每一段对应 URL 的一段：主题文件名，或附带文件的 `<folder>/<path>`。`GET` 返回主题（含 frontmatter 与 `files`），或附带文件的文本，此时 `file` 以路径作 `name`；超过 512 KB 的附带文件以 413 `memory_file_too_large` 拒绝，不是 UTF-8 文本的以 415 `memory_file_not_text` 拒绝。`DELETE` 连同文件夹删除主题文件，并从 `MEMORY.md` 索引中删掉对应的行；或删除一个附带文件以及因此变空的文件夹。两者都不跟随符号链接。
- `GET …/scopes/:key/export` 以 zip 附件返回作用域的文件夹：`MEMORY.md`、全部主题文件和各文件夹中的文件都在 zip 根下，原样保存。超过 1,000 个文件、单个文件 5 MB 或总计 20 MB 时返回 413 `memory_too_large`。
- `POST …/scopes/:key/import` 接受 `{dataBase64, mode?, confirm?}`（zip 的 base64），或 `{payload, mode?, confirm?}`（zip 之前导出的 `version: 1` JSON 文档）。一条记忆是主题文件及其同名文件夹，作为整体迁移；没有主题的文件夹自成一条记忆，记作 `<folder>/`。`mode` 取 `skip`（默认值，只添加作用域缺少的记忆）、`overwrite`（替换同名记忆，主题与文件夹一并替换）或 `replace`（还会删除导入中没有的记忆）。凡会覆盖或删除的模式都需要 `confirm`，否则路由返回 409 `memory_import_confirm_required`，其 `details` 以 JSON 数组给出 `overwritten` 与 `removed` 中的记忆名，并附 `replacesIndex`。zip 中不是记忆文件、越出作用域、以点开头或为链接的条目以 400 拒绝；记忆文件夹的位置或通往其文件的路径上有非目录时，路由返回 409 `memory_folder_not_a_directory`。两种情况都什么也不写入。

### 插件与钩子

- `POST …/plugins` 会安装每个指定插件的 Skill、钩子包和 MCP 服务器；再次安装即更新。名称不存在时返回 404 `unknown_plugin`，且不做任何写入。MCP 服务器追加到 Agent 的 `tools.mcpServers`，每个条目的 `plugin` 设为插件名；再次安装只替换带这个名字的条目。Agent 上已有同名、且不属于这个插件的服务器时，路由返回 409 `mcp_server_name_taken`，说明是哪个服务器、占用它的是另一个插件还是手写的条目，且不做任何写入。201 响应为 `{skills, hooks, mcpServers}`，`mcpServers` 的形态与 `GET …/mcp-servers` 列出的相同。
- `GET …/mcp-servers` 返回 `{servers}`，`tools.mcpServers` 的每个条目一项：`{name, transport, target, plugin?, missingKeys, signIn}`。`target` 是 URL，或 stdio 服务器的命令行，其中的 `${KEY}` 引用保持原样；`plugin` 是安装该条目的插件，用户自己添加的条目没有这个字段；`missingKeys` 列出条目引用了、而 Agent 的 Vault 中没有的键，只给键名；`signIn` 标记需要 OAuth 登录的条目，本版本还不能登录。任何请求头、`env` 或 `oauth` 的值都不会返回。
- `DELETE …/mcp-servers/:name` 移除指定的条目，无论它是怎么装上的，返回 204；Agent 没有这个名称时返回 404 `unknown_mcp_server`。任何成员都可以调用，就像任何成员都能通过 `PUT …/config` 改写整个列表一样。
- `GET …/hooks` 返回每个已安装钩子包的名称、描述、版本、钩子点和插件图标。
- `POST …/hooks/archive` 要求 `hooks.json` 及其脚本位于 zip 根目录或同一个顶层目录内，且列出的每条命令都必须指向包内的文件。不带 `overwrite` 时，同名钩子包已安装会返回 409 `hook_exists`。`GET …/hooks/:name/archive` 导出的 zip 可以再通过这个路由安装。
- `GET /api/plugins` 按分类返回插件库的全部插件：插件的 npm `version`、npm 包名 `package` 与 `source`（随构建发布的为 `builtin`，管理员安装到服务端的为 `installed`）、各 Skill 的元数据（每个 Skill 带自己的日期 `version`）、钩子点，以及钩子包的 `hookVersion`。插件库会列出服务端插件前缀中构建产物 `ifaces.json` 向插件库贡献了 Skill、钩子包、MCP 服务器或 Workbench 的所有包；仍以已退场的 `penguin` 块书写、没有 `ifaces.json` 的包不列出，服务端日志记一行；与构建自带插件同名时以构建自带的为准。插件还带上包里声明的展示字段——`title`、`titleZh`、`author`、`license`、`homepage`、`repository`——包里有才带，`description` 可以为空。`mcpServers` 列出插件声明的 MCP 服务器，没有时为 `[]`：`{name, transport, target, setup, oauth, signIn}`，其中 `setup` 是服务器需要的 Vault 键（`{key, label?, labelZh?, help?}`），`oauth` 表示它是否用 OAuth 登录，`signIn` 表示它因没有自己的 `Authorization` 请求头而需要登录；不包含任何请求头或 `env` 的值。
- `GET /api/plugins/:plugin/files` 返回单个插件库插件自带的全部文件，以路径为键返回文本：`skills/<name>/` 下是每个 Skill 可安装的 `SKILL.md` 和参考文件，`hooks/` 下是钩子脚本。插件详情弹窗的文件浏览器用的就是这个路由。
- `GET /api/plugins/:plugin/readme` 返回插件库插件包根目录的 `README.md`，供详情弹窗使用。插件不带 README 时返回 404 `readme_not_found`，插件库里没有的名字返回 404 `unknown_plugin`。
- `GET /api/plugins/:plugin/archive` 把插件库插件的包目录打成 zip 下载：不含 `node_modules/`，放在顶层目录 `<name>/` 下，文件名为 `<name>-v<version>.zip`，另一台服务端可以原样导入。超出导入上限的包返回 413 `plugin_too_large`，插件库里没有的名字返回 404 `unknown_plugin`。

### Agent API 设置

这组路由支撑 Agent 的 **API** 标签页和 `penguin agent api`。这些设置属于这台服务器，保存在它的数据库里，不在 Agent State 中，也不在 Project 文件中，因此 Agent 既不能自行对外开放，也不能放宽自己的审批模式。任何成员都能读取；修改设置和管理密钥仅限 Project 所有者，成员会得到 `403` `owner_required`。这些修改还需要登录：本地 API token 会得到 `403` `human_required`，见上文「本地 API token（Bearer）」。

```ts
interface AgentApiResponse {
  api: {
    enabled: boolean;      // the API tab's switch; off = every /api/amsp/v1 request for the agent is 404 agent_not_found
    open: boolean;         // keyless access: a request without Authorization is accepted
    approvalMode: "allow-all" | "deny-all" | "read-only" | "always-ask";
    model: { provider: string; modelId: string } | null;
    thinkingLevel: "none" | "low" | "medium" | "high" | "xhigh" | "max" | null;
    workspace: string | null;
    maxConcurrentRuns: number; // positive integer, default 4
    keys: AgentApiKeyInfo[];
  };
  serverEnabled: boolean;  // the admin's agentApiEnabled, readable by every member
}

interface AgentApiKeyInfo {
  keyId: string;
  name: string;            // 1-64 characters
  prefix: string;          // the key's first 16 characters
  createdBy: string;       // the owner who created it
  createdAt: string;
  lastUsedAt: string | null; // null until a run authenticates with it
}
```

- 从未配置过的 Agent 读作：关闭、需要密钥、`allow-all`、没有密钥。
- `PUT …/api` 接受 `{enabled?, open?, approvalMode?, model?, thinkingLevel?, workspace?, maxConcurrentRuns?}`，返回完整的 `AgentApiResponse`。省略的字段保持原值；所有字段校验通过后才会写入任何一项。每个 API Session 在创建时复制 `approvalMode`，所以修改只影响之后新建的 API Session。
- `model`、`thinkingLevel` 和 `workspace` 只作用于之后新建的 API Session。`model: null` 使用 Project 默认模型，`thinkingLevel: null` 使用 Agent／Project 配置，`workspace: null` 创建临时工作区。模型必须是已配置的 `(provider, modelId)` 对，工作区必须是已有目录。
- `maxConcurrentRuns` 为正的安全整数，默认 4。保存后作用于后续 API 运行请求（含试一试），不停止已有运行。正在运行的 Agent 会话和正在启动的 API 请求都计入上限；达到上限时返回 `429` `too_many_runs` 及 `Retry-After: 2`。
- `POST …/api/keys` 接受 `{name}`，返回 201 `{key, secret}`。`secret` 形如 `penguin_` 加 43 个字符，只出现在这一次响应里：服务器只保存它的 SHA-256，列表中以 `prefix` 区分密钥。
- `DELETE …/api/keys/:keyId` 返回 204，该密钥从下一个请求起即被拒绝。密钥不存在时返回 `404` `key_not_found`。
- `GET /agents` 给每个 Agent 标上 `apiEnabled`，即同一个开关，Agent 页面据此显示 API 图标。删除 Agent 会一并删除它的 API 设置和密钥；删除 Project 会删除其下所有 Agent 的这些数据。
- 程序凭密钥能做什么，见 [Agent API](/agent-api)；它读取的事件流见 [AMSP](/amsp)。

## 插件注册表与 Project 插件

本节的插件是安装在服务端的包：由服务器加载进自身模块树的模块（例如沙箱后端），以及管理员安装的 Skill、钩子包或 MCP 服务器——后者进入插件库（见[插件与钩子](#插件与钩子)）。注册表路由是全局的，任何已登录用户都可以访问；已安装插件路由属于单个 Project，只有管理员可以写入。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/plugins/registry` | 插件索引：`{plugins: PluginIndexEntry[], failures: {source, error}[]}` |
| GET | `/api/plugins/registry/readme?name=…` | 索引中一个条目的说明文档：`{name, readme}` |
| GET | `/api/plugins/registry/archive?name=…` | 将本机上一个已列出的包导出为 zip |
| GET | `/api/plugins/market` | 插件市场的编排：`{hero, selected, art, source, popularity?}` |
| GET | `/api/plugins/market/asset?path=…` | 市场文档列出的一张图片 |
| GET | `/api/projects/:projectId/plugins/installed` | 该 Project 要求的插件，连同进程的实际运行情况：`{plugins, shipped, file, restartPending}` |
| POST | `/api/projects/:projectId/plugins/installed` | 仅管理员。按 npm 包名或 https 链接安装插件：`{specifier, machineId?}` |
| POST | `/api/projects/:projectId/plugins/installed/archive` | 仅管理员。从 zip 安装插件：`{dataBase64, overwrite?}` |
| PUT | `/api/projects/:projectId/plugins/installed` | 仅管理员。替换整个列表：`{plugins}` |
| DELETE | `/api/projects/:projectId/plugins/installed?specifier=…` | 仅管理员。从列表中移除一个插件 |

- 索引沿用 typst/packages 的 `index.json` 格式：扁平数组，每个元素是一个版本条目，包含 `name`、`version`、`description`、`authors` 和 `license`，可选 `repository`、`homepage`、`keywords`、`categories` 和 `updatedAt`，以及卡片字段 `descriptionZh`、`shortDescription`、`shortDescriptionZh` 和 `icon`（SVG 原文），均可选。包在本机上时，列表改用包自带 `ifaces.json` 中声明的卡片与图标中的这几项，且不发送不是纯 SVG 的图标。已发布的索引不提供 `icon`：Web App 会把 SVG 内联进页面，因此服务端丢弃每个远程条目的 `icon`。条目的 `name` 就是 Project 列表里使用的包名。索引合并多个来源：内嵌在 server 包中的那份，加上服务器「插件索引」设置组列表上的每个 `index.json` 地址——随本次发布的那份（固定 tag 上的 release 附件 `releases/download/nightly/index.json`）默认就在列表上，设置组没有开关：列表本身就是全部配置。按地址书写顺序逐个抓取、最多每 30 分钟一次，合并成一张表时先登记的来源提供整个条目。读不到的来源只会让列表变短、不会让它变空，并会列入 `failures`；但在单个文档**内部**，一行格式错误仍会让那份索引整体失败。清空列表即不读内置以外的任何来源（不发起任何出网请求）。注册表只用于发现，从不导入插件代码。
- 除索引条目外，列表还为管理员从链接或 zip 安装的每个服务端模块包列出一行，描述取自包自己的 `package.json`。
- `GET …/readme` 返回包自带的 `README.md`，从本机上的副本读取；没有时 `readme` 为 `null`。列表中没有的名称返回 `404` `not_found`，缺少 `name` 的请求返回 `400` `bad_request`。`GET …/archive` 与插件库的导出路由一样，把本机上一个已列出的包打成 zip 下载；包不在本机上时返回 `404` `plugin_not_here`。
- `GET /api/plugins/market` 返回市场文档：`hero` 与 `selected` 列出 npm 包名（维护者精选的插件，以及其中可作市场轮播首屏的那些），`art` 按包名给出插件的位图 `icon`、`screenshots`（`{url, thumbUrl?, caption?, captionZh?}`），以及文档为插件选用截图封面时的 `coverShot`（`{url, thumbUrl?}`，即其中一张截图，App 以它代替绘制的封面），每个 `url` 都是本服务端的图片路由。文档的 `coverShot` 以 `src` 指明该条目自己的一张截图，且必须是插件界面的真实截图，不能是美术图。文档中遗留的 `cover` 一律忽略、不予返回：其余封面均由 App 绘制。文档带有 `popularity` 时，它是 `{source, generatedAt, items}`，`items` 按包名给出每个插件的 `{installs, weekly}`；目前这些是**占位数字**（`source: "placeholder"`，以固定种子生成），之后由真实的安装量接口替换（`source: "live"`）。读不懂的该段会被略去，文档其余部分照常应答。文档即社区仓库的 `assets/plugins/market.json`，经与索引相同的镜像规则最多每 30 分钟抓取一次；在它应答之前，以及它不可达、格式错误或 `schema` 不同时，由服务端内置的副本应答，`source` 写明是哪一份（`embedded` 或 `published`）。`PENGUIN_PLUGIN_MARKET=off` 只读内置副本、不发起任何出网请求，填其他值则替换文档的 URL。图片路由只应答当前文档列出的路径，其他路径一律 `404` 且不发起抓取。服务端不随附任何图片：`PENGUIN_PLUGIN_MARKET=off` 时取不到图片。其余情况下图片由服务端从文档旁抓取，字节须为 2 MB 以内的 WebP、PNG 或 JPEG 才会提供，并保存在 `<data root>/.cache/plugin-market/` 下，一天后重新校验，源不可达时从这里提供。取不到的图片返回 `404`。该目录只是缓存：删除它只会让每张图片重新抓取一次。
- `GET …/installed` 对该 Project 的任何成员开放。`plugins` 的每个元素是 `{specifier, active, builtin, modules, replaces, error?, unsatisfied?}`：`active` 表示进程已加载并运行这个包，`builtin` 表示它随本次构建发布，`modules` 和 `replaces` 是其生成的 `ifaces.json` 声明的节点，`error` 说明它为什么没有运行，例如本机上没有这个包，或加载失败。运行中的构建缺少这个包所依赖的槽位、模块或接口，因而无法完整运行它时，`unsatisfied` 为 `{disabled, reason}`：`disabled` 为 true 表示整个包被停用，此时 `active` 为 false；为 false 表示包仍在运行，只是这份构建没有槽位可接的那部分贡献没有生效。`shipped` 列出构建发布的全部插件包，无论是否被要求。`file` 是保存列表的文件名。已列出的插件既没有运行、也没有加载失败、也不属于 `unsatisfied` 时，`restartPending` 为 true，重启服务器即可解决。Project 的 `.project_config.toml` 无法读取时返回 `400` `invalid_plugins_file`。
- 写操作返回与 GET 相同的响应体；安装还会附带 `installed: {name, version, library, modules, unchanged?}`，说明装到服务端的是什么。`POST` 接受 npm 包名，可带版本、范围或标签（`@scope/name@^1.2`），或 npm 能直接获取的 https 链接：git 仓库（`https://github.com/o/r`、`git+https://…`、`github:o/r#tag`）或 tarball。路径、`file:`、`http:` 和 ssh 链接、链接中带凭据、包名后的 `npm:` 或 `file:` 别名，以及指向 GitHub 仓库中某个文件夹或文件的链接（`…/tree/…`、`…/blob/…`），都会在运行 npm 之前以 `400` `bad_request` 拒绝。从链接安装会获取管理员给出的任意 https 地址，包括内网地址：npm 在服务端、在它所在的网络里运行。安装后，与构建自带的服务端模块同名的包会被重新卸载，并以 `409` `plugin_shipped` 拒绝（它会替换掉所有 Project 的这个模块）；不是插件的包以 `400` `not_a_plugin` 拒绝。此时它的安装脚本已经运行过，错误信息会说明这一点。构建自带的插件直接加入列表，不下载；其余的先用 `npm install` 装进数据根目录的 `plugins/` 前缀，npm 拒绝时返回 `400` `plugin_install_failed`。装上的内容决定列表怎么写：服务端模块包会加入列表——从链接安装的只加入本机自己的 `[plugins.<machineId>]` 表，因为另一台机器拿到它的包名后，会从 npm 仓库取回同名的任意一个包——只含 Skill、钩子或 MCP 服务器的包进入插件库，不加入列表。`PUT` 只发送名称，留在列表中的名称保留文件为它记录的要求。`DELETE` 从列表中移除该名称；没有任何 Project 再为本机要求它时，从前缀中卸载这个包。`PUT` 或 `DELETE` 若会让本服务端不再为该 Project 运行提供应用中心系统应用的内置插件，返回 `409` `system_app_module_locked`，不写入任何内容。
- `POST …/installed/archive` 安装上传 zip 中的包目录：`package.json` 位于 zip 根目录或唯一的顶层目录内，带合法的 npm 包名（去掉 scope 后须是插件名）和发行版本号，不含 `node_modules/`，并带 `ifaces.json`：包须已构建（没有它的 zip 会被拒绝，并提示以 `penguin-kit build` 构建），其表须向插件库贡献插件库能原样读取的 Skill、钩子包、MCP 服务器或 Workbench，或列出服务端模块。上限为 zip 14 MB、2,000 个文件、单个文件 5 MB、合计 50 MB，在解压任何内容之前检查（`413` `plugin_too_large`）；其他问题返回 `400` `plugin_archive_invalid`。服务端用 `npm pack --ignore-scripts` 打包这些文件，再安装生成的 tarball，并把它保存在前缀的 `archives/` 中。zip 中不能带 `.npmrc`（打包时它会配置 npm）；与构建自带的服务端模块同名的包会在安装任何内容之前以 `409` `plugin_shipped` 拒绝。已安装同一版本时返回 `200` 并带 `unchanged`；已安装其他版本时，不带 `overwrite: true` 会返回 `409` `plugin_exists`。从 zip 安装的服务端模块包只加入本机的表。
- 在没有 npm 的服务端上（node 旁边没有，`PATH` 上也没有），按包名的 `POST`、它落到索引渠道的回退、`POST …/archive` 与 `DELETE` 对这样的包不经 npm 也能进行：没有声明 `dependencies`、`optionalDependencies`、`bundleDependencies` 或非可选的 `peerDependencies`，没有 `preinstall`、`install` 或 `postinstall` 脚本，也不带 `binding.gyp`。服务端读取包的 registry 文档（先「插件源」设置的 registry，再「插件镜像」），解包之前按 `dist.integrity` 的 sha512 校验 tarball，只写入普通文件，并照 npm 的写法把安装记入前缀的 `package.json`。zip 只安装 `npm pack` 会发布的文件（`files` 字段、各目录的 `.npmignore` 或其 `.gitignore`、npm 默认忽略的名称，以及 `bin` 与 `main`），由服务端打包存入 `archives/`；release 渠道的资产同样留在 `archives/`，日后运行 npm 时不必再去获取。重定向只跟随到 https，或本机回环之内。其他包和任何链接都返回 `400` `plugin_install_failed`，说明原因并提示安装 Node.js。有 npm 的服务端照旧全部交给 npm。
- 写操作无需重启即可生效：App 围绕新列表[自行重组](/server-boot#重组)，效果与热替换相同。所有 Project 中正在进行的 Agent 运行都会被中止，因为所有 Project 共用同一棵模块树。新 App 启动失败时，改动会被撤销，之前的 App 随之恢复。
- 列表就是 Project 的 `.project_config.toml` 中的 `[plugins]` 表（见 [Project 配置](/configuration#project-配置)）。进程加载所有 Project 表的并集，因此任何一个 Project 要求的插件，都会为所有 Project 加载。

## 插件提供的语言

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/languages` | 本 App 的插件贡献的语言：`{languages: [{id, displayName, aliases?, extensions?}]}`——不含语法 |
| GET | `/api/languages/:id/grammar` | 单个语言的 TextMate 语法，形状即 Shiki 的 `loadLanguage` 所接受的；没有插件贡献的 id 返回 `404` |

列表不带语法：一份语法有几十到几百 KB，只有对话中真正出现的语言才值得抓取。语法响应缓存一小时——它不换新 App 就不会变，而新 App 意味着一次新的页面加载。别名与文件扩展名必须*先于*语法到达：Shiki 只有在语法加载之后才会注册它自带的别名，而决定是否加载语法的，正是代码块的 info string。语法是数据而非代码：这条路径上不会执行插件提供的任何东西。

## 主题包

主题包是一个目录，含清单 `pack.json` 与几份样式表（PRFC-0026）。管理员按服务器以 zip 导入，这台服务器上的每个账户都能选用。任何主题包，内置的或导入的，都导出成同一形状的 zip。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/themes` | 已导入的主题包，按导入先后：`{themes: ThemePackDto[]}`。不列内置包，Web App 自带它们 |
| GET | `/api/themes/:id/files/<path>` | 主题包提供的一个文件：它的 `index.css`、一款字体或一幅插画。其余一律 `404` |
| POST | `/api/themes[?replace=1]` | 仅管理员。请求体为 zip 原文，以 `application/octet-stream` 发送。返回 `201 {theme}` |
| DELETE | `/api/themes/:id` | 仅管理员。返回 `204` |
| GET | `/api/themes/:id/export` | 任何主题包（内置或导入）的 zip 附件 |

- `ThemePackDto` 是规范化后的清单（`id`、`names`、`version`、`api`、`base`、`modes`、`swatches`、`accent`、`fonts`、`avatar?`）加上 `href` 与 `v`。`v` 是主题包内容的摘要，`href` 为 `/api/themes/<id>/files/index.css?v=<v>`。因此覆盖导入改动了任何内容，两者都会变化，缓存随之失效。
- 导入在写入任何东西之前先校验。zip 的 `pack.json` 在根目录或唯一的一层顶级目录里。zip 只可含 `tokens.css`、`recipes.css`、`accents.css`、`fonts.css`、`sections/<hook>.css`、`fonts/*.woff2`、`art/*.svg|png|webp`、`README.md`、`LICENSE*` 与 `LICENSES/*.txt`，别无其他。上限为 200 个文件、zip 16 MiB、解压后 24 MiB、样式表合计 512 KiB。每份样式表按 PRFC-0026 的语法解析，存下的是解析器重新生成的文本，从不是上传的原文。之后还要过「干净的底线」的静态规则（R1、R2、R5–R11），一处命中也不许有。所存的 `index.css` 不含任何属于构建的内容。提供时在前面加上 App 样式表的完整层序声明，因此它先于 App 自己的样式表加载时（重新加载后首帧脚本正是这样做的），层序不变。列表与提供时用的 `v` 合进了这一次序，Web App 构建改变了次序，地址也随之改变。
- 拒绝：
  - `400` `theme_invalid`：`details` 为 `{file, reason, line?, column?}`，指向第一处被拒的内容。
  - `400` `theme_id_reserved`：用了内置包的 id。
  - `409` `theme_exists`：该 id 已导入，`details.themeId` 给出 id。带 `replace=1` 则覆盖。
  - `413` `theme_too_large`。
  - `422` `theme_api_unsupported`：主题包针对更新的主题 API。
  - `503` `themes_unavailable`：服务器所带的 Web App 构建里没有可供校验的内置包源文件。
  - `403` `admin_required`：成员的写操作。
- 文件响应带它的类型，以及 `X-Content-Type-Options: nosniff`、`Cache-Control: private, max-age=31536000, immutable`、`Content-Security-Policy: sandbox; default-src 'none'` 与 `Cross-Origin-Resource-Policy: same-origin`。只提供该主题包 `installed.json` 所列的文件。
- 菜单等浮在页面之上的层一律是实底。主题包若对背后的内容加模糊，或用半透明的底色，导入与导出都保持原样；提供 `index.css` 时去掉其中的 `backdrop-filter`，并把这些底色叠在该主题包的 `--ui-canvas` 上。
- 删除内置包返回 `400` `theme_builtin`。未导入的 id 返回 `404` `theme_not_found`，导出未知 id 亦然。
- 导入的包导出所存的原 zip。内置包取自服务器所带构建里它的源文件，离线可用。导出的形状就是导入所收的形状：白领的规则限定到 `:root[data-theme="modern"]`，字体全是应用共用字体的包不带 `fonts.css`。白领导出时不带 `recipes.css`，因为 `"base": "modern"` 的包从基准沿用白领的配方，导出的 `README.md` 写明了这一点。要做自己的主题包，就导出白领，把 `pack.json` 与选择器里的 id 改成自己的，再导入。极客会带着配方导出，配方里的干净底线命中要先清掉才能导入。
- 主题包存在数据根的 `themes/<id>/`，每次上传的原 zip 留在 `themes/archives/`。主题包不同步到机器。
- 每次导入、覆盖与删除，都向每个登录用户的事件流发送 `themes_changed`。

## 插件提供的 CLI 命令

插件可以向 `penguin` CLI 贡献命令。命令与插件的其他部分一起住在 server 的模块树里，因此知道它们的是 server，CLI 通过两条路由触达：一条列出，另一条运行。列出对任何已登录用户开放。运行命令是管理员操作，除非命令声明 `access: "member"`：这时该次运行所在 Project 的任何成员都能运行它，非管理员的运行只含该包的成员命令（其余命令答 `403 admin_required`）。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/cli/commands` | 每条插件命令，连同所属包：`{commands: [{package, key, summary, access, files?}]}`——`key` 是命令路径（`a.b.c` 等价于 `penguin a b c ARGS`），`summary` 每种语言一行，`access` 为 `admin` 或 `member`，`files` 列出终端读取并发送其文件的选项（`read`），以及终端保存交回文件所用的选项（`write`） |
| POST | `/api/cli/commands/run` | 将 `args` 对一个包中调用方可运行的命令解析，应答它们打印的内容、退出码与交回的文件 |

运行请求是 `{package, args, language, prog, projectId?, sessionId?, files?}`：`package` 是列表所示名称的插件包，`args` 是本应跟在程序名之后的参数，`language`（`"en"` 或 `"zh"`）用于 summary 与命令自己的输出，`prog` 是用法行打印的程序名（`penguin`，或 `penguin exec <插件>`）。`projectId` 与 `sessionId` 是调用方上下文：server 校验调用方能看到该 Project（否则 `404`）、该 Session 属于这个 Project（否则 `404 session_not_found`），成员命令必须有 Project（否则 `400 project_required`）。声明 `requiresProjectListing` 的命令只在该 Project 为本机列出了其插件时运行（否则 `403 plugin_not_enabled`）。声明 `tokenCaller: "session-driver"` 的命令，对本机 API token 以所指 Session（子 Agent 的 Session 取其根 Session）中正在进行的运行的发起者——一位已登录的人——的身份运行，并改为检查此人对该 Project 的访问权，而不是 token 的：没有 `sessionId` 答 `403 session_required`；没有运行在进行、运行不是已登录的人发起的（token、无人署名的定时任务、Agent API、公司模式、目标模式）、运行被他人插话过，或驱动者不能打开该 Project，答 `403 driver_unknown`。人自己的登录从不被替换，其余命令一律把 token 视为管理员。Session 由调用方指明，因此 Agent 可以借用它所指明的 Project 中另一个 Session 里正在进行的运行的发起者——在每个 Session 有自己的凭据之前，这是已知的局限。`files` 是 `[{value, name, data}]`，终端为 `read` 选项读取的每个文件一项，按选项值原样为键，字节为 base64；它们计入请求体上限。应答是 `{exitCode, stdout, stderr, files?}`，其中 `files` 为 `[{name, mimeType?, data}]`——只含文件名，总计至多 64 MiB。

每次运行都只用被点名包的命令新建一个命令程序：每条命令位于其 key 定位的节点上、以所请求语言的 summary 作描述，`args` 对这个程序解析。无参数时打印该包的帮助并以 0 退出；用法错误按 commander 的原样报出、带 commander 自己的退出码；命令自身失败以退出码 1 返回、消息在 stderr 上。输出是缓冲的，不作流式传输：命令通过 context 写下的一切，以及程序为帮助与用法错误打印的一切，在运行结束时随应答一次到达。一次运行不会波及 server——失败的命令不影响 server 与它的其他路由。

错误：调用者非管理员时 `403` `admin_required`，以及上述 `403` `plugin_not_enabled`、`session_required` 与 `driver_unknown`，请求体形状不符时 `400` `bad_request`，没有该名称的插件贡献 CLI 命令时 `404` `unknown_package`。

CLI 自己就按这份列表分派：首个词不属于 CLI 自有命令时，与列表中的 key 比对，恰有一个包命中即运行，两个及以上命中则逐候选报出一行 `penguin exec <包>:<id> …`——见 [penguin exec](/cli#penguin-exec)。

## 定时任务

下面的路径省略了 `/api/projects/:projectId` 前缀。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/schedules` | Project 内所有 Agent 的定时任务合并为一个列表，每条都标注所属的 `agentId`（任何成员） |
| GET / POST | `/agents/:agentId/schedules` | 列出定时任务 / 创建定时任务（名称已存在时返回 409） |
| POST | `/agents/:agentId/schedules/template-placeholder` | 在 Prompt 模板中插入 `{{SCHEDULES}}` 占位符（幂等） |
| GET / PUT / DELETE | `/agents/:agentId/schedules/:name` | 读取 / 更新 / 删除单个任务 |

定时任务的写操作仅限所有者。新建 Session 模式的任务，`modelId` 和 `provider` 要么同时携带，要么都不带。保存任务时会对照 Project 的模型表校验这对值；调度器核对任务时还会再校验一次。

一次性任务的 `startAt` 已过，或任何任务的 `endAt` 已过时，`POST` 和 `PUT` 返回 400。列表从不包含已完成、已错过或已过期的任务：调度器会把其文件归档到 `agent_state/schedule/expired/`（见[结束的任务会归档](/schedules#结束的任务会归档)），所以这类任务只在仍有排队待发的触发、或移动失败时才会出现。

## Benchmark

Benchmark 接口属于[自进化工作台](/self-evolution-workbench)，由它的处理器提供，挂在装有该工作台的 Agent 的工作台接口下：`/api/projects/:projectId/agents/:agentId/workbenches/benchmark/api/`（新 Project 为 `default_agent`）。下面的路径省略了这个前缀。Project 的任何成员都可以调用每一条路由。每个装有该工作台的 Agent 各有一套 Benchmark，存放在这个工作台的数据目录里。在一个工作台内，一个 Benchmark 可以评估任意多个 Agent，每次评估都会记录它测试的 Agent（`agentId`；没有对应 Agent 的记录为 `null`）。汇总中的 `agentIds` 按这些 Agent 首次出现的顺序排列。

> [!WARNING]
> **不兼容变更。** Project 级的路由 `/api/projects/:projectId/benchmarks…` 已删除。工作台路由接受相同的请求，给出相同的应答与错误码，客户端改换前缀即可迁移，创建与删除也不再要求所有者身份。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/benchmarks` | Benchmark 的分数数据 |
| POST | `/benchmarks` | 手动创建 Benchmark |
| DELETE | `/benchmarks/:benchmarkId` | 删除 Benchmark 目录，包括其中的题目、清单和计分板（返回 204，不存在时返回 404） |
| POST | `/benchmarks/archive` | 从 zip 导入一个 Benchmark 包：`{dataBase64, overwrite?, origin?}`，或以 zip 本身为请求体并带 `?overwrite=1` → 201 `{benchmark}` |
| GET | `/benchmarks/:benchmarkId/archive` | 把已发布 Benchmark 的包导出为 zip |
| GET | `/benchmarks/:benchmarkId/cases` | Benchmark 的题目：每道题的 id 和题干 README 的标题；带 `?page=` 时每次读五道，并附 `total`。评分标准永远不会返回 |
| GET | `/benchmarks/:benchmarkId/cases/:caseId/files` | 浏览一道题的 `statement/` 目录 |
| GET | `/benchmarks/:benchmarkId/cases/:caseId/files/content` | 读取题干中的一个文件（`?path=`、`?preview=1`、`?download=1`） |
| GET | `/benchmarks/:benchmarkId/cases/:caseId/rubric/files` | 浏览一道题的 `rubric/` 目录 |
| GET | `/benchmarks/:benchmarkId/cases/:caseId/rubric/files/content` | 读取评分标准中的一个文件，参数与上一条相同 |
| POST | `/prompt` | 任务要发出的请求：`{kind, …}` → `{prompt, skills, required}`；`GET /prompt?kind=…` 以查询串接受同样的字段 |
| GET / POST | `/tasks` | 工作台页面发起的任务，从新到旧（`?benchmarkId=` 筛选）/ 记录一条：`{sessionId, kind, benchmarkId?, agentId, approvalMode}` → 201 `{task}` |

- `GET /benchmarks` 返回 `{benchmarks, dir}`：`dir` 是数据目录的绝对路径，每个条目另带自己的绝对路径 `dir`。它只列出含有 `benchmark_config.toml` 的目录；评估过程中删除 Benchmark 留下的目录没有这个文件，因此不会出现在列表里。每个条目都带 `status`（Skill 还在构建 Benchmark 时为 `draft`，校准未能完成时为 `failed`，其余情况为 `published`），清单里有的话还带日期版本 `version` 与来源 `origin`（`{kind, url?, ref?, path?, importedAt?}`，`kind` 取 `builtin`、`manual`、`agent`、`git`、`zip` 之一）；早先版本写下的清单两者都没有。清单不可用的 Benchmark 以目录名列出，按 `failed` 处理，带 `manifestError`（`{code, message}`，`code` 为 `benchmark_manifest_invalid` 或 `benchmark_id_mismatch`），不带 `version` 与 `origin`。文件系统层面读不了清单时，请求失败。
- `POST /benchmarks` 接受 `{id, title, description?, runs?, cases: [{id, title, statement, rubric}]}`，返回 201 和 `{benchmark}`。处理器会写入 `benchmark_config.toml`（含 `id`、`status = "published"`、当天的第一个版本与来源 `manual`）、一份 `evaluations: []` 的 `scoreboard.yaml`，以及每道题的 `statement/README.md`（以 title 为标题）和 `rubric/README.md`。id 的字符规则与 Agent id 相同，题目 id 以 `CASE-` 开头。如果目录已存在，路由返回 409 `benchmark_exists`。
- `POST /benchmarks/archive` 接受不超过 14MB 的 zip，`benchmark_config.toml` 与各个 `CASE-*` 目录放在 zip 根目录，或放在唯一一个以清单 `id` 命名的顶层目录里；清单放在根目录时没有目录替它命名，必须写明 `id`。顶层另有别的东西（包括 `scoreboard.yaml` 与 `.jobs/`）、顶层有以 `.` 开头的条目、含符号链接、条目名含控制字符或与另一条目只差大小写、某道题缺少 `statement/README.md` 或 `rubric/README.md`、清单会被列表判为不可用，或超出处理器写入时的上限（标题 1 到 200 个字符、描述不超过 2,000 个字符、每题运行次数不超过 1,000）时，返回 400（`benchmark_archive_invalid`、`benchmark_case_invalid` 或清单自己的错误码）；`status` 不是 `published` 时返回 400 `benchmark_not_published`。超过 14MB、单个文件 5MB 或合计 20MB 时返回 413 `benchmark_too_large`。处理器原样写入各题，清单写明 `id`、来源改写为 `{kind: "zip", imported_at}`、版本保持包里的值（包里没有就不带版本），并写入一份 `evaluations: []` 的 `scoreboard.yaml`。请求若用 `origin: {kind: "git", url, ref, path}` 指明包所取自的仓库文件夹（http(s) 链接、它解析到的 40 位提交号与文件夹路径），来源改记为带这些字段与 `imported_at` 的 `git`；其他形式的 `origin` 返回 400。id 已被占用时返回 409 `benchmark_exists`（`details.benchmarkId` 给出该 id），除非 `overwrite` 为 true——覆盖会替换整个目录，连同记分板与 `.jobs/`。`.jobs/` 里有还没有 `result.json` 的 trial，或有为 trial 打包的被测 Agent State（`*.agent-state.tar.gz`）时，评估仍在往那里写，覆盖改为返回 409 `benchmark_busy`。
- `GET /benchmarks/:benchmarkId/archive` 的文件名为 `<id>-v<version>.zip`（没有版本的 Benchmark 为 `<id>.zip`），内容是磁盘上原样的 `<id>/benchmark_config.toml` 与全部 `CASE-*` 子树，不含记分板、`.jobs/`、其他以 `.` 开头的条目与符号链接；这个 zip 可以原样经 `POST /benchmarks/archive` 导回。每个条目都带同一个固定时间，未改动的 Benchmark 再次导出得到的字节完全相同。`draft` 或 `failed` 的 Benchmark 返回 409 `benchmark_not_published`；清单不可用或超出导入所守上限的返回 409 与清单自己的错误码；不存在的返回 404，超出导入大小上限的返回 413 `benchmark_too_large`。
- 这些读取文件内容的路由采用与 Workspace 文件相同的内联加固；参见 [Workspace 文件响应](#workspace-文件响应)。
- `POST /prompt` 接受工作台某个表单的字段，`kind` 取 `create`、`import`、`evaluate`、`optimize` 或 `ask`，`language` 取 `en` 或 `zh`，它本身什么都不发出。`prompt` 写明 Benchmark 的绝对目录；`skills` 是要预选的 Skill，`required` 是任务离不开的那些。任务由页面自己经 `POST …/agents/:agentId/sessions` 与 `POST /api/sessions/:sessionId/tasks` 发起（见 [Session 创建与目录浏览](#session-创建与目录浏览)与 [Task 与插话](#task-与插话)）。也可以用 `GET /prompt`，但较长的请求可能放不进 URL。
- `GET /tasks` 只返回记录；各个对话的状态从 `GET /api/sessions/:sessionId` 读取。

## 组织（公司模式）

以下所有路径都位于 `/api/projects/:projectId/organizations` 之下。服务器的公司模式开关关闭时，每条路由都返回 `404` `company_mode_off`（参见[公司模式开关](#公司模式开关)）。任何 Project 成员都可以读写；只有 Project 的所有者可以删除组织。暂停（`status: paused`）让组织停下来，同时保留它的对话、员工、工位和工单。这些路由背后的文件见[公司模式](/company-mode)。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/` | 列出组织 / 创建组织 |
| GET / PATCH / DELETE | `/:orgId` | 组织概览 / 修改组织设置 / 删除组织（仅所有者） |
| GET | `/:orgId/chart` | 员工树，含每名员工的实时状态、工位和本期花费，以及组织的预算预警与暂停比例 |
| POST | `/:orgId/employees` | 招聘员工：已有 Agent 或新建 Agent |
| PATCH / DELETE | `/:orgId/employees/:agentId` | 修改员工 / 将员工移出组织 |
| GET / POST | `/:orgId/employees/:agentId/desk` | 工位会话（缺失时自动打开）/ 续期后的工位会话 |
| GET / PUT | `/:orgId/handbook` | 手册索引（`handbook/README.md`） |
| GET | `/:orgId/handbook/files` | 知识库文件，索引排在最前 |
| GET / PUT / DELETE | `/:orgId/handbook/files/<path>` | 按相对路径访问单个文档；索引不可删除 |
| GET | `/:orgId/file?path=<引用的路径>` | 组织消息里引用的文件，只读：须在手册、公共工作区或某位员工的工作区内，Project 配置和 Agent vault 一律拒绝 |
| GET / POST | `/:orgId/calendar` | 全体员工的事件和运行状态 / 创建事件 |
| GET / PUT / DELETE | `/:orgId/calendar/:agentId/:name` | 单个事件 |
| GET / POST | `/:orgId/tickets` | 按列组织的看板，附无法解析的文件 / 创建工单 |
| GET / PUT | `/:orgId/tickets/:ticketId` | 工单详情 / 更新工单 |
| POST | `/:orgId/tickets/:ticketId/move` | `{status, reason?}`；移动到 `rejected` 时必须给出原因 |
| POST | `/:orgId/tickets/:ticketId/undo-move` | 撤销你的一次移动：`status` 是移动前所在的列，`movedAt` 是它在 `history` 中那条记录的 `at`。返回 `ticket` 和 `told`（巡检已经列出这次移动的员工）。这次移动已不是工单的最后一次改动时返回 `409 ticket_changed` |
| POST | `/:orgId/tickets/:ticketId/block` | `{reason, by?}`，`by` 是工单 id 或主体；工单仍留在原列 |
| POST | `/:orgId/tickets/:ticketId/unblock` | 解除阻塞 |
| POST | `/:orgId/tickets/:ticketId/progress` | `{text}`：向 `## Progress` 追加一句纯文本 |
| POST | `/:orgId/tickets/:ticketId/start` | `{agentId?, message?, workspace?}` → 202 `{sessionId}`：启动工单会话 |
| POST | `/:orgId/tickets/:ticketId/attach` | `{sessionId}`：把已有会话登记为贡献会话 |
| GET / POST | `/:orgId/channels` | 调用者可见的频道，`default_channel` 在最前 / 打开一个频道 |
| GET / PATCH | `/:orgId/channels/:channelId` | 频道和成员 / 重命名、修改 `purpose`、设置 `archived` |
| POST | `/:orgId/channels/:channelId/members` | `{principal}`：添加成员 |
| DELETE | `/:orgId/channels/:channelId/members/:principal` | 移除成员 |
| GET / POST | `/:orgId/channels/:channelId/messages` | 一天的消息，附调用者的未读数和提及数 / 发送消息 |
| POST | `/:orgId/channels/:channelId/read` | `{upTo}`：调用者在此频道的已读游标 |
| GET | `/:orgId/finance` | 每名员工的花费（自身及沿汇报线累计）和每个工单的花费（沿 `Parent` 逐级汇总）、每日趋势、告警，以及组织的预算预警与暂停比例；`?period=yyyy-mm` |
| GET | `/:orgId/sessions` | 组织的工位会话，以及按工单分组的工单会话。工位会话启用了消息绑定时，这一行也带上它的 `messagingChannel`，与会话自己的行一致 |

### 调用者身份

写操作的请求体可以携带 `agentId` 和 `sessionId`，分别对应发起调用的员工和会话；CLI 会从 `PENGUIN_AGENT_ID` 和 `PENGUIN_SESSION_ID` 自动填入这两个值。文件里因此记录的是员工，而不是 token 对应的用户：`agentId` 指向员工时以 `agentId` 为准，否则由会话决定。频道读取和成员 DELETE 没有请求体，所以改用查询参数 `?agentId=` / `?sessionId=` 传入同一对值。只有携带本地 API token 的请求，服务器才会认可这两个字段；员工就是这样以自己的身份、而不是以登录者的身份得到响应的。

### 组织

- `POST /` 接收 `{orgId, mission, name?, timezone?, workspace?, model?, ceoBudget?, language?}`，返回 201 和组织详情。创建组织的同时会创建 CEO Agent，并以一次初始化运行打开它的工位。id 或 CEO 的 Agent id 已被占用时，路由返回 409。CEO 的组织架构条目以 `workspace: ceo` 写入，也就是共享 Workspace 下的一个分区，其他员工也都是这样。
- `ceoBudget` 是 CEO 的月度预算，单位为美元，写入 CEO 在 `org_chart.yaml` 中条目的 `budget`。不能为负数，默认 100。预算沿累计线比较，所以这个值是全公司的上限。
- `language` 取 `zh` 或 `en`，是组织所有产出内容的工作语言。省略时根据使命判断。
- `GET /:orgId` 返回概览：设置、看板计数、今日日程、待办事项、全员频道的最近消息、`inbox` 和告警。设置里始终带有生效的 `language`；文件里没有记录时，从使命推断得出。
- `PATCH /:orgId` 修改名称、使命、`status`（`active` / `paused`；暂停会停止所有自动触发器）、`approvalMode`、`timezone`、`language` 和各项阈值。
- `DELETE /:orgId` 仅限所有者（成员得到 403）。它把组织目录移入 Project 的回收目录 `organizations/.trash/<orgId>-<时间>/`，移回原处即可恢复。带 `?deleteAgents=1&agentIds=a,b` 时（`agentIds` 是调用方确认框列出的待删 Agent），随后把列出的每名员工的 Agent（包括 CEO 的）永久删除，与 `DELETE /api/projects/:projectId/agents/:agentId` 删除单个 Agent 完全一样。带 `deleteAgents=1` 却没有 `agentIds` 时返回 400，什么都不删除。返回 200 `{orgId, deletedAgents: [{agentId, deletion}], keptAgents: [{agentId, reason}], failedAgents: [{agentId, code, message}]}`。没有删除的员工都保留并注明 `reason`：`builtin`；本 Project 另一个组织也雇用它时为 `employed_elsewhere`；另一个组织的 `org_chart.yaml` 无法读取期间，所有员工都为 `employment_unknown`，这些组织列在响应的 `unreadableCharts` 中（`GET /agents` 在列表旁也带同一字段）；不在 `agentIds` 里时为 `not_confirmed`，例如确认框显示之后才招募的员工。`agentIds` 中不是本组织员工的 id 会被忽略。删除被拒绝的 Agent（文件夹被其他程序占用，或期间又被招募）连同错误列在 `failedAgents` 中，其余 Agent 照常删除。不带这个参数时三个列表都为空，员工全部保留为 Agent。

组织和频道的 id 提议由 Project 级路由给出，即带 `kind: org` 或 `kind: channel` 的 `POST /api/projects/:projectId/suggest-id`，见[语义化 id 提议](#语义化-id-提议)。

### 员工

- `POST /:orgId/employees` 招聘已有 Agent 时传 `{agentId}`，新建 Agent 时传 `{newAgent: {agentId, name?, description?, plugins?}}`；另外还可以带 `title`、`reportsTo`、`workspace?`、`budget?`、`duties?` 和 `model?`。
- `workspace` 缺省为以员工 Agent id 命名的子目录，因为共享 Workspace 的根目录存放共享输入，不属于任何人的工位。相对路径 `workspace` 会先规范化（`./hr` → `hr`），再在共享 Workspace 下创建。绝对路径必须已经存在。包含 `..` 而逃出共享 Workspace 的路径返回 400 `invalid_workspace`。
- `PATCH /:orgId/employees/:agentId` 修改职位、上级、Workspace（创建与校验规则和招聘时相同）、预算（传 `null` 即清除）、职责和模型。
- `DELETE /:orgId/employees/:agentId` 将员工移出组织：下属上移，改归这名员工的上级管理。CEO 不能移出组织。

### 日程

`POST /:orgId/calendar` 接收 `{agentId, name, prompt, enabled, startAt, period?, endAt?, title?}`，返回保存后的事件，外加提示性的 `warnings`，每条警告一行：

- 另一名员工有周期事件的开始时间落在同一分钟
- 同一员工已有相同周期的第二个周期事件
- 周期事件从 `now` 时刻开始

警告不会阻止写入。`PUT /:orgId/calendar/:agentId/:name` 的响应与创建时一致，同样包含 `warnings`。

### 工单

- `POST /:orgId/tickets` 接收 `{title, goal?, acceptanceCriteria?, body?, owner?, parent?, notify?, priority?, due?, slug?}`。
- `owner` 是唯一的责任主体：员工（直接写 Agent id，或 `agent:<id>`）或 Project 成员（`user:<id>`）。缺省为调用者。不传 `notify` 时，负责人一人就是整份 `notify` 列表，但前提是负责人为员工，这样人不会因为自己名下的工单被 @。谁提交了工单，记录在 `history` 的 `created` 条目里。
- id 的 slug 优先取 `slug`，它必须是由连字符连接的小写英文单词（否则返回 400）。不传 `slug` 时从标题提取。标题凑不出两个单词时，交给 Project 的模型处理；模型也失败时，返回 400 `slug_required`，让调用者自己指定 slug。
- `GET /:orgId/tickets/:ticketId` 返回 frontmatter 字段、正文各节、纯文本形式的 `progress`、`history`、贡献会话、子工单和逐级汇总的成本。
- `PUT /:orgId/tickets/:ticketId` 接收 `{title?, owner?, parent?, notify?, priority?, due?, goal?, acceptanceCriteria?, result?}`。`owner` 不接受 `null`：工单始终有负责人，负责人可以更换，但不能取消。`parent` 和 `due` 接受 `null`，用于清空这两项。
- `POST …/progress` 会记录这句话是谁写的、何时写的，并在 `history` 末尾追加一条 `progress` 条目。

`POST /:orgId/tickets/:ticketId/start` 为一名员工启动工单会话，并记入工单的 `sessions` 和 `history`。这是唯一一条 `agentId` 不代表调用者身份的路由：它指定会话以哪名员工的身份运行。谁可以启动会话，取决于调用者：

- 人可以在任何工单上启动会话。`agentId` 指定员工，缺省为负责人。
- 以员工身份写入的调用者（用自己的 `sessionId` 发请求的工位会话或工单会话），只能为自己负责的工单启动会话。对别人的工单，或没有员工负责人的工单，会收到 403 `not_ticket_owner`。
- 负责人也可以传 `agentId`，把一位同事拉进自己负责的工单。

### 频道

- `GET /:orgId/channels` 列出调用者能看到的所有频道：人可以看到全部，员工只看到自己加入的。
- `POST /:orgId/channels` 接收 `{channelId, name?, purpose?}`，返回 201 和新建的频道，创建者是唯一成员；id 已被占用时返回 409。
- `PATCH /:orgId/channels/:channelId` 只有人可以设置 `archived`，`default_channel` 则任何人都不能归档。
- `POST …/members` 允许任何成员邀请 `agent:<id>` 员工或 `user:<id>` Project 成员。人可以添加自己，员工不行。添加的已是成员时不做任何改动，返回 201。
- `DELETE …/members/:principal` 允许任何人移除自己，人还可以移除任何人；员工只能移除自己。移除非成员时不做任何改动，返回 204。
- `GET …/messages` 接收 `?date=yyyy-mm-dd`，缺省为组织时区的今天。`POST …/messages` 发送 `{text, refs?}`；提及对象从文本中解析，且必须都是频道成员。

`system` 消息在英文 `text` 之外还带一个 `notice`：包含 `kind` 和字符串 `params`，客户端据此用读者的语言渲染这句话。在这个字段出现之前写入的消息没有 `notice`。`kind` 取 `employee_joined`、`employee_left`、`channel_created`、`channel_archived`、`channel_unarchived`、`channel_joined`、`channel_invited`、`channel_left`、`channel_removed`、`budget_warned`、`budget_paused` 之一，或遗留的 `ticket_blocked`、`ticket_done`、`ticket_rejected` 之一。现在已经没有任何代码会写入遗留 kind，保留它们只是为了让磁盘上已有的消息仍能正常渲染。

频道错误：

| 代码 | 状态码 | 含义 |
| --- | --- | --- |
| `channel_not_found` | 404 | 频道不存在；不可能属于任何频道的 id 也返回这个错误 |
| `channel_exists` | 409 | 频道 id 已被占用 |
| `channel_archived` | 409 | 频道已归档，取消归档前不接受写入 |
| `not_a_member` | 403 | 非成员却读取、发言或邀请，或员工尝试只有人才能执行的操作 |
| `all_hands_immutable` | 400 | 归档 `default_channel` 或修改它的成员 |
| `mention_not_member` | 400 | 消息提及的主体不是频道成员；不写入任何内容 |
| `invalid_principal` | 400 | 主体格式不正确 |

### 事件与触发

公司模式会在用户事件流 `GET /api/events` 上发布 `org_run`、`org_channel`、`org_ticket` 和 `org_budget`；参见[流式传输（SSE）](#流式传输sse)。

只有三件事会驱动工位会话：日程事件、频道里的 @ 提及，以及有人跟它说话。CEO 在创建时的初始化运行是唯一的例外。

写工单不会触发运行。`move`、`block`、`unblock` 以及通过 `PUT /:orgId/tickets/:ticketId` 变更负责人，都会记入工单文件，并以 `org_ticket` 事件发布，同时排入相关员工的队列。员工的下一次日程事件触发时，会在正文的 `## Since your last sweep` 之下逐行列出这些变更，一条变更占一行。组织或员工暂停时，队列依然保留，由最终触发的那次巡检送达。员工离开组织时，它尚未投递的行也随之删除。

## Session 创建与目录浏览

以下路径省略了 `/api/projects/:projectId` 前缀。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/agents/:agentId/sessions` | 列出 Agent 的 Session 及运行状态，不论由哪个客户端创建；`excludeOrg=1` 则只要用户自己的那些 |
| POST | `/agents/:agentId/sessions` | 创建 Session：`{modelId?, provider?, workspace?, approvalMode?, sandbox?, noLooserThan?, messageKey?, client?, source?}` → 201 `{session}` |
| GET / POST | `/sessions/archive` | 统计 / 归档一个 Workspace 的 `active` Session（见下） |
| GET | `/dirs?path=` | Workspace 选择器背后的服务器端目录浏览器 |
| POST | `/dirs/access` | 桌面端：请 shell 以应用自身的身份读一次 macOS 拒绝的目录，让 macOS 询问用户：`{path}` → `{granted, packaged}` |
| GET | `/dir-skills?path=` | 目录所带的 Skill，用于导入到新 Agent |
| GET | `/workspace-files?workspace=&path=` | 还没有 Session 可寻址时，**文件浏览**面板对一个目录的浏览（见下） |
| GET / PUT / DELETE | `/workspace-files/content?workspace=&path=` | 读取、写入或删除该目录里的文件 |
| POST | `/workspace-files/create?workspace=` / `/workspace-files/move?workspace=` | 新建文件或文件夹（服务无权写入处返回 403 `dir_write_denied`）/ 移动 |
| GET | `/workspace-files/search?workspace=&q=` | 按条目名搜索该目录 |
| POST | `/workspace-files/reveal?workspace=&path=` | 在机器自带的文件管理器中显示文件 |

- Session 列表接受可选查询参数。`limit` 和 `offset` 用于分页（`offset` 必须搭配 `limit`）。`category`（`active` 或 `archived`；`background` 返回 400）先过滤再分页；`workspaceGroup` 只保留一个 Workspace 的会话。`counts=1` 会在响应里附加 `counts`（整个列表按类别的总数，与取哪一页无关）、`workspaceCounts`（按 Workspace 路径统计的同类总数）、`workspaceLatest`（每个 Workspace 最新 Session 的创建时间）、`workspaceLatestActive`（每个 Workspace 中 `active` Session 的最近活动时间）和 `archivedAtWork`（用户自己归档、此刻仍在运行的 Session，与类别和取哪一页无关：归档不会停止工作，它们要用户确认的事仍在等着）。不带分页参数时，返回完整列表。
- `order` 决定列表顺序：`created`（默认）按创建时间从新到旧；`activity` 按 `lastActiveAt` 从新到旧，时间相同时按 `sessionId` 降序，两者都按码点比较而非按区域设置排序。在 `order=activity` 下，`before=<lastActiveAt>,<sessionId>` 搭配 `limit` 以游标代替 `offset` 分页：只返回严格排在这个键之后的行，通常就是客户端已显示的最后一行。两页之间变为活跃的 Session 会移到游标之前，因此不会被再次返回，也不会让其他行漏掉。`before` 未搭配 `order=activity`、与 `offset` 同时出现、缺少 `limit`，或在第一个逗号处拆开后不是日期加合法 id，均返回 400。
- `excludeOrg=1` 会把组织的工位会话、工单会话和子 Session 一并移出这一页以及 `counts=1` 的总数，这正是开发模式的列表所要的。取其他值返回 400。
- `GET /sessions/archive?workspaceGroup=` 说明此刻归档一个 Workspace 会归档什么，不分 Agent：`{count, running, waiting, asOf}`，`running` 是正在工作的 Session 数，`waiting` 是等待审批的 Session 数。`POST /sessions/archive` 接受 `{workspaceGroup, until?}`，归档它们并返回 `{done, kept?}`，不会停止任何运行。把统计返回的 `asOf` 作为 `until` 传入时，此后创建或取消归档的 Session 不受影响，其 id 列在 `kept` 中。不带 `until` 则归档全部 `active` Session。
- 创建时 `modelId` 和 `provider` 必须成对出现：要指定模型就传完整一对，两个都省略则使用 Project 的默认模型。只传一个返回 400。
- 显式传入的 `workspace` 必须是已存在的目录，永远不会自动创建。省略时自动创建一个临时 Workspace。不传 `approvalMode` 时，Session 依次取 Project 的[默认审批模式](/configuration#新对话默认值)、沙箱打开时默认预设的询问模式、`allow-all`。`noLooserThan`（`{approvalMode?, sandbox?: {mode?, network?}}`）写明发送者当时看到的权限：即使默认值此后变得更宽松，Session 也按它或更严格的权限开始。`shownApprovalMode` 是 `noLooserThan.approvalMode` 的旧名；同时传了 `approvalMode` 时不起作用。
- `client` 是记录在数据行上的来源提示：CLI 发起的请求为 `"cli"`，默认 `"web"`。组织的工位会话和工单会话由服务器自己写入 `"org"`，Agent API 的运行新建的 Session 由服务器写入 `"api"`，这两个值客户端都不能发送。`excludeOrg` 用它剔除 `org` 行，Agent API 只延续 `api` 行；见 [Agent API](/agent-api#会话)。Trace 未记录 `source` 的 `"org"` 行（旧版本写下的，或尚未运行过的）读作 `company` 会话。
- Session 的 `source` 表示它是哪一类会话（见 [session_meta](/amsp-records#sessionmeta)），它与用户的归档标记一起决定 Session 的类别。`subagent` 与 `company` 会话无论标记如何都不属于任何类别，因此带 `category`、`workspaceGroup` 或 `counts=1` 的请求会把它们移出这一页和所有总数，只有不带这些参数的完整列表才返回它们。其余的会话，用户归档的，或 `source` 为 `api`、`schedule`、`cli`、`workbench` 且用户没有取消归档的，为 `archived`；否则为 `active`。取消归档会写入一个保留标记，之后的运行从不清除它，所以用户取消归档过的程序会话保持 `active`，直到再次被归档。这条规则在每次读取时计算，不改写磁盘上的任何内容；Session 信息中的 `archived` 就是它的结论。Trace 开头尚未读过的行不带 `source`，按 `active` 计。
- 创建时 `source` 只接受 `"cli"`，由 `penguin run` 发送；其他来源只由服务器自己写入，省略时创建 `user` 会话。已停用的 `"benchmark"` 仍然接受，按 `"cli"` 处理。
- `GET /dirs` 省略 `path` 时从主目录开始；显式传入的 `path` 必须是绝对路径。响应为 `{path, parent, entries, platform}`：每个条目带 `kind`（`dir` 或 `file`）与 `mtime`；在 Windows 上，系统隐藏的条目（带隐藏属性，如 `AppData`、`NTUSER.DAT`）另带 `hidden: true`，只写盘符如 `D:` 即视为其根目录 `D:\`。请求主目录并带 `places=1` 时，另附选择器左栏所需的两项：`standardFolders`（桌面、文档、下载、图片，按该机器自己的规则取得——Windows 的已知文件夹、Linux 的 XDG 用户目录；读取失败时省略）与 `locations`（Windows 的各盘符、macOS 的各卷、Linux 的根目录及 `/media`、`/run/media`、`/mnt` 下的挂载点，各带 `kind`，有名称时带 `label`）。服务无权读取的目录返回 `403 dir_permission_denied`，不再按空列表返回；在 macOS 上这通常是用户尚未授予的「文件与文件夹」权限。
- `POST /dirs/access` 是桌面端 Workspace 选择器里的**允许访问**。macOS 只替它认定为读取责任方的应用询问桌面、文稿与下载的访问权限，因此由桌面 shell 的主进程把绝对路径 `path` 读一次，响应要等用户作答后才返回。`granted` 表示这次读取是否成功（非 macOS 平台不读取，恒为 `true`）。`packaged` 为 `false` 表示这是从终端启动的开发实例，macOS 把它的读取记在该终端名下。`path` 不是绝对路径时返回 `400` `dir_not_absolute`；服务器没有可询问的桌面 shell 时返回 `503` `shell_unreachable`；shell 在 120 秒内没有应答时返回 `504` `timeout`。只有桌面应用自己的窗口可以调用，其他会话返回 `403` `desktop_shell_only`。
- `GET /dir-skills` 只读取绝对路径下的 `<path>/.agents/skills` 和 `<path>/.claude/skills`，响应为 `{path, skills}`。没有 Skill 的目录返回空列表。参见 [Agent](#agent) 一节中的 `POST /agents`。
- `/workspace-files` 对 `workspace` 里以绝对路径指定的目录执行 [Workspace 文件](#workspace-文件)中的那组操作，供还没有 Session 的页面使用：新建对话页选定的文件夹，以及侧栏 Workspace 分组的**打开文件浏览**。响应与 Session 路由完全相同。调用方需要有该 Project 的访问权——也就是能在该目录下创建 Session 的同一种权限；`workspace` 必须是已存在的目录，校验口径与在该目录创建 Session 时相同（否则返回 400 `workspace_not_found`）。每个 `path` 都像对 Session 一样被限制在该目录内。这里没有预览跳转，因为预览令牌绑定 Session：目录里的 HTML 以 `preview=1` 在同源沙箱中预览。其他机器上的目录经该机器的 `/server/<machineId>` 代理访问。

## 用量与 Trace（Agent 级别）

以下路径省略了 `/api/projects/:projectId` 前缀。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/usage` | 用量统计 |
| GET | `/usage/model-totals` | 每个模型的历史累计 Token 总量；不接受任何过滤参数 |
| GET | `/usage/errors` | 错误详情表的一页，按时间倒序：→ `{items, total, rows}` |
| DELETE | `/usage/errors` | 按当前过滤条件清空错误表：→ `{deleted}`（仅限 Project 所有者） |
| GET | `/agents/:agentId/traces` | Trace 文件，按日期 → Session 逐级下钻 |
| GET | `/agents/:agentId/traces/:sessionId/:index` | 读取 Trace 事件（`offset` / `limit` 分页，由按文件维护的行索引提供） |
| GET | `/agents/:agentId/traces/:sessionId/:index/analysis` | Trace 性能分析 |
| GET | `/agents/:agentId/traces/:sessionId/:index/download` | 下载原始 Trace 文件（JSONL 附件） |
| POST | `/agents/:agentId/traces/import` | 导入 Trace 文件，生成的 Session 采用 Project 的审批模式：`{dataBase64}` → `{sessionId, index, date}` |

`GET /usage` 接受以下查询参数：

| 参数 | 说明 |
| --- | --- |
| `from`、`to` | 日期范围，格式 `yyyy-mm-dd` |
| `fromTs`、`toTs` | 限定滑动窗口起止的 ISO 时间戳。必须成对传入；`minute` 粒度时必填 |
| `groupBy` | `date`、`agent`、`model` 或 `session`；默认 `date` |
| `granularity` | 时间序列精度：`minute`、`hour`、`day`、`week` 或 `month`；默认 `day`。范围与精度的组合过大时会拒绝请求 |
| `agentId`、`provider`、`modelId` | 过滤条件 |

- `GET /usage/errors` 接受 `offset`、`limit`、同样的 `from` / `to` / `fromTs` / `toTs` / `agentId` 过滤条件，以及可选的 `kind`（`unexpected` 或 `expected`）。
- 错误表把同一天里来源、错误码、分类和消息都相同的记录合为一行，带上次数 `count`、最近一次的时间 `ts` 和首次的时间 `firstTs`。`offset`、`limit` 和 `rows` 按行计；`total` 和仪表盘的汇总数字按记录计。`GET /usage` 与 `GET /usage/errors` 都接受可选的 `utcOffsetMinutes`，即读者所在时区相对 UTC 向东的分钟数（−840 到 840），它决定「同一天」按哪一天算；不传时按服务器自己的日期。
- `DELETE /usage/errors` 接受与读取相同的过滤条件（`from` / `to` / `fromTs` / `toTs` / `agentId`），但不接受 `kind`，因为面板上没有这个控件。这里 `from` 和 `to` 都必填（否则返回 400），因为少一个边界，清空的就是整段历史，而不是过滤后的一部分。清空的范围与调用者读取的范围完全一致：管理员清空时，也会删掉只有管理员读取才能看到的未归属行；成员清空时则永远不会。
- `GET /agents/:agentId/traces` 还接受 `limit` 和 `offset` 分页，以及 `category`（必须搭配 `limit`），用于只列出某一类别的 Session。分页列表使用与 Session 列表相同的两个类别，不含不属于任何类别的 `subagent` 与 `company` 会话；不带 `limit` 的完整目录列出所有 Trace。
- 任何成员都可以下载 Trace。导入只有所有者能做，与用包覆盖 Agent 一样，上限 14MB。导入的文件必须是有效的 Trace JSONL，首条记录必须是 `session_meta`，`session_id` 须可安全用作文件名。session id 与 Agent 已有的重复时拒绝导入（409 `trace_session_exists`），所以导入的文件总是成为新 Session 的 index 001，按首条记录的时间戳存入对应的本地日期目录。

## Session 级端点

下面这些路径省略了 `/api/sessions/:sessionId` 前缀。Session 和 Trace 背后的存储模型见 [Session 与 Trace](/sessions-and-traces)。

这里的每条路由都遵循两条约定。调用方无权访问的 Session 返回 `404` `session_not_found`，因此不会暴露它是否存在；唯独管理员得到 `403` `session_forbidden`——本服务端以机器的管理员身份读取机器，拒绝不能被当成删除。一个 Session 同一时间只能运行一个 Task 或一次压缩：冲突的请求返回 409（`task_in_progress` / `compacting`）。

### Session 与历史

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/` | Session 信息 |
| PATCH | `/` | 更新 Session：`{approvalMode?, sandbox?, thinkingLevel?, archived?, title?}` |
| DELETE | `/` | 删除 Session，连同它的 Trace、暂存文件和子 Agent Session |
| GET | `/messages` | 记录历史，全量或按 Task 窗口 |
| GET | `/trace-image?file=&ordinal=[&i=]` 或 `?name=` | Trace 记录中的一张图片，即分窗 `/messages` 页引用的图片；或按 `name` 返回 Session 存入其 scratchpad 的用户图片 |
| GET | `/stream-image/:digest` | `/stream` 上记录以链接指向的一张图片，按其 data URL 的 SHA-256 命名 |
| GET | `/history-lines` | 历史流的机器一侧：窗口的信封与布局，随后是调用方缺少的 Trace 行 |
| GET | `/trace-body?ref=` | 历史窗口折叠掉的一个值，完整取回（流） |
| POST | `/fork` | 在一条已完成的助手回复之后分叉空闲的 Session：`{position: {fileIndex, ordinal}, atMs?}` → `{session}` |
| GET | `/stream` | SSE 事件流；见[流式传输（SSE）](#流式传输sse) |
| GET | `/amsp` | 该 Session 的 AMSP 流：只有记录和 `ping`，不含 `/stream` 另加的服务器事件 |
| GET | `/approvals[?wait=]` | 等待决定的工具调用：`{approvals: [{tool_call, origin?}]}` |
| GET | `/context` | 当前模型上下文的组成，以及压缩将从哪里开始 |
| GET | `/goal` | 当前 Session 最近一次目标运行 |

- `GET /` 返回 Session 的信息。与列表行不同，单个 Session 的响应还带 `tracePath`，即最新 Trace 文件的绝对路径。`orgId` 标记公司模式缓存持有的会话（工位会话，或这个组织某个工单的贡献会话）；普通 Session 一律不带这个字段，列表路由同样会设置它。
- `PATCH /` 先校验全部字段再写入任何一个，`sandbox` 选择（`{mode?, network?}`）也在其中：非管理员选的档位比服务端的沙箱设置更宽时为 `403` `sandbox_forbidden`，本机没有后端能实施的档位为 `400` `sandbox_unsupported`；被拒的请求什么都不落盘，`approvalMode` 与 `title` 也不例外。Session 的 `sandbox` 视图里，`presets` 中比服务端设置更宽的行带 `aboveCeiling: true`（只出现在响应里），与这条拒绝用同一次比较：非管理员选这样的行会被拒绝。子 Agent 的 Session 返回的是它实际运行的模式，不会比父 Session 的更宽松：传入更宽松的 `approvalMode` 为 `409` `approval_follows_parent`，应改在父 Session 上修改。
- `PATCH /` 带 `title` 设置手动标题，自动生成的标题不会取代它。连续空白（含换行与制表符）存为一个空格，结果须为 1–120 个字符；含控制字符，或双向嵌入、覆盖、隔离字符（U+202A–U+202E、U+2066–U+2069）时为 `400` `invalid_title`。
- `PATCH /` 带 `thinkingLevel` 会把这个思考等级持久地固定到这个 Session，从下一次 LLM 请求开始生效。思考等级是软性限制：可以在上下文中途更改，代价是损失供应商已缓存的上下文，因此等级选择器会建议先压缩。固定后的等级以 `SessionInfo.thinkingLevel` 返回；没有这个字段说明从未固定等级，此时采用 Agent 配置。
- `PATCH /` 带 `archived: true` 归档 Session；带 `archived: false` 取消归档，并让它留在侧边栏：由程序打开的 Session 此后再运行也保持 `active`，直到再次被归档。两者都以 `session_archived` 宣告。`subagent` 与 `company` 会话不在任何列表中，对它们设置 `archived` 返回 `409` `session_not_listed`。运行、恢复、定时任务投递或消息接入都照常作用于已归档的 Session，且不会取消归档。
- `DELETE /` 先中止运行中的 Task，再移除 Session 的 Trace 文件、暂存文件、索引行和消息渠道绑定。它派生的子 Agent Session（由其 Trace 中的 `subagent` 记录找出）按同样的方式一并删除。每删除一个 Session 都以 `session_deleted` 宣告。
- `GET /messages` 不带参数时返回完整的记录历史。`tailLimit=n` 改为读取最新的 n 个按 Task 对齐的单元，`before=<cursor>&limit=n` 读取某个游标之前的 n 个单元。两种形式互斥，`n` 在 1 到 1000 之间，`limit` 默认为 200。窗口还受 4 MiB 的序列化大小约束，窗口内展开的子会话记录一并计入：加入某个单元会超出时就在它之前收口，所以窗口的单元数可能少于请求的数量，此时同样带 `before` 游标。单个单元本身超过 4 MiB 时在步与步之间切开，切点是带着上一次请求的工具输出发出的 `request_begin`，工具调用与其输出不会分开；此时窗口从该 Task 中途开始，并带 `taskStartedAt`，即该 Task 开始的时刻。子会话指针只在其整棵子树仍放得下时才展开，否则保留 `subagent` 记录，其 Token 用量计入 `prior.subagentTokens`。不带参数的完整读取到 256 MiB 即停止，应答 `413` `history_too_large`，`history` 流则在其 `error` 事件中给出同一错误码。内置 Web App 打开一段对话时先显示最近 20 轮，每次滚动到顶部再加载 20 轮。窗口式响应带 `page`，包含下一页的游标（`before`）、窗口之前的轮数（`earlierTurns`）、窗口按切分时的口径所含的 Task 数（`units`：一次 Prompt 连同其图片算一个，逐页加载到 N 个 Task 的客户端由此与 `tailLimit` 计数一致）、此前累计的统计（`prior`），以及窗口起点所在上下文的模型（`contextModel`）：Session 可以在上下文之间切换模型，而从某个上下文中途开始的窗口并不包含记录其模型的那条 `session_meta`。Task 运行期间，响应还会带 `live`，`live=run` 则要求它的运行接续形式；见 [GET /messages 上的 live 字段](#get-messages-上的-live-字段)。
- 窗口式响应中的图片按引用下发。在带 `tracePosition` 的记录里，PNG、JPEG、GIF 或 WebP 的 `data:` URL（无论是用户的 `image_url`，还是工具输出 `images` 中的一项），以及记为 `penguin-file:<文件名>`（Session scratchpad 中的文件）的用户 `image_url`，会被替换为 `/api/sessions/:sessionId/trace-image?file=<fileIndex>&ordinal=<ordinal>`，`images` 的第 k 项再加 `&i=<k>`。这条路由返回解码后的图片，带图片自身的类型、`Cache-Control: private, max-age=31536000, immutable` 和 `X-Content-Type-Options: nosniff`。对 `penguin-file:` 记录，它从该 Session 自己的 scratchpad 读取文件，仅当文件确在该目录内（不允许路径穿越，不允许经软链接越出）且字节属于上述四种类型时才应答。记录中没有对应图片或文件已不存在时返回 404 `trace_image_not_found`，参数缺失或格式不对时返回 400。子 Agent 的消息、其他类型的图片以及全量读取都保留记录中的原值。`trace-image?name=<文件名>` 按文件名返回 Session 存入其 scratchpad 的用户图片，包含规则与类型同上，带 `Cache-Control: private, no-cache`；名称不是单纯的文件名或指向的不是可返回的图片时返回 404，同时带 `file`、`ordinal` 或 `i` 时返回 400。Agent API 在没有 Trace 位置可用时下发这种形式：全量读取、`live`，以及流上的帧（含此处的 `GET /amsp` 流）。
- `GET /stream-image/:digest` 返回 `/stream` 以链接写出的图片（见[传输格式](#传输格式)），类型、缓存与 `nosniff` 响应头与 `trace-image` 相同。digest 是该图片 `data:` URL 的 SHA-256，小写十六进制。Session 的通道在内存中最多保存 16 MiB 这类图片并直接应答；对已放掉的图片，路由按记录的时间戳读取该记录所在的 Trace。通道从未链接过的 digest 返回 404 `stream_image_not_found`，Trace 中没有内联副本的图片也是如此（用户的输入图片在 Trace 中记为指向 Session scratchpad 的 `penguin-file:` 引用；对话页改从其 `[attached image: …]` 行显示它）。链接与通道同存亡：通道被回收（空闲、无订阅、30 分钟）或服务器重启之后，链接返回 404，从那之前续接的流会收到 `resync_required`。
- `GET /history-lines` 是本服务端读取已连接机器上 Session 所用的接口（经 API 套接字调用；每个服务端都为自己的 Session 应答）。它恰好接受 `tailLimit=n`、`before=<游标>&limit=n`、`full=1`、`body=<ref>`、`fill=only[&file=<键>]` 之一，另可带 `budget=<字节>`（窗口的字节预算，按图片引用、正文折叠后的形态计，窗口展开的子 Agent 会话记录一并计入）、`fill=1`（交付窗口后继续发送该 Session 的其余各行）与 `have=`（base64url 编码的 JSON：每个 Trace 文件的 inode 与设备号（十进制字符串）、创建时间、调用方持有的每一段 `[lo, hi)` 及其首尾的散列，以及只持有一部分的行）。流在读取任何内容之前就开始并发出节拍。随后依次为 `window`（`/messages` 随记录附带的信封、该 Session 及其子 Agent 会话的 Trace 文件、窗口在其上的布局、重记录的折叠形态与各阶段总量；超过一帧时改为若干 `window-part`，各段文本拼接即其 JSON）、`lines` 与 `part`（只发整行，最新的段在前，超过一帧的单行拆成若干片，每片注明所属行的起点）、`ready`、只持有一部分的行的余下部分（只有窗口自身的轻行才在 `ready` 之前发）、重行与补齐部分，最后是 `done`。每个事件至多 32 KiB 文本。inode 相同、且双方都知道创建时间时创建时间也相同，才是调用方复制的那个文件（设备号从不比较，创建时间等于变更时间的视为未知）；不是同一文件，或大小、区段边界、序号、锚点不符时，标为 `reset` 并从头重发；只持有一部分的行若不符，只把该行整行重发。流开始后才发现无法应答的（`body` 的 ref 不指向该 Session 的行）以 `error` 事件结束。早于这条路由的服务端在套接字上答 `421` `not_on_socket`。无权读取该 Session 的管理员（本服务端读取机器所用的身份）在这里与 `trace-body` 上得到 `403` `session_forbidden`，拒绝因此不会被当成删除；其他无权读取的用户与所有 Session 路由一样得到 `404` `session_not_found`。
- `GET /trace-body?ref=` 以流的形式取回历史窗口折叠掉的一个值（超过 16 KiB 的工具输出、图片、工具调用参数中的长字符串或思考文本，由 `elided` 条目的 `ref` 指明），事件为 `progress`、`part`（`{windowId, offset, text, last}`）与 `done`。ref 本身不授权任何读取：只有其 Agent 与 Session 都是合法 id，且其 Session 就是该 Session 或其历史展开所及的子 Agent 会话时才应答，行从该 Session 自身索引定位到的文件中读取；其余一律 404 `trace_body_not_found`。
- `GET /context` 返回当前模型上下文的各个组成部分，外加 `compactionThreshold`：上下文达到多大（以 Token 计）时，Session 的下一个请求会开始压缩。这个阈值就是 Agent 的 `compaction.max_context_length`，上限不超过模型上下文窗口的剩余空间。压缩未启用、读不到 Agent 配置，或阈值不低于窗口时，这个值是 `null`。这条路由每次调用都读取最新的 Trace 文件，所以数值是快照，不是实时计数器。
- `GET /goal` 返回 `{goal}`：Session 从未跑过目标时为 `null`，否则为 `{objective, status, budget, used, rounds}`。`status` 取值为 `active`、`complete`、`blocked`、`budget_limited` 或 `aborted`，`budget` 为 -1 表示不限制。目标只存活在它的运行期间，所以 Session 已停止运行、目标却仍是 active 时，会报告为 `aborted`。见[目标模式](/goal-mode)。
- `GET /amsp` 为登录用户或本机 API token 提供 Agent API 的 Session 流，与 `GET /api/amsp/v1/sessions/:sessionId/stream` 是同一个处理器：每条记录带其 `id:`，`event: ping` 立即发出、此后每 20 秒一次。续传所用的 `Last-Event-ID`（或 `lastEventId`）已被挤出缓冲时，不开流，直接以 `409` `resync_required` 作答。它不写任何 `server_event`，没有初始的 `task_state` 快照，也不补发 `approval_request`。见 [Session 流](/amsp#session-流)。
- `GET /approvals` 是 Agent API 的待决审批资源，与 `GET /api/amsp/v1/sessions/:sessionId/approvals` 是同一个处理器：列出每次调用的 `tool_call` 载荷，子 Agent 的调用另带 `origin`，指向工作区之外的路径列在 `outside` 里。带 `wait=<秒数>`（限制在 1–60 之间）时，列表为空就挂起，直到有调用进入等待或时间用完；`wait` 不是整数时返回 400。回答经 `POST /approvals/:toolCallId`。见[审批](/amsp#审批)。

### GET /messages 上的 `live` 字段

Trace 只存储完整的消息，流式的 `partial_*` 消息从不落盘，所以光靠历史看不到一条仍在流式输出的消息。Session 运行或压缩期间，messages 响应会额外带上进行中的流尾部：

```ts
interface MessagesResponse {
  messages: (AmspRecord & { tracePosition?: { fileIndex: number; ordinal: number } })[];
  live?: {
    // The Session channel's most recently assigned SSE event id (`<epoch>-<seq>`):
    // every event published up to and including this id is already reflected in `fragments`.
    cursor: string;
    // One synthetic `partial_* start` AmspRecord per open streaming fragment, whose
    // payload carries the full accumulated content so far (text/thinking prefix,
    // tool-call name + accumulated arguments, tool-output prefix + images), with the
    // original `origin` chain preserved (subagent fragments included).
    fragments: AmspRecord[];
  };
}
```

`cursor` 和 `fragments` 在 Trace 读取开始之前一并原子捕获。先连接事件流的客户端（见[推荐的客户端模式](#推荐的客户端模式)）在历史之后应用它们：游标的 epoch 与已缓冲 SSE 事件的 epoch 一致时，丢弃所有 seq 不高于游标的缓冲 partial 事件，因为 `fragments` 已经包含那些内容。接着客户端把 `fragments` 送入正常的 reducer，再重放缓冲中剩下的部分。游标从不丢弃缓冲中的完整消息；那些交给常规的重叠去重处理。Session 空闲时不返回 `live`。

#### 运行接续：`live=run`

要把一次进行中的运行按流式的原样接着显示下去的客户端（如 CLI 的 `chat`），在完整读取或尾窗读取上加 `live=run`。此时不论 Session 是否在运行都附带 `live`，并多出两个与 `cursor` 在同一 tick 内捕获的字段：

```ts
interface RunFormLive {
  cursor: string;
  fragments: AmspRecord[];
  // The Session's status at the cursor.
  status: "idle" | "running" | "compacting";
  // The current run's records (one Task with the Tasks a stop hook or a goal loop continues
  // it with, or one compaction outside a Task) in publish order: each streamed fragment's
  // deltas folded into its `partial_* start`, its `stop` and complete message as published.
  // Empty while idle.
  records: AmspRecord[];
  // How many of the run's oldest records the server no longer holds (it keeps 8 MiB per run);
  // absent when none.
  omitted?: number;
}
```

`messages` 随之截至当前运行的首条记录之前，这次运行只在 `records` 里出现一次；从运行中途开始的窗口不含它的任何记录。运行进行中不再追加暂存输入，因为运行的记录已经带着它。读取期间才开始的运行同样在其首条记录处截断，它的记录从事件流上到达。客户端先订阅、后读取，依次渲染 `messages`、`records` 与事件流上的事件：同一 epoch 下 seq 不高于游标的记录事件与 `task_state` 一律跳过，因为 `messages`、`records` 与 `status` 已经包含它们的内容；其余服务端事件（含审批请求）照常处理，无需重叠去重。`before` 页忽略 `live=run`；早于运行接续的服务端在响应中不带 `status`。

### 分叉

`tracePosition` 是历史响应的元数据，不属于持久化的记录信封。Web App 把这条回复最后一条助手记录的不可变位置发给 `/fork`，服务器检查这条记录确实结束了一个已完成的 Task。`atMs` 是这条记录的 `timestamp`（毫秒），用来确认那里仍是同一条记录：如果是另一条，请求以 `invalid_fork_position` 被拒绝，Web App 会到历史中重新查找这条回复。

分叉会克隆保留的 Trace 文件，并把源暂存区按新 Session id 拍快照，同时改写系统生成的本地附件标记，因此以后无论删除哪个 Session，分叉都能继续工作。从同一个源 Session 的任意回复创建的分叉，共用一套与界面语言无关的持久标题序号（`Source title (1)`、`Source title (2)`）；删除较早的分叉也不会释放它的序号。源 Session 正在运行或压缩时返回 409。

### Task 与插话

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/tasks` | 启动一个 Task：`{input: TaskInputPart[], queueIfBusy?, interrupt?, steerIfBusy?, goal?, promptHooks?, noLooserThan?, messageKey?}` → 202 |
| POST | `/steer` | 为正在运行的 Task 排入一条插话消息：`{text, images?, audio?, noLooserThan?, messageKey?}` → 202 |
| DELETE | `/steer/:steerId` | 撤回一条尚未投递的插话消息 |
| GET | `/steer/:steerId` | 读取一条没有任何运行投递过的消息 |
| DELETE | `/follow-ups/:followUpId` | 撤回一个排队的后续 Task |
| POST | `/interrupt` | 立即发出一条等待中的消息：`{followUpId}` 或 `{steerId}` → 202 |
| POST | `/approvals/:toolCallId` | 审批决定：`{decision, id?}`，`allow` 或 `deny`，加上所回答问题的 `id` → 204 |
| POST | `/tool-calls/:toolCallId/background` | 把一个执行中的工具调用移入后台 → 204 |
| POST | `/subagents/:childSessionId/message` | 向一个子 Agent 会话发送消息：`{text, noLooserThan?, messageKey?}` → `{outcome}` |
| POST | `/subagents/:childSessionId/abort` | 停止一个子 Agent 会话的当前运行 |
| GET | `/sent/:messageKey` | 查询以某个键发送的消息是否已被接收 → `{taken?, keptMs}` |
| POST | `/abort` | 中断当前 Task：触发时返回 202，空闲时返回 204 |
| POST | `/retry-now` | 跳过重连倒计时：→ 200 `{skipped}` |
| POST | `/retry` | 重试失败的运行，重新发出失败那一轮的输入：202 |
| POST | `/compact` | 开始上下文压缩：202 |
| POST | `/switch-model` | 在本 Session 内切换模型：202；从未运行过的 Session 返回 200 与更新后的 Session |

- `POST /tasks` 响应 `{sessionId, queued?, steered?}`。带 `queueIfBusy` 时，忙碌的 Session 会把输入存为后续 Task（`queued: true`），等 Session 空闲后作为普通的下一个 Task 启动；`task_state` 事件报告排队的数量。`file` 输入部分写入 Session 暂存区，并以 `[attached file: <path>]` 行的形式交给模型（见[请求体](#请求体)）。
- `POST /tasks` 带 `interrupt: true` 时，忙碌的 Session 会停止当前运行，并把输入接在被打断的那一轮之后发出。输入排到后续 Task 队列的最前面（排在更早的打断之后，同样受队列上限约束），运行按 `POST /abort` 的方式中止，收尾后它最先启动（`queued: true`）；在它之前排队的后续 Task 在它之后启动。被打断那一轮已经产出的内容排在它前面一起发出，已提交的历史不变。尚未投递的插话与 `POST /abort` 时一样退回（`returnedSteering`）。启动之前，该条目以 `interrupt: true` 列在 `pendingFollowUps` 里，可以撤回。Session 空闲时直接启动 Task。与 `queueIfBusy` 或 `goal` 同时使用时返回 400。
- `POST /tasks` 带 `steerIfBusy: true` 时，不论 Session 此刻在做什么都只需这一个请求，由服务端在会话锁内判定。空闲的 Session 直接启动 Task。有 Task 在运行时，输入作为插话送入，与 `POST /steer` 同一路径：插话镜像、撤回与退回照旧，`file` 部分以 `[attached file: <path>]` 行随插话送达；响应 `{sessionId, queued: false, steered: true}`。压缩期间没有 Task 可插话，运行恰在收束时也不再接受插话，这两种情况按 `queueIfBusy` 入队（`queued: true`）。与 `interrupt` 或 `goal` 同时使用时返回 400；同时带 `queueIfBusy` 不改变任何行为。
- `POST /tasks` 带 `goal: {budget?}` 时改为启动目标循环。Agent 没有安装 `goal` 插件时返回 409 `goal_plugin_not_installed`。插件的启动钩子运行失败（脚本报错或超时，或沙箱拒绝运行它）时返回 409 `goal_start_failed` 并附上原因，不启动任何 Task。目标就是输入里的文本（去掉开头的标记块），所以输入必须带非空文本（否则返回 400）：只有图片说明不了目标。图片和 `audio` 部分作为普通输入随第 1 轮发送，之后各轮只重新注入目标文本。`file` 部分一律以 400 拒绝，因为没有办法把文件带进每一轮都重新注入的目标。见[目标模式](/goal-mode)。
- `POST /tasks` 带 `promptHooks: [name, …]` 时，携带的是输入框的开关。对所列的每个钩子包，服务端按顺序以用户的原话运行它 `"trigger": "host"` 的 `user_prompt` 命令，并把 context 以 `sender: "harness"` 标记紧随这条消息发出。这些命令在请求被接受时运行，所以排队或打断的输入带着各自的 context 等待，排队行与撤回仍只是用户自己的内容；转为插话的输入不运行任何命令。Agent 没有该钩子包、或包里没有这样的命令时返回 409 `prompt_hook_not_installed`；命令运行失败时返回 409 `prompt_hook_failed` 并附上原因。两种情况都不启动、也不入队。与 `goal` 同时使用时返回 400。
- `POST /tasks`、`POST /steer` 与子 Agent 消息的 `noLooserThan`（`{approvalMode?, sandbox?: {mode?, network?}}`）写明发送者当时看到的 Session 权限。消息交给运行之前，Session 会收紧到这个程度并保持下去，不会因此放宽。子 Agent 消息收紧的是路径里的 Session，子 Agent 按它的权限运行。本服务端无法执行的级别返回 400 `sandbox_unsupported`，消息不会送出。
- 这三个请求的 `messageKey` 为消息命名，由发送者自行选择，长 1 到 128 个字符，可用字母、数字、`.`、`_` 和 `-`。同一条消息服务端只接收一次：同一用户以同一个键再次发送时，无论发到这个 Session 还是另一个，都不会再启动运行，返回的是第一次的响应。被拒绝的消息会释放它的键。在 `POST /agents/:agentId/sessions` 中，它指明这个 Session 是为哪条首条消息创建的：再次发送相同的请求时，只要那个 Session 还在，返回的就是它。
- `GET /sent/:messageKey` 供没有收到响应的发送者查询。`taken` 是这条消息当时得到的响应；仍在接收中的消息会等到有结果再返回。没有 `taken` 表示最近 `keptMs` 毫秒内没有收到以这个键发送的消息。键保存在内存里，服务端进程结束后即失效；只有还没有被运行记录下来的消息，重启后仍能查到。发给子 Agent 的消息不在查询范围内。
- `POST /steer` 在轮次之间把消息作为一条独立的 `[user_steering]` 用户消息投递，图片和音频紧随其后。`audio` 是 data URL 列表，规则与 `audio` 输入部分相同（见[请求体](#请求体)）。任一字段都能单独携带消息，但全都缺时返回 400。没有 Task 在运行时返回 409 `not_running`。
- `DELETE /steer/:steerId` 接收 `task_state` 里 `pendingSteering` 的 id，把那条消息从队列撤回。响应 200，带原始内容 `{text, images, audio?, files}`，便于输入框恢复消息供编辑：音频以原来的 data URL 交回，文件以 data URL 的形式从暂存区读回，磁盘上的副本随之删除。消息已经投递给模型时返回 409 `not_pending`。`returnedSteering` 里的 id 用法相同。
- `GET /steer/:steerId` 接收 `returnedSteering` 里的 id（每个读者只会看到自己发送的消息），返回同样的内容，消息留在原处。输入框先这样读取消息，拿到之后再请求删除，所以页面在中途关闭也不会丢失内容。`DELETE /steer/:steerId?read=1` 返回 204，不带内容。页面用 `?page=<名称>` 表明自己的身份，同一浏览器的所有窗口使用同一个名称。页面读取消息后的三分钟内，使用其他名称的请求会得到 409 `being_taken`，所以同一对话在两台设备上打开时，消息只会回到其中一个输入框。
- `DELETE /follow-ups/:followUpId` 接收 `task_state` 里 `pendingFollowUps` 的 id，在后续 Task 启动前把它移除。响应 200，带原始内容 `{text, images, audio?, files}`；无论以哪种方式排队，每个排队的后续 Task 都带这些内容。后续 Task 已经启动、或 id 未知时返回 409 `follow_up_started`。
- `POST /interrupt` 对一条已在等待的消息做 `interrupt: true` 的事：`followUpId` 指定的排队后续 Task（保留原 id），或 `steerId` 指定的尚未投递的插话。请求体须恰好指定其中一个（否则返回 400）。后续 Task 已经启动时返回 409 `follow_up_started`，插话已经投递给模型时返回 409 `not_pending`。
- `POST /tool-calls/:toolCallId/background` 把一个执行中的工具调用转成后台任务交回，当前轮次得以收尾，对话得以继续。调用以 `completed` 结束并附带 `process_id` 或 `subagent_id`，进程一律不终止，结果稍后通过常规的后台任务通知送达。没有这个 id 的调用在执行时返回 404 `tool_call_not_found`（id 未知、调用已结束、或运行时已不存在）；调用还在运行、但它的工具没有后台形态时返回 409 `tool_not_detachable`。只有 `exec_command` 和 `run_subagent` 有后台形态。
- `POST /subagents/:childSessionId/message` 无论子 Agent 处于什么状态，都把文本作为用户输入投递给它。子 Agent 正在运行、消息作为插话排队时，`outcome` 为 `steered`；空闲的子 Agent 启动一次后续运行时为 `started`；已释放的子 Agent 重新拉起并开始下一轮时为 `resumed`。子 Agent 以自己上下文的思考等级运行，可以用子 Session 上的 `PATCH` 固定它。空 `text` 返回 400；404 `subagent_gone` 表示子 Agent 的记录不存在或无法复活；409 `subagent_busy` 表示子 Agent 目前无法接收消息。
- `POST /subagents/:childSessionId/abort` 只停止子 Agent 当前的运行；子 Session 仍可用于插话和后续 Task。成功停止一次运行时返回 202；子 Agent 已空闲或未知时返回 204。
- `POST /retry-now` 对应重连倒计时上的**立即重试**按钮。它跳过当前的退避等待，立即发起下一次重试，不改动尝试计数。`skipped: false` 表示当时没有等待在进行，这不是错误。
- `POST /retry` 对应运行出错或被用户中断后的**重试**按钮。运行以 `fatal` 结束、放弃重连或被中断后，没跑完的那一轮输入会连同模型已产出的内容一起留给下一次运行；服务器重启后恢复的 Session 会从自己的 Trace 重建它。这个路由以空输入启动一个 Task，只把那份输入重新发出：不发布或记录新的用户消息，也不运行 `user_prompt` 钩子。响应 202 `{sessionId, queued: false}`；Session 忙碌时返回 409 `task_in_progress` / `compacting`，没有留存的输入时返回 409 `nothing_to_retry`，例如后来的消息已经把它补发出去。
- `POST /compact` 在没有可压缩内容时返回 409，原因写在错误码里：`compaction_not_configured`（Agent 没有配置压缩）、`nothing_to_compact`（上下文还没有完整的对话轮次）或 `already_compacted`（上次压缩之后没有新内容）。服务器重启后恢复的 Session 会从自己的 Trace 推导出这些状态，所以已有对话无需先跑一个 Task 也能压缩。
- `POST /switch-model` 接收 `{provider, modelId}`，必须是完整的一对（只给一半返回 400）。它先用当前模型压缩上下文（总是 summarize 模式），再在目标模型上开启下一个上下文。返回 202 并像 `/compact` 一样流式进行，Session 状态为 `compacting`：上下文有完成的轮可总结时，流上先是一对普通的 manual `compaction_begin` / `compaction_end`（否则没有：刚压缩过，或首个请求没有完成），随后是新上下文的开档记录和一条 `session_update`，其 `provider` / `model_id` 就是 Session 此后所用的模型；从这条记录起 `GET /` 返回新的模型组合。新上下文的 `session_meta` 随下一条消息、在其 Trace 文件开出时上流。拿不到摘要时切换照样完成，改为交接 Trace 路径：紧跟 `session_update` 的是一条整条为 `[model_switch_from]` 块的用户文本，其 `session` 为本 Session，点名被离开的上下文的 Trace 文件。压缩以 `completed` 与 `aborted` 之外的状态结束，或当前模型已不在配置中、缺少凭据时都是如此；后一种情形不推压缩事件对，也不向该模型发任何请求。只有压缩以 `aborted` 结束才没有切换：不会跟随 `session_update`，Session 保持原模型。从未运行过的 Session 没有可压缩的上下文，切换在请求内完成，返回 200 与更新后的 `{session}`，不产生任何事件。拒绝返回 409，原因写在错误码里：`task_in_progress` / `compacting`（忙）、`same_model`、`model_not_configured`（目标不在 Project 的模型表中）、`model_unavailable`（目标无法构造，例如缺少凭据）。这两个码都只针对目标：本 Session 自己的模型已不在配置中或缺少凭据时，服务器照样为切换加载它，交接其历史。切换的压缩请求计入原模型的用量，之后的 Task 计入新模型。

### 请求体

```ts
// POST /api/sessions/:sessionId/tasks — start a Task
interface TaskCreateRequest {
  input: TaskInputPart[];
  // The thinking level is not a task parameter: it belongs to the model context — pin it on
  // the Session with PATCH, and each context the Session opens runs at the pinned level
}
type TaskInputPart =
  | { type: "text"; text: string }
  | { type: "image_url"; imageUrl: string }    // pasted images arrive as data URLs, ≤20MB (413 image_too_large)
  // Audio clip: data:audio/wav or data:audio/mpeg base64 (audio/x-wav, audio/wave,
  // audio/vnd.wave and audio/mp3 are accepted as aliases), ≤20MB (413 audio_too_large),
  // counted toward the per-message total. Saved to the Session scratchpad and named by an
  // `[attached file: <path>]` line; a model with audio input also hears it.
  | { type: "audio"; dataUrl: string }
  // File attachment: base64 data: URL, by default ≤100MB each (413 file_too_large beyond that),
  // at most 20 per request and 120MB of decoded bytes in total (413 too_many_files /
  // payload_too_large; all three are checked before anything is written). The two sizes are
  // admin-settable (PUT /api/admin/settings) and reported by GET /api/me. The server writes it into the Session
  // scratchpad and appends an `[attached file: <path>]` line to the message text — the model
  // opens the file by path. `fileName` carries no path separators; on disk it keeps its own
  // words (`报告 2026.pdf` → `报告-2026.pdf`: non-ASCII survives, shell-hostile ASCII becomes
  // `-`), so a name is readable in the message and safe to paste into a command.
  | { type: "file"; fileName: string; dataUrl: string };

// POST /api/sessions/:sessionId/approvals/:toolCallId
interface ApprovalDecisionRequest {
  decision: "allow" | "deny";
  // 所回答的问题：它的 approval_request 的 id。省略时：以该 toolCallId 只提过一个问题才接受，
  // 否则返回 409 approval_ambiguous
  id?: string;
}
```

换模型有两条路。会话内切换走上面的 `POST /switch-model`：同一个 Session 先压缩（或交接 Trace 路径），再在另一个模型上继续，会话 id 与历史不变。Web App 的 `/model` 交接则是用另一个模型开一个新会话，没有专用端点。和 `/agent` 交接一样，它把几条普通路由组合起来：

1. 创建 Session：为同一个 Agent 打开新 Session，沿用所选模型和源 Workspace。
2. `POST /tasks` 发送第一条消息，开头是 `[model_switch_from]` 来源块，写明源 session id、它的 `tracePath`、Workspace 以及之前的模型组合。
3. 需要更早的历史时，模型自己去读那个 Trace 文件。源 Session 保持原样。

### 后台进程

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/processes` | 对话启动的后台进程 |
| POST | `/processes/:processId/kill` | 停止一个后台进程 |
| DELETE | `/processes/:processId` | 把一个已退出的进程从列表移除 |

- `GET /processes` 列出超出让出窗口而转入后台的 `exec_command` 调用。列表只来自当前活跃的运行时，所以未加载、或从未正确加载的 Session 报告空列表。当服务器检测到进程对外服务的地址时，行会带 `serviceUrl`：它是输出打印的最后一个本地 URL；找不到时，是探测进程组发现的监听端口，每次请求都会刷新。
- `POST /processes/:processId/kill` 先向整个进程组发送 SIGTERM，宽限期后发送 SIGKILL，条目随即移出列表。进程已不存在时返回 404 `process_not_found`。
- `DELETE /processes/:processId` 在进程仍在运行时返回 409 `process_running`（应该改用停止接口），在条目已不存在时返回 404 `process_not_found`。条目连同已捕获的输出一起移出运行时注册表，之后再对那个 `process_id` 执行 `input_command` 会失败。

### Workspace 文件

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/files?path=` | 浏览一个 Workspace 目录 |
| GET | `/files/content?path=&download=&preview=` | 读取一个 Workspace 文件（见 [Workspace 文件响应](#workspace-文件响应)） |
| GET | `/files/preview-redirect?path=` | 在独立的预览源上打开 HTML 文件：签发签名 token 并以 302 重定向 |
| POST | `/files/stat` | 检查文件是否存在：`{paths}` |
| PUT | `/files/content?path=` | 整体写入文件：`{dataBase64, ifVersion?}`，最大 14MB → 204，`ETag` 带回写入后的版本 |
| POST | `/files/create` | 新建空文本文件或文件夹：`{path, kind}`（`file` 或 `dir`）→ 204 |
| POST | `/files/move` | 移动或重命名一个文件或文件夹：`{from, to, ifVersion?}` → 204 |
| DELETE | `/files/content?path=&ifVersion=` | 删除一个文件 → 204 |
| POST | `/files/reveal?path=` | 在机器自带的文件管理器中显示文件 → 204 |
| GET | `/files/search?q=` | 按条目名搜索整个 Workspace |
| GET | `/scratchpad/:fileName` | 读取 Session 的一个暂存文件，例如输入图片、音频或文件附件 |

- `GET /files/preview-redirect` 支撑**新页面打开**和**文件浏览**面板里的 HTML 渲染视图；见[独立源上的预览](#独立源上的预览)。
- `PUT /files/content` 在 `ETag` 里带回写入后的版本：同一文件下一次带条件的写入就用这个标记，所以**文件浏览**面板的编辑器保存后可以继续编辑。
- `POST /files/create` 新建一个空文本文件或一个文件夹，缺失的父目录与写入时一样自动创建。`path` 上已有任何条目（包括符号链接，不会跟随）时返回 409 `target_exists`，一个字节都不写；运行服务的账户无权写入的目录或只读卷返回 403 `dir_write_denied`，同样什么都不写。
- `POST /files/move` 移动文件或文件夹。`to` 缺失的父目录会自动创建。`from` 不存在时返回 404 `path_not_found`；对文件，`ifVersion` 不再匹配时返回 409 `file_changed`（带着标记时源文件却已消失，也算作已变化）。文件夹没有单一的版本标记，因此整棵移动、不带前置条件：对文件夹带 `ifVersion` 返回 400，把文件夹移入它自身之下也返回 400。`to` 位置已有内容时返回 409 `target_exists`——目标从未读取过，所以选择拒绝而不是覆盖；移动到条目自身路径返回 400。
- `DELETE /files/content` 同样只对文件生效（对目录返回 400）。文件已不存在时返回 404 `path_not_found`；`ifVersion` 不再匹配时返回 409 `file_changed`。这个标记是可选的，不带标记时删除是无条件的，但**文件浏览**面板总是发送它读取时拿到的标记。
- `POST /files/reveal` 在 macOS 和 Windows 上选中文件，在 Linux 桌面上打开文件所在目录。只有桌面应用自己的窗口可以调用它，与服务器由谁启动无关。其他会话一律返回 403 `desktop_shell_only`：浏览器会话无法与远程会话区分，而在服务器所在的机器上打开文件夹，对那头的用户毫无用处。路径的限制与读取相同（越界 400，不存在 404 `path_not_found`）；502 `reveal_failed` 表示文件管理器未能启动。
- `GET /files/search` 只匹配条目名（不区分大小写的子串；不匹配路径），响应为 `{hits: [{path, kind, sizeBytes, mtime}], truncated}`，每条命中都带有目录列表条目的全部字段。搜索从根目录开始广度优先遍历，所以浅层结果先出现；结果达到上限时，保留的是最相关的命中，而不是最先遍历到的那个目录里的内容。`truncated` 表示遍历因达到上限而停止：命中 200 条，或访问了 20000 个目录条目。`q` 为空或超过 100 个字符时返回 400。

### Workspace 文件响应

Workspace 文件可能由 Agent 生成，所以 `GET /files/content` 把它们当作不可信内容。每个响应都带 `X-Content-Type-Options: nosniff`，其余响应头取决于两个标志，`download=1` 优先于 `preview=1`：

| 查询参数 | Content-Type | Content-Disposition | Content-Security-Policy |
| --- | --- | --- | --- |
| 两者都不带 | `.html` / `.htm` / `.svg` 用 `text/plain; charset=utf-8`，其他用真实类型 | `inline` | — |
| `preview=1` | 真实类型（`text/html`、`image/svg+xml` 等） | `inline` | `sandbox allow-scripts allow-popups allow-modals allow-forms`，仅对 `.html` / `.htm` / `.svg` 发送 |
| `download=1` | 真实类型 | `attachment` | — |

文件名一律以 `filename*=UTF-8''` 的形式加百分号编码发送。

没有可用的独立预览源时，预览重定向就回退到 `preview=1`。文档保留真实类型，会正常渲染和执行，但沙箱有意省略 `allow-same-origin`。于是文档落在一个不透明源里，既拿不到本源的 cookie，也访问不到 API；`localStorage`、`document.cookie` 和第三方嵌入在那里都不起作用，原因也在于此。

`GET /scratchpad/:fileName` 提供同类不可信内容（上传的文件以及 Agent 写入的临时文件），以同样的方式加固，但不接受那两个标志：

- 始终发送 `X-Content-Type-Options: nosniff`。
- 固定白名单中的五种惰性图片类型（`.png` / `.jpg` / `.jpeg` / `.gif` / `.webp`）和八种音频类型（`.wav` / `.mp3` / `.m4a` / `.aac` / `.ogg` / `.oga` / `.flac` / `.webm`，使用音频 MIME 类型）以内联方式提供，供对话里的 `<img>` 标签和音频文件图块的播放按钮使用。
- 其余内容一律以 `application/octet-stream` 加 `Content-Disposition: attachment` 提供，因此除这些图片和音频外，任何东西都无法在应用的源上渲染成文档。

### 独立源上的预览

**文件浏览**面板里的 HTML 渲染视图（一个 iframe）和**新页面打开**都经过 `GET /files/preview-redirect?path=`。这条路由先验证调用方，再签发一个短时效的 HMAC token，然后以 302 重定向到一个**不同的源**：

```text
GET  /api/sessions/:sessionId/files/preview-redirect?path=index.html
302  Location: http://localhost:7364/preview/<token>/index.html
GET  /preview/<token>/<relative path>          (unauthenticated; the token is the credential)
```

- 为什么需要独立的源：页面要有真实的源，存储、cookie 和第三方嵌入才能工作；但这个源不能是应用的源，否则 Agent 写的 HTML 会带着会话 cookie 运行。本地运行时，应用地址规范化为 `localhost`，预览由 `127.0.0.1` 提供。cookie 按主机名隔离、忽略端口，所以这两个主机拥有各自独立的 cookie jar；换成第二个端口就做不到这一点。其他情况则使用 `PENGUIN_PREVIEW_ORIGIN`。两者都没有时（通配或非回环绑定，或变量未设置），重定向回退到前文所述的同源沙箱，同时 `GET /api/me` 上的 `previewIsolated` 报告 `false`，UI 得以提前告知用户。
- 应用内渲染用同一个 URL：**文件浏览**面板把重定向 URL 嵌入 iframe，沙箱标志为 `allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads`。这里的 `allow-same-origin` 授予的是预览源的身份，不是应用的，所以这套配置仍然严格比新标签页收紧——新标签页没有沙箱。没有独立预览源时，面板回退到内联 `srcdoc` 渲染（只给 `allow-scripts`，外加一个内存版 storage 垫片），相对子资源无法加载。部分浏览器会对跨站 iframe 内的存储做分区或阻止，所以同一个页面在面板里的行为可能与顶层标签页略有差异。
- 预览主机只服务 `/preview/*`。它与应用是同一个进程，所以对 `/api` 返回 `401`，把其余所有路由以 `302` 重定向到规范的应用主机。因此，预览主机从不设置、也不接受会话 cookie，那里的 Agent HTML 无法从同一源访问 API。部署了 `PENGUIN_PREVIEW_ORIGIN` 时，反向代理必须执行同样的约束：只把 `/preview/*` 路由到这个源上的应用。
- token 放在路径里，而不是查询参数里，这样页面的相对子资源（`app.js`、`style.css`、图片）相对文档解析，并在同一个 token 下加载。
- token 绑定 Session、预览主机和过期时间。主机绑定很关键：同一个进程也在应用源上应答，所以 `/preview/...` 拒绝在那个源上服务，否则会构成同源 XSS。访问是只读的，限于这个 Session 的 Workspace；服务器会重新解析路径，对 `..` 和符号链接逃逸的拒绝方式与任何读取相同。
- 响应带 `Referrer-Policy: no-referrer`。否则 URL 连同其中的 token 会通过 `Referer` 泄露给页面嵌入的每一个第三方——正因为嵌入如今可以工作，这个风险才随之而来。
- 无效 token、过期 token、错误主机和越界路径一律返回裸 404：这个端点不经认证，绝不能确认任何路径是否存在。

### Trace

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/traces` | 列出当前 Session 的 Trace 文件 |
| GET | `/traces/:index` | 读取 Trace 事件（分页，由按文件维护的行索引提供） |
| GET | `/traces/:index/analysis` | Trace 性能分析 |

## 消息渠道绑定（飞书、Telegram、QQ、微信）

Session 可以连接消息机器人。目前支持的渠道是飞书、Telegram、QQ 和微信，路由都在 `/messaging/<channel>` 下。与 Session 级别的表格一样，下面的路径省略了 `/api/sessions/:sessionId` 前缀。

- 每个 Session 对每个渠道最多保存一份配置，多个渠道的配置可以并存。同一时刻最多启用其中一个，启用的那个渠道持有活跃连接。
- 启用会把机器人账号绑定到 Session，停用则解除绑定。因此，同一个应用或机器人可以保存到任意多个 Session 上；只有启用是独占的。
- 保存和连接是两回事：PUT 只存储凭据，连接由 `state` 路由负责。新配置默认停用，服务器启动时只连接已启用的配置。
- 发到机器人的消息会变成普通用户输入，在 Session 上启动 Task，和在 Web App 输入框里打字完全一样：不添加任何标记，Session 忙碌时排入后续消息队列。回复完成后会转发回聊天，按块发送，每块最多 4000 字符，低于 Telegram 4096 字符的硬性上限。
- 飞书通过 SDK 的 WebSocket 长连接监听消息，Telegram 长轮询 `getUpdates`，QQ 以 `GROUP_AND_C2C_EVENT` intent 持有平台的 WebSocket 网关，微信长轮询 `ilink/bot/getupdates`。这些渠道都不需要公网回调 URL。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/messaging` | Session 已保存的全部渠道配置 |
| GET | `/messaging/feishu` | 飞书配置，格式为 `{binding, status}`（未保存时为 `null`） |
| PUT | `/messaging/feishu` | 保存飞书凭据：`{appId, appSecret?, baseDomain?, clearAppSecret?, linePerMessage?, finalReplyOnly?, renderMarkdown?}` |
| POST | `/messaging/feishu/state` | 打开或关闭连接：`{enabled}` |
| DELETE | `/messaging/feishu` | 完全删除飞书配置，包括 App Secret |
| POST | `/messaging/feishu/test` | 测试凭据：→ `{ok, latencyMs?, error?}` |
| POST | `/messaging/feishu/test-message` | 向最近已知的聊天发送一段简短的固定文本 |
| GET | `/messaging/telegram` | Telegram 配置，格式同上（`botId`、`botTokenMasked`） |
| PUT | `/messaging/telegram` | 保存 Telegram 凭据：`{botToken?, clearBotToken?, linePerMessage?, finalReplyOnly?, renderMarkdown?}` |
| POST | `/messaging/telegram/state` | 打开或关闭连接：`{enabled}` |
| DELETE | `/messaging/telegram` | 完全删除 Telegram 配置，包括 Bot Token |
| POST | `/messaging/telegram/test` | 用 `getMe` 测试 Token：→ `{ok, latencyMs?, botUsername?, groupPrivacy?, error?}` |
| POST | `/messaging/telegram/test-message` | 向最近已知的聊天发送一段简短的固定文本 |
| GET | `/messaging/qq` | QQ 配置，格式同上（`appId`、`appSecretMasked`） |
| PUT | `/messaging/qq` | 保存 QQ 凭据对：`{appId, appSecret?, clearAppSecret?, linePerMessage?, finalReplyOnly?, renderMarkdown?}` |
| POST | `/messaging/qq/state` | 打开或关闭连接：`{enabled}` |
| DELETE | `/messaging/qq` | 完全删除 QQ 配置，包括 App Secret |
| POST | `/messaging/qq/test` | 通过换取 app-access-token 测试凭据：→ `{ok, latencyMs?, error?}` |
| POST | `/messaging/qq/scan` | 发起扫码绑定：→ `{taskId, qrUrl, pollMs}` |
| POST | `/messaging/qq/scan/poll` | 轮询扫码任务：`{taskId}` → `{status, appId?, binding?}` |
| POST | `/messaging/qq/scan/cancel` | 丢弃扫码任务：`{taskId}` |
| POST | `/messaging/qq/test-message` | 向最近已知的聊天发送一段简短的固定文本 |
| GET | `/messaging/wechat` | 微信配置，格式同上（`botId`、`botTokenMasked`） |
| PUT | `/messaging/wechat` | 只保存投递偏好：`{clearBotToken?, linePerMessage?, finalReplyOnly?, renderMarkdown?}` |
| POST | `/messaging/wechat/state` | 打开或关闭连接：`{enabled}` |
| DELETE | `/messaging/wechat` | 完全删除微信配置，包括 bot token |
| POST | `/messaging/wechat/test` | 用 `ilink/bot/getconfig` 测试已存储的绑定：→ `{ok, latencyMs?, error?}` |
| POST | `/messaging/wechat/scan` | 发起扫码绑定，这是绑定微信的唯一方式：→ `{taskId, qrUrl, pollMs}` |
| POST | `/messaging/wechat/scan/poll` | 轮询扫码任务：`{taskId}` → `{status, botId?, binding?}` |
| POST | `/messaging/wechat/scan/verify` | 记录手机上展示的配对码：`{taskId, verifyCode}` → 204 |
| POST | `/messaging/wechat/scan/cancel` | 丢弃扫码任务：`{taskId}` |
| POST | `/messaging/wechat/test-message` | 向最近已知的聊天发送一段简短的固定文本 |

### 配置与权限

- `GET /messaging` 是与渠道无关的读取接口，绑定编辑器加载的就是它。每行包含 `channel` 判别字段、掩码后的密钥、`enabled` 的期望值、`linePerMessage`、`finalReplyOnly`、`renderMarkdown`、运行时状态和 `lastChatKnown`。
- 没有存储密钥时（即已清除的配置），响应里省略掩码密钥；没有密钥的配置无法启用。密钥永远不会回传给客户端。
- 读取接口和两个测试路由对任何 Project 成员开放。PUT、`state` 开关和 DELETE 仅限所有者，语义与 vault 相同，因为这些写操作携带密钥或作用于密钥。所有扫码路由同样仅限所有者（见[扫码绑定](#扫码绑定)）。
- DELETE 会完全删除一个渠道的配置，不影响其他渠道。这个路由只是为了 API 完整性而保留；Web App 实际用清除标志来移除密钥。删除 Session 会删除它的全部配置。
- 跨 Session 只有唯一一条规则，按渠道内的机器人账号计算，而且只约束连接：一个账号只有一条事件流，因此最多只能有一个 Session 启用它。飞书按 `app_id` 识别账号，Telegram 按 Token 冒号前的数字 bot id（换发 Token 后依然不变），QQ 按 App ID，微信按扫码返回的 bot id。

### 保存与连接

- PUT 省略密钥或密钥为空白时，保留已存储的密钥。清除标志（`clearAppSecret` 或 `clearBotToken`）会删除已存储的密钥，但同一请求里输入的新密钥优先。渠道处于启用状态时执行清除，会返回 409 `messaging_disable_before_clear`。清除后的配置仍保留这条记录和非密钥字段，包括 Telegram 或微信机器人的身份标识。
- PUT 不影响连接，只有一个例外：绑定为启用状态时，连接器会用新凭据重启，因此已存储的配置和活跃连接永远不会出现偏差。也正因为如此，保存操作不会在 Session 之间产生冲突，除非它把一个已启用的绑定指向了另一个 Session 已启用的账号。这种情况返回 409 `account_enabled_elsewhere`——否则重启会让这个账号出现第二条活跃连接，等于绕过了启用检查。
- `POST …/state` 传入 `{enabled: true}` 时用已存储的凭据建立连接，传入 `{enabled: false}` 时断开。本 Session 的另一个渠道处于启用状态时，返回 409 `another_channel_enabled`；另一个 Session 已启用同一账号时，返回 409 `account_enabled_elsewhere`。两种情况的含义相同：先把那一个停用。第二种错误不会透露占用者是谁，对方可能位于调用者看不到的 Project 里。没有已存储的密钥时，开关操作返回 400 `feishu_secret_required`、`telegram_token_required`、`qq_secret_required` 或 `wechat_token_required`。
- 飞书、Telegram 和 QQ 的 test 路由用请求中的草稿值探测，缺少的值回退到已存储的配置；微信的 test 不接受请求体（见下文）。凭据未通过验证时返回 `ok: false`，而不是 HTTP 错误。
- test-message 路由在有人在对应应用里给机器人发过消息之前，返回 409 `feishu_no_chat`、`telegram_no_chat`、`qq_no_chat` 或 `wechat_no_chat`。微信的 test-message 路由在微信暂不接受机器人发消息、需要用户先给机器人发一条消息时，另外返回 409 `wechat_needs_recent_message`。测试消息从不暂存。

### 跨服务器的机器人账号

绑定归运行其 Session 的服务器所有。机器上的 Session 把配置存在那台机器的数据库里，从那台机器建立连接，本服务器不在时也照常收发；Web App 通过 `/server/<machineId>/api/sessions/:sessionId/messaging…` 编辑它。上面的按账号规则只在单个服务器内生效。下面两个路由把它扩展到本服务器及其连接的机器，使同一个机器人同一时刻只在一个服务器上启用。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/messaging/accounts` | 仅限管理员：本服务器已启用的全部机器人账号，跨所有 Project → `{accounts: [{channel, accountId}]}` |
| GET | `/api/projects/:projectId/messaging/account-holders?channel=&accountId=` | 哪些服务器启用了该账号 → `{holders: [{machineId, alias}], unreachable: [{machineId, alias, reason}]}` |

- `accounts` 不含 Session id，也不含密钥。Session 已不存在的绑定不计入，与 `state` 路由的检查一致。
- `holders` 中 `machineId: null` 且 `alias: null` 表示本服务器；某台机器回答它启用了该账号时才会列出。不会指明任何 Session。
- `unreachable` 列出 Project 中无法询问的机器：`not_connected`（本服务器没有与它保持连接）、`older_build`（它返回 404，即该路由出现之前的版本，下次连接时会升级）或 `failed`（其他失败的回答）。
- 任何 Project 成员都可以询问（否则返回 404 `project_not_found`）。只有管理员询问时才会去问各台机器，其他人只得到本服务器的回答。缺少 `channel` 或渠道未知，或 `accountId` 为空，返回 400。
- 客户端在 `POST …/state` 传入 `{enabled: true}` 之前先询问，另一台服务器持有该机器人时不予启用。持有它的服务器仍会执行自己的 `account_enabled_elsewhere` 检查。

### 各渠道细节

- 飞书：`baseDomain` 默认为 `https://open.feishu.cn`。
- Telegram：凭据就是 @BotFather 签发的那一个 `<bot id>:<secret>` 格式的 Token。解析不出数字 id 的 Token 返回 400 `telegram_token_invalid`。测试成功时会给出 Token 登录的机器人名（`botUsername`），并在 @BotFather 的 Group Privacy 开启时报告 `groupPrivacy: true`，这个选项默认开启。Group Privacy 开启时，机器人收不到自己不担任管理员的群里的普通消息。
- QQ：凭据是 QQ 开放平台开发设置中的 App ID 和 App Secret。没有域名字段，因为 API v2 只有一个主机。测试不报告账号名，因为平台没有能识别机器人的调用。没有最近的 QQ 消息可回复时，test-message 还会返回 502 `qq_send_failed`；见 [QQ](#qq)。
- 微信：微信的 PUT 是唯一不含凭据的。微信 bot token 只存在于扫码写入的地方，也没有控制台可供复制，因此 PUT 要求已存在绑定，绑定存在之前返回 400 `wechat_token_required`。清除后的微信配置只有重新扫码才能再次连接。test 路由是唯一不接受请求体的：这个渠道没有任何手动输入的内容，已存储的绑定就是全部可探测的对象（没有绑定时返回 400 `wechat_token_required`）。测试既不给出机器人名，也不给出扫码者信息。

### QQ

QQ 是只能回复的渠道，这一点改变了投递的含义。平台没有本产品可用的推送：每条出站消息都是被动回复，必须携带一条入站消息的 `msg_id`，有效期只有几分钟，而且每条消息在单聊中最多回复 4 条（群聊 5 条）。这个 API 上能看到三个后果：

- 一次运行完成的助手消息超过回复额度时，消息会合并：前 `budget - 1` 条一完成就发出，其余的一起并入最后一条消息，不会丢掉任何一条。
- `linePerMessage` 受这个额度而不是通常每条回复 20 条上限的约束；平台拒绝 `renderMarkdown` 发送时，纯文本重试会占用第二条回复。`finalReplyOnly` 在这里有利有弊。它让一次运行只消耗最少的额度——一条回复；但被动回复的窗口只有几分钟。把回复留到运行结束才发，窗口就消耗在运行上：运行时间一旦超过窗口，什么都发不出去，而逐条转发至少能把窗口内完成的消息发出去。
- 没有可回复对象的发送不会推送出去，而是直接拒绝——比如在 Web App 里发起的一轮对话，或窗口关闭后的任何回复。这种情况在 test 端点上表现为 502 `qq_send_failed`，在转发的回复上表现为一条 `messaging_send_failed` 错误记录。

在 QQ 上，出站文件一律拒收，因为平台的富媒体路径要求文件有一个公网可达的 URL。

### 微信

微信只承载单聊，但它是四个渠道中媒体支持最多的一种。这个 bot 渠道完全没有群聊入站：群里发给机器人的消息永远到不了这个 API，所以在单聊中正常的绑定在群里保持沉默，这是设计使然，不是配置错误。

换来的是，它是这里唯一支持文本、图片、文件双向传输的渠道。回复中的图片和附件会上传到平台 CDN（AES-128-ECB 加密，每个文件一把密钥），以真正的图片和文件送达，而非遭到拒收。两类入站消息会经过转换：语音消息到达时是微信自己的转写文本，视频到达时是一个文件。平台无法转写的录音会在聊天中收到统一的「不支持」提示。

### 扫码绑定

扫码绑定从不把密钥暴露给浏览器。保证流程安全的一切都留在服务器上：解密 QQ App Secret 的 AES 密钥，以及收集微信 bot token 的平台轮询句柄。生成、保管、使用和销毁这些内容都是服务器的事，客户端只会拿到任务句柄、一个待渲染的 URL 和一个状态。

- `POST …/scan` 返回 `{taskId, qrUrl, pollMs}`。把 `qrUrl` 渲染成二维码：由 QQ 或微信 App 打开它，任何一方都不需要去请求这个 URL。对微信来说，`taskId` 是本服务器自己生成的一个句柄，代替平台的轮询句柄。渠道的连接处于启用状态时，scan 返回 409 `messaging_disable_before_scan`，因为扫码会整体替换活跃连接器使用的全部凭据。平台拒绝时，scan 返回 502 `qq_scan_failed` 或 `wechat_scan_failed`。
- QQ 的 `scan/poll` 状态为 `completed` 表示服务器已解密 App Secret 并保存了绑定；`expired` 表示重新发起一个任务。
- 微信的 `scan/poll` 状态是 `pending`、`scanned`、`need_verify_code`、`blocked`、`expired`、`already_bound`、`completed` 之一。`completed` 表示服务器已保存绑定。`already_bound` 不算失败：机器人已经绑定过，没有签发任何新东西。它不会说明绑定在哪里——扫码不会给出 Token 列表，因此无法区分绑定是在本服务器上还是在别处。
- 两个渠道都一样：保存绑定并不会启用它；启用仍是单独的一步。
- `scan/verify` 记录微信在手机上展示的配对码。平台把配对码当作状态调用的参数，因此配对码随下一次轮询捎带发送，而不是单独发一次请求。配对码错误时，下一次轮询会再次报告 `need_verify_code`。
- `scan/cancel` 丢弃用户中途放弃的扫码任务，对应的密钥或句柄立即从内存中丢弃，而不是等到下次清理。
- 扫码任务保存在内存中，属于发起它们的 Session。每个 Session 有自己的数量上限，一个调用者的扫码任务不会把另一个调用者的挤出去。拿到最终结果的那个轮询会认领任务，因此重放这个轮询会返回 404（`qq_scan_task_unknown` 或 `wechat_scan_task_unknown`；未知任务或其他 Session 的任务也返回同样的错误），而不是重复绑定。同一任务的第二个并发轮询在 QQ 上同样返回 404，在微信上则返回 `pending`，因为微信一侧的上游调用是长轮询，会跨越多个客户端轮询间隔。

所有扫码路由仅限所有者调用，因为无论调用者实际输入多少，整个流程最终都会落成一条存储的凭据。

### 投递设置

`linePerMessage`、`finalReplyOnly` 和 `renderMarkdown` 是三个与凭据无关的保存字段。PUT 时省略的字段保留已存储的值。这三个字段对通知和测试消息都不生效；特别是审批提醒，它不是回复，无论 `finalReplyOnly` 取什么值都会立即送达。

- `linePerMessage`（默认 false）把转发的助手回复里每个非空行单独发成一条消息。空行直接丢弃，每行超出大小上限时仍会拆分，超过每条回复 20 条消息的上限后，剩余的行合并成最后一条消息。消息之间间隔 1 秒发出。
- `finalReplyOnly`（默认 false）只在运行结束时转发这次运行最后一条完成的助手消息，而不是每完成一条就转发一条。运行在工具调用之间写下的工作笔记只保留在 Web App 中。此后跟随回复的文件也只从这条最终消息里读取，因为聊天收到的文本只有这一条。两个设置同时开启时，按行拆分的是最终回复。
- `renderMarkdown`（默认 true）用渠道自己的标记格式渲染转发回复中的 Markdown，而不是原样发送字符。分块遵循这个设置：在块边界切分，跨消息的代码块会重新打开，因此任何一条消息都不会开启自己不闭合的结构。渠道拒绝带格式的发送时，同一条消息会以纯文本再次发送，所以这个设置最多损失格式，绝不会损失回复。

每个渠道渲染自己支持的部分，其余刻意降级，而不是显示 Markdown 源码：

| 渠道 | 回复的渲染方式 |
| --- | --- |
| Telegram | `parse_mode: "HTML"`。没有标题、列表和表格：标题变成一行加粗文本，列表符号保留为字面文本，表格变成 `<pre>` 块 |
| 飞书 | 交互卡片，承载 JSON 2.0 富文本组件，能渲染全部内容。过长的表格转成代码块，不会悄悄丢掉任何一行 |
| QQ | `msg_type: 2` markdown。没有代码格式，也没有表格：围栏代码块变成逐行转义的普通文本，表格变成逐行文本 |
| 微信 | 微信自己解析 Markdown，所以渲染是做减法而不是转换：客户端不会显示的内容保留文字、去掉标记（层级深于四级的标题、CJK 文本两侧的强调标记，以及内联图片，后者变成链接） |

### 入站消息

入站消息可以携带文本、图片和文件。

- 图片会变成普通的 `image_url` 输入部分。每张图片受服务器单张图片上限的约束，每个绑定还有一个滚动的图片字节预算：每 10 分钟 40MB，即单张图片上限的两倍。设这个预算是因为每张图片都会写入 Session scratchpad 并发给模型，而这条路径与输入框不同，前面没有身份验证把关。
- 文件采用输入框的另一种附件形态：先写入 Session scratchpad，再以 `[attached file: <path>]` 一行的形式交给模型，因此文件字节不会进入对话。它与经过身份验证的上传一样，受管理员可配置的单文件、单消息上限约束；渠道自身若有更严格的限制，则以更严者为准：Telegram 不向机器人提供超过 20MB 的文件。
- 飞书投递以 `file` 消息类型发送的文件；Telegram 投递 `document` 字段里的文件，也就是发送者选择以文件形式发送的内容——这也是唯一携带发送者原始文件名的 Telegram 媒体字段。
- 在飞书和 Telegram 上，视频、音频和语音刻意不投递：下游没有任何环节会解码或转写它们；发送者想让 Agent 拿到的内容，附成文件即可送达。微信是例外，只是因为平台自己做了这些处理（见[微信](#微信)）。
- 附件会投递的消息（照片或文档），说明文字就是这条消息的文本。其他类型媒体上的说明文字则不然：媒体根本不会到达，只凭说明文字运行模型，会让它谈论一个从未收到过的文件。
- 超过单图上限的图片、超出预算的图片和渠道拒收的图片，各有一条不同的双语提示；超过上限的文件、超过单消息总量的批次和渠道拒收的文件也是如此。任何一种情况都不会发出半条消息。如果拒绝是机器人自身权限导致的，提示会写明需要授予的权限范围，并附上渠道控制台的链接。在飞书上这是常见情况，因为接收消息和下载附件是两个不同的权限范围。
- 其余所有消息类型都会收到双语「不支持」回复。

### 出站文件

运行结束后，回复后面会跟着回复提到、且由运行产出的文件：回复中任意位置出现、形如路径的片段，只要解析后落在 Workspace 内、文件确实存在、且写入时间不早于运行开始，就会随回复发出。「提及」挑出哪个产物才是重点。写入时间条件防止回复变成读取文件的手段——聊天里的任何人都能引导回复，而一条拒绝粘贴文件的回复照样会提到文件名。

- 图片以图片形式发送，其余以附件形式发送；分类依据是实际读取的文件，而不是回复里写的名字。
- 一次运行最多发送 5 个文件：每张图片最多 10MB，每个文件最多 30MB（取各渠道自身限制中更严的一个）。
- 提及的文件未能送达时一律不在聊天中报告，而是作为异常记录挂在这个 Project 下，由成本中心的异常表展示：同一次回复里每个原因一条记录，写明它覆盖的每个文件、渠道和原因。
  - `messaging_file_too_large` 覆盖超过大小上限的文件，`messaging_files_skipped` 覆盖超过数量上限的那些。两者都属于 `expected`。
  - `messaging_file_send_failed` 覆盖渠道拒绝的上传，按原因分组：渠道根本承载不了的上传（QQ 上的任何文件）、缺少权限，以及其他任何拒绝。缺少权限的那条只列一次要授予的权限范围和控制台链接，取代每个文件各自的原因。渠道根本承载不了的上传属于 `expected`；缺少权限和其他任何拒绝属于 `unexpected`。
  - Workspace 中对不上文件的名字，以及运行没有写过的文件，静默跳过、只写服务端日志，因为回复提到自己读过或只是描述过的文件是常态。

### 连接状态

Telegram 连接时会先清空积压，跳过无连接期间发送的消息。这一点与飞书一致：飞书错过的事件就彻底丢失了。

除了状态本身，绑定的运行时状态还会报告活跃连接实际看到的情况：

- `lastInboundAt`：最后一条消息到达的时间；本次连接建立后还没有消息到达时，这个字段不存在。
- `lastDeliveryError`：`{at, stage, detail}`。`stage` 为 `inbound` 表示消息到达了但对应的 Task 从未启动，为 `send` 表示回复从未到达聊天。之后的成功不会清除这个字段。
- `lastConnectionError`：`{at, detail}`，记录最近一次连接失败，连接恢复后仍保留。相比之下，`lastError` 属于 `error` 状态，状态一离开它就消失。

这三个字段都保存在服务器进程中，每次连接或重连都会重置；重新启用渠道或保存凭据都会开启新连接。因此 `lastInboundAt` 缺失意味着「本次连接建立以来没有消息」，绝不是「从来没有过消息」。提供这些字段，是因为一个扣着消息不投递的渠道，照样显示 `connected`，而且没有任何报错。

在微信上，`heldReplySince` 报告文字回复从何时起在等待用户的下一条微信消息；没有等待中的回复时，这个字段不存在。微信只接受带着该用户近期会话令牌的机器人消息，每枚令牌约 10 条；它暂时不接受的回复会先暂存，用户的下一条消息到达时先行补发。暂存的回复随会话一起落库，重启后仍在；它也不算投递失败，从不写入 `lastDeliveryError`。

连接失败还会记一条错误记录 `messaging_connect_failed`，每次故障一条；从未到达聊天的回复记为 `messaging_send_failed`。在 Telegram、QQ 和微信上，下一次尝试就能自行解决的失败属于 `expected`：请求根本没有完成、超时、HTTP 408、429 或 5xx、QQ 网关不再响应心跳或要求重连，以及微信的会话超时。会一直重复、直到有人处理的失败属于 `unexpected`，例如凭据被拒、缺少权限，或者 Telegram 机器人上登记了 webhook、另有程序在轮询同一个机器人。一次故障以 `expected` 的失败开头时，随后第一个 `unexpected` 的失败也会记录。

## 终端

服务器主机上的交互式 shell。Web App 的终端使用这些路由，任何需要运行命令并读取屏幕的客户端也可以使用。每个终端属于打开它的用户，其余路由只能找到调用者自己的终端。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/terminals` | 列出调用者的终端：`{terminals}` |
| POST | `/api/terminals` | 打开一个终端：`{cwd?, name?, shell?, cols?, rows?, sessionId?}` → 201，返回终端信息 |
| GET | `/api/terminals/:id` | 单个终端的信息 |
| PATCH | `/api/terminals/:id` | 把终端改记到另一个对话名下：`{sessionId}` → 终端信息 |
| DELETE | `/api/terminals/:id` | 终止终端；204 |
| GET | `/api/terminals/:id/capture?start=&end=` | 以纯文本返回屏幕内容 |
| POST | `/api/terminals/:id/keys` | 发送输入：`{keys, literal?}` → `{ok: true}` |

- `cwd` 默认为用户主目录，`shell` 默认为用户的登录 shell。
- `sessionId` 指明终端是为哪个对话打开的。每个终端的信息都带这个字段，打开时没有给出则为 `null`；Web App 只列出对话自己的终端。它只是调用者自己终端之间的标记，不是权限；取值既不是非空字符串也不是 `null` 时返回 `400`。`PATCH` 必须带上它（`null` 表示不归任何对话）。
- `keys` 是字面文本或按键名：`Enter`、`Tab`、`Escape`、`Backspace`、`Space`、`Up`、`Down`、`Left`、`Right`、`Home`、`End`、`PageUp`、`PageDown`、`Delete`，或 `C-c` 这样的组合键。设置 `literal: true` 时，文本按原样发送。shell 已退出的终端返回 `409` `terminal_exited`。
- 字节流不走这些路由：它是一个 WebSocket，地址为 `GET /api/terminals/:id/stream`（一个 Upgrade 请求）。
- 缺少有效会话或 token 的请求返回 `401` `unauthorized`。

## Agent 浏览器

Agent 用 `penguin browser` 驱动的浏览器，路由位于 `/api/builtin-browser` 之下。它有两种后端：`builtin`，即桌面应用的内置浏览器，由启动本服务器的桌面 shell 承载；`chrome`，即用户自己的 Chrome，经由 PenguinHarness Browser 扩展连接。每个用户同一时间只有一种后端生效：他用 `PUT /backend` 选定的那种；没有选过时，桌面 shell 下的管理员为 `builtin`，其他情况为 `chrome`。不在桌面 shell 下运行的服务器只提供 `chrome`。调用从不从一种后端回退到另一种。见[内置浏览器](/builtin-browser)。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/status` | 调用者的后端：`{available, reason?, backend, backends, tabs, activeTabId, metrics?}`。从不返回 `503` |
| GET | `/backend` | `{backend, choices}`：生效的后端，以及调用者可选的后端 |
| PUT | `/backend` | 选择后端：`{backend}` → `{backend, choices}` |
| GET | `/tabs` | 标签页及当前标签页：`{tabs, activeTabId}` |
| POST | `/tabs` | 打开标签页：`{url?, activate?, sessionId?}` → `{tab}`。不给 `url` 时打开主页或空白页 |
| POST | `/tabs/claim` | 内置：窗口认领它为某个打开请求创建的标签页：`{requestId, tabId}` |
| POST | `/tabs/on-screen` | 内置：窗口当前显示的标签页，或 `null` |
| POST | `/tabs/:tab/activate` | 设为当前标签页；在 `chrome` 上，Chrome 也会切到该标签页 |
| POST | `/tabs/:tab/control` | 从占用该标签页的 Agent 回合手中接管，或交还给它：`{to: "user" \| "agent"}` → `{lease}` |
| GET / PUT | `/user-input` | 调用者的「Agent 操作浏览器时允许我操作」：`{allowWhileDriving}`，默认关闭 |
| DELETE | `/tabs/:tab` | 关闭标签页；`204` |
| POST | `/tabs/:tab/navigate`、`scan`、`exec`、`click`、`type`、`screenshot`、`cdp` | Agent 的各项操作，见 [penguin browser](/cli#penguin-browser) |
| GET | `/import/sources` | 内置：可导入的系统浏览器个人资料，以及调用者已连接的 Chrome 扩展（`chrome-extension`，只有 Cookie）→ `{sources, extension?}`，`extension` 说明扩展为何未列出 |
| POST | `/import` | 内置：导入 Cookie 与历史记录：`{sourceId, cookies?, history?, domains?}` → `{sourceId, browserName, cookies?: {found, imported, skipped, failed, skips}, history?, notes}`；跳过原因与提示都是代码加计数。经扩展导入须用户在 Chrome 中允许（否则 403 `import_declined`） |
| GET / PUT | `/settings` | 主页：`{homepage}`。仅管理员 |
| GET / DELETE | `/history?q=&limit=` | 内置：搜索或清空历史记录 |
| POST | `/clear-data` | 内置：`{storages}`，取 `cookies`、`cache` 和 `storage` 中的若干项 |
| POST | `/extension/pairings` | 为当前登录的用户生成一次性配对码：`{code, expiresAt, origin}` |
| GET | `/extension` | 调用者已配对的 Chrome：`{paired, connected?, enabled}` |
| DELETE | `/extension/:id` | 撤销其中一个；`204`。它的连接以 `4003` 关闭 |
| POST | `/extension/pair` | 扩展用配对码换取 token：`{code, name, version}` → `{extensionId, token, installId, user, serverVersion}` |
| GET | `/extension/ws` | 扩展的 WebSocket（一个 Upgrade 请求） |

`:tab` 为标签页 id 或 `active`。

### 谁可以调用什么

- 所有路由都接受任何已登录的用户。内置浏览器及只属于它的功能（导入、历史记录、清除数据、`/tabs/claim`、主页）只对管理员开放，普通成员得到 `403` `admin_required`。对 `chrome` 后端调用导入、历史记录和清除数据时，返回 `405` `not_supported`。
- `PUT /backend`、`PUT /user-input`、`POST /tabs/:tab/control` 和 `POST /extension/pairings` 只能由已登录的本人操作：本机 API token 得到 `403` `human_required`。对没有 Agent 回合占用的标签页调用 `POST /tabs/:tab/control`，或在占用者所属用户允许自己同时操作时请求 `to: "user"`，返回 `409` `not_driven`。调用者不能选择的后端返回 `405` `not_supported`（普通成员要求 `builtin` 时返回 `403` `admin_required`），Agent 正在操作浏览器时切换返回 `409` `action_in_flight`。切换不会关闭任何标签页。
- Agent 的调用使用本机 API token，其身份是管理员。这样的调用带有 `sessionId`（在请求体里，或 `GET`、`DELETE` 的查询参数里）时，服务器改按正在驱动该会话的那个人行事：发起该会话当前这轮运行的人，或定时任务的创建者，再不然是 Project 的所有者。Agent 驱动的就是这个人的 Chrome，从不使用其他用户的 Chrome。
- `GET /extension` 和 `DELETE /extension/:id` 只能看到调用者自己的配对。配对码只能用一次，10 分钟内有效，输错五次即作废；新生成的配对码会取代调用者之前的那个。
- 配对码附带的 `origin` 是扩展配对时连接的地址：浏览器的[公共源](/security#网络暴露面)，而不是请求的 `Origin` 头。

Agent 在一轮中的第一条浏览器命令会为它的 Session 开始一份浏览器租约，此后每条命令续期：它覆盖该 Session 用到的所有标签页，让 `active` 始终指向该 Session 的标签页，并在这一轮结束、Session 停止或 30 秒内没有命令时结束。用户接管期间，空闲不会让它结束。带 `sessionId` 的 `status` 在 `leases` 中列出该 Session 的租约（`{sessionId, tabIds, control, allowWhileDriving}`），每次变化都由 `builtin_browser_control` 事件发出（结束时 `lease: null`）。用户接管期间，该 Session 的标签页操作以及 `open`、`activate`、`close` 返回 `409` `user_in_control`。除非 `allowWhileDriving` 打开，租约期间用户对页面的输入会被拦截。

后端无法驱动时，操作返回 `503` `browser_unavailable`，错误码旁带一个 `reason`。内置后端：`not_desktop`（没有桌面 shell）、`shell_unsupported`（shell 版本过旧，无法承载浏览器）或 `no_window`（没有窗口认领新标签页）。Chrome 后端：`extension_not_paired`、`extension_disconnected` 或 `extension_disabled`。不带 `reason` 时，错误信息会说明原因，例如用户暂停了扩展。在 `chrome` 上，用户收回的标签页返回 `409` `tab_released`；超出标签页范围的原始 CDP 返回 `403` `cdp_refused`。两种后端都拒绝 `Input.setIgnoreInputEvents`，因为服务器会在 Agent 输入前后自行设置它。在 `chrome` 上拒绝的有 `Target`、`Browser`、`Storage`、`Fetch`、`Extensions`、`Tethering` 和 `Security` 域，读写 Cookie、清除缓存或拦截请求的 `Network` 方法，`Network.loadNetworkResource`、`DOM.setFileInputFiles`、带文件的 `Input.dispatchDragEvent`，以及 `Page.setDownloadBehavior`。用户 Chrome 的 `Network` 与 `Audits` 事件不会传到服务端。

### 扩展的配对与 WebSocket

- `POST /extension/pair` 挂载在会话关卡之外：配对码本身就是凭据，不读取任何 Cookie。它只对扩展自己的来源应答 CORS（包括 Chrome 的私有网络访问预检）；其他 `Origin` 得到 `403` `forbidden_origin`，不带 `Origin` 的请求放行。配对码错误或过期时返回 `401` `invalid_code`。
- `/api/builtin-browser/extension/ws` 上的 WebSocket 用扩展的 token 认证，token 放在子协议列表里（`Sec-WebSocket-Protocol: penguin-browser.1, token.<token>`），从不出现在地址中；服务器选用 `penguin-browser.1`。`Origin` 必须是扩展的（`chrome-extension://dodgfhpcbmkjfcbgnoidablfgjjhhmgp`，dev 配置的服务器上可以是任何扩展），Cookie 一概不读。升级之前，外来的 `Origin` 得到 `403`，缺少或未知的 token 得到 `401`。
- 消息是 JSON 文本帧，沿用桌面 shell 的信封（`desktop-browser-command`、`-reply`、`-event`），另增加 `open-tab`、`close-tab`、`activate-tab` 和 `ping` 命令，以及 `tab-released` 事件。服务器先发送 `hello`，之后每 20 秒 ping 一次。
- 关闭码：`4001` 同一用户的另一个 Chrome 连上了（最后连上的接管）；`4003` 配对已被撤销；`4005` 子协议或 `hello` 的版本服务器不支持；`4008` ping 没有得到应答；`4009` 管理员的开关已关闭；`1012` 服务器正在重启。
- token 是 32 字节随机数，只显示一次，服务器只保存它的 SHA-256。反向代理必须为这个路径转发 `Upgrade`，与终端流相同。

### 事件

用户通道传送浏览器的事件：`builtin_browser_tabs`（`{tabs, activeTabId, backend}`，某一种后端的完整列表）、`builtin_browser_open` 和 `builtin_browser_close`（内置）、`builtin_browser_activity`（Agent 在某个标签页里开始或结束一次操作）、`builtin_browser_metrics`（内置）、`builtin_browser_backend`（`{backend}`，用户切换了后端）以及 `builtin_browser_extension`（`{state, extension?}`，用户的 Chrome `connected`、`disconnected`、被另一个 `replaced` 或已 `revoked`）。内置浏览器的事件发给每个管理员；Chrome 的事件发给它的用户。

## 桌面 shell、热更新与 Web 贡献

这组路由服务于桌面 shell、热更新和 Web App 自己的模块系统，而不是一般客户端。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/desktop/link` | 桌面链路：桌面应用向其数据根上的服务器打开的 WebSocket |
| GET | `/api/desktop/work` | 现在关闭服务器会中断什么：仍在运行的对话 `chats`、等待发送的消息 `messages`、后台运行的命令 `commands`、有程序在运行的终端 `terminals`，程序名在 `programs` 中 |
| POST | `/api/desktop/shutdown` | 应桌面应用的请求优雅关闭服务器；202 |
| GET | `/api/desktop/update` | 桌面应用更新器的状态：`{status}` |
| POST | `/api/desktop/update/check`、`/api/desktop/update/download`、`/api/desktop/update/install` | 把命令转发给桌面 shell；202 |
| GET / PUT | `/api/desktop/tray` | 读取系统托盘图标偏好：`{status}` / 转发更改：`{showTrayIcon?, locale?}` → 202 |
| POST | `/api/desktop/privacy-settings` | 请 shell 打开 macOS「隐私与安全性」的某个面板：`{pane}`（`files` 或 `fullDisk`）→ 202 |
| POST | `/api/desktop/window` | 请 shell 再打开一个桌面应用的窗口，显示 App → 202 |
| POST | `/api/hmr/assets/probe` | 热更新：报告存储缺少哪些 blob |
| PUT | `/api/hmr/blobs/:sha` | 热更新：按 sha256 上传一个 blob |
| POST | `/api/hmr/upgrade` | 热更新：把 platform、CLI 和 web bundle 一并升到新版本。构建无法完整运行全部已装插件时返回 `409` `plugins_unsatisfied`，`error.plugins` 逐个列出 `{specifier, disabled, reason}`；带上请求头 `x-penguin-unsatisfied-plugins: leave-out` 重发，推送照常完成，应答里以 `unsatisfiedPlugins` 附上同一份清单 |
| GET | `/api/contributions` | 以数据形式返回服务器模块和插件贡献给 Web App 的页面和标签页，以及开始页的贡献计数（`startMetrics`） |

- 每台服务器都提供这组路由，与服务器由谁启动无关。它们检查的是调用方：桌面应用写入数据根的会话（`sessionVia: "desktop"`），任何登录表单都签发不了这种会话。
- `GET /api/desktop/link` 是只接受这种会话的 WebSocket 升级（无会话返回 `401`，其他会话返回 `403`）。应用经它推送更新器与托盘状态，并接收下列路由中继的命令，每帧一条 JSON 消息。同一时间只连接一个应用：新的链路会替换旧的，旧链路以关闭码 `4001` 断开。
- `POST /api/desktop/shutdown` 需要管理员的 `desktop` 会话（否则返回 `403` `desktop_shell_only`）。它先应答，再立即开始优雅关闭。应用退出时用它停掉自己启动的服务器，更新前用它停掉本安装的服务器。`GET /api/desktop/work` 需要同样的会话；应用会先读取它，任何一项不为零时先询问用户。
- update、tray、privacy-settings 和 window 路由只响应桌面应用自己的窗口：其他任何会话都会得到 `403` `desktop_shell_only`。没有应用连接时，返回 `503` `shell_unreachable`。`showTrayIcon` 不是布尔值时，`PUT /api/desktop/tray` 返回 `400` `invalid_show_tray_icon`；`locale` 不是 `zh` 或 `en` 时返回 `400` `invalid_locale`；两个字段都未提供时返回 `400` `empty_tray_patch`。PUT 只确认收到更改；请用 GET 读回实际结果。
- `pane` 不是 `files`（文件与文件夹）或 `fullDisk`（完全磁盘访问权限）时，`POST /api/desktop/privacy-settings` 返回 `400` `invalid_privacy_pane`。shell 只在 macOS 上打开面板。
- `/api/hmr` 路由仅限管理员（`403` `forbidden`）。绑定在非环回地址上时还要求 HTTPS，否则返回 `403` `hmr_disabled`。只有 `PENGUIN_TRUST_PROXY=1` 时 `X-Forwarded-Proto` 才生效，而且只认单个值 `https`。升级完成后，每个已连接的客户端都会收到 `web_updated` 并重新加载。

## 流式传输（SSE）

实时投递使用 Server-Sent Events 而不是 WebSocket，分为两类通道。通道所载内容的顺序语义见[消息流与顺序](/message-flow)。

| 通道 | 路径 | 内容 |
| --- | --- | --- |
| 每个 Session | `GET /api/sessions/:sessionId/stream` | Session 的消息流和运行事件，包括子 Agent Session 的 `session_created` 以及目标模式事件 |
| 每个 Session（AMSP） | `GET /api/sessions/:sessionId/amsp` | 只有 Session 的记录和 `ping`，与 Agent API 提供的相同；见 [Session 流](/amsp#session-流) |
| 每个用户 | `GET /api/events` | `hello` 握手和跨 Session 的通知：`session_created`、`session_archived`、`session_deleted`、`session_state`、`session_background`、`session_approvals`、`session_unsaved`、`session_title`、`schedule_fired`、`schedule_queued`、`web_updated`、`themes_changed`、公司模式的 `org_*` 事件，以及只发给管理员的 `machines_changed` |
| 每个 Project 的机器 | `GET /api/projects/:projectId/machines/events` | 每台已连接机器自己的事件，各自带上来源机器的标记，由 hub 每台机器唯一的那次订阅合并而来（**socket hub 内每台机器一条事件流**） |

### 传输格式

默认（未命名）的 SSE 事件以单行 JSON 携带原始 AMSP 记录：SDK 产出、Trace 存储的就是这些记录（见 [AMSP 记录](/amsp-records)）。`/stream` 上有一处不同：用户 `image_url` 中、以及工具输出（流式或完整）`images` 中的 PNG、JPEG、GIF 或 WebP `data:` URL 以链接 `/api/sessions/:sessionId/stream-image/<sha256>` 写出，Session 的照片与截图不再以原尺寸随流下发（见上文 `GET /stream-image/:digest`）。`/amsp` 流与 Agent API 仍保留 `data:` URL。名为 `ping` 的事件是心跳（见[投递保证](#投递保证)）。名为 `server_event` 的事件携带 `ServerEvent` 联合类型：

```ts
export type ServerEvent =
  | { type: "approval_request"; id: string; toolCall: AmspRecord<ToolCallPayload>; origin?: string[] }
  | { type: "approval_closed"; id: string; toolCallId: string; origin?: string[] }
  | {
      type: "task_state";
      state: "idle" | "running" | "compacting";
      queued?: number;
      pendingSteering?: PendingSteeringInfo[];
      returnedSteering?: PendingSteeringInfo[];
      pendingFollowUps?: PendingFollowUpInfo[];
      subagents?: SubagentRuntimeInfo[];
      quiescent?: boolean;
    }
  | { type: "session_title"; sessionId: string; title: string }
  | { type: "session_state"; sessionId: string; projectId: string; state: "idle" | "running" | "compacting"; lastActiveAt: string; hasTrace: boolean }
  | { type: "session_background"; sessionId: string; processes: number; subagents: number }
  | { type: "session_approvals"; sessionId: string; count: number }
  | { type: "session_unsaved"; sessionId: string; unsaved: SessionUnsaved | null }
  | { type: "resync_required"; filled?: true }
  | { type: "credentials_updated" }
  | { type: "hello" }
  | { type: "heartbeat" }
  | { type: "web_updated"; rev: string }
  | { type: "themes_changed" }
  | { type: "machines_changed" }
  | { type: "machine_event"; machineId: string; event: ServerEvent }
  | { type: "session_created"; projectId: string; agentId: string; sessionId: string; source: SessionSource }
  | { type: "session_archived"; sessionId: string; projectId: string; agentId: string; archived: boolean }
  | { type: "session_deleted"; sessionId: string; projectId: string }
  | { type: "schedule_fired"; projectId: string; agentId: string; name: string; sessionId: string }
  | { type: "schedule_queued"; projectId: string; agentId: string; name: string; sessionId: string }
  | { type: "goal_started"; sessionId: string; objective: string; budget: number }
  | { type: "goal_round"; sessionId: string; round: number; used: number; budget: number }
  | { type: "goal_finished"; sessionId: string; outcome: "complete" | "blocked" | "budget_limited" | "aborted"; rounds: number; used: number }
  | { type: "org_run"; projectId: string; orgId: string; agentId: string; sessionId: string; kind: OrgTriggerKind }
  | { type: "org_channel"; projectId: string; orgId: string; channelId: string; message: OrgChannelMessage }
  | { type: "org_ticket"; projectId: string; orgId: string; ticketId: string; change: string }
  | { type: "org_budget"; projectId: string; orgId: string; agentId: string; state: "warned" | "paused" | "resumed"; ratio: number };
```

| 事件 | 触发时机 |
| --- | --- |
| `approval_request` | 工具调用需要人工审批 |
| `approval_closed` | 工具调用不再需要审批，因为它所在的运行已停止 |
| `task_state` | Session 的运行状态变化（`idle` / `running` / `compacting`） |
| `session_title` | 第一轮对话后，模型生成的标题已保存 |
| `session_state` | Session 的运行状态变化；`task_state` 在用户通道上的对应事件 |
| `session_background` | Session 的后台任务计数变化 |
| `session_approvals` | Session 中等待审批的工具调用数变化 |
| `session_unsaved` | 磁盘开始拒绝写入 Session 的部分 Trace，或已全部写入 |
| `resync_required` | `Last-Event-ID` 已被挤出缓冲区；客户端必须重新拉取历史。带 `filled` 时，缺少的记录已经写入，位置可能很靠前：客户端必须重新拉取全部历史 |
| `credentials_updated` | Project 的模型凭据发生变化 |
| `hello` | 用户通道上的握手 |
| `heartbeat` | 流自身的拍子，每 20 秒一次：出现在 `/api/events` 和机器的聚合流上，读取方据此分辨流是活着还是停住了 |
| `web_updated` | 热更新替换了对外提供的 web 资源；客户端需重新加载 |
| `themes_changed` | 导入、覆盖或删除了一个主题包；客户端重新读取 `GET /api/themes` |
| `session_created` | 一个 Session 现在存在了：由 Web App、CLI、定时任务或 Agent 派生子 Session 创建 |
| `session_archived` | Session 被归档或取消归档 |
| `session_deleted` | Session 被删除 |
| `schedule_fired` | 定时任务已触发，Prompt 已投递 |
| `schedule_queued` | 目标 Session 正在运行，这次触发已排队 |
| `goal_started` | 目标运行开始，在第一轮之前 |
| `goal_round` | 一轮目标运行即将开始 |
| `goal_finished` | 目标达到终止状态 |
| `org_run` | 组织的工作运行（工位会话）或工单会话已启动 |
| `org_channel` | 频道里有新消息 |
| `org_ticket` | 工单的状态、负责人、阻塞状态或贡献会话发生变化 |
| `org_budget` | 员工的预算进入警告、暂停或恢复状态 |

- `approval_request` 覆盖 `always-ask` 模式下的每个调用，以及 `read-only` 模式下带 `rw` 或未知权限的调用。待处理的审批会在重连时重新发送。
- `approval_closed` 结束一个没有得到回答的 `approval_request`：提问的运行已停止。改变审批模式不会回答已经打开的问题。得到回答的审批则以 `approval_decision` 记录结束。子 Agent 的调用在它自己的流上也会收到这两个事件，不带它的 `origin`。
- `task_state` 还携带排队的后续消息数量（`queued`）、仍在等待投递的插话消息（`pendingSteering`）、不会再有运行投递的消息（`returnedSteering`，最早的在前）、排队的后续消息本身（`pendingFollowUps`）以及活跃的子 Agent（`subagents`）。字段缺失表示没有。
- `idle` 状态的 `task_state` 另带 `quiescent`：Session 不再欠任何后台回报时为 `true`；Agent 在后台启动的命令或子 Agent 还会回报时为 `false`。为 `false` 时，回报会开启 Session 的下一个 Task；若最后一份欠着的工作不经回报就落定，随后补发一条 `quiescent: true` 的 `idle` `task_state`。`penguin run` 与 `penguin session input` 在 `quiescent: true` 的空闲时退出。子 Agent 的 `task_state` 与早于该字段的服务器不带它，此时客户端以第一次空闲为结束。
- 用户发给对话的消息，不论是启动 Task、插话还是作为后续消息排队，都在请求得到响应之前写入数据库，直到某次运行把它写入 Trace。`returnedSteering` 里是运行结束时没能投递的插话，以及运行在记录之前就失败的消息（例如图片无法保存）；服务端停止过之后，还包括当时没有被任何运行记录下来的全部消息，它们都不会自动启动。停止前刚交给某次运行的消息，先在 Trace 里核对，Trace 中没有才退回。Trace 无法读取时，消息不在 `returnedSteering` 里，读取或删除它返回 503 `not_settled`。退回的消息只属于发送它的人：其他人读取或删除时返回 409 `not_pending`。用本机 API token 发送的消息没有对应的用户，会退给打开这个对话的任意成员。发给在父 Session 内运行的子 Agent 的消息，以及服务端自己发送的输入（例如定时任务的），不保留。
- `session_title` 发送到 Session 的通道，以及 Project 所有者和成员的用户通道。
- `session_state` 用 `sessionId` 指明是哪个 Session、用 `projectId` 指明所属 Project，因此 Session 列表的每一行都能保持实时，而不只是客户端当前打开的那个会话；列表还能据此认出本 Project 中自己尚未持有的 Session，再按 id 单独拉取；Web App 的侧边栏只在该 Session 为活跃时才显示这一行。事件携带重绘这一行所需的字段，无需重新拉取：刚写入的 `lastActiveAt`，以及 `hasTrace`。状态为 `running` 或 `compacting` 时 `hasTrace` 必为 true，因为正在运行的 Session 必然已经启动过 Task。它发送到 Project 所有者和成员的用户通道。
- 以下情况会触发 `session_background`：命令超过让出窗口转入后台，或以 `run_in_background` 启动；进程退出或停止；后台子 Agent 开始一轮、结束一轮或释放。事件携带 `SessionInfo.backgroundTasks` 的当前值（`processes` = 仍在运行的后台命令会话数，`subagents` = 已转入后台、正处于一轮中的子 Agent Session 数），归零时同样发送，列表无需重新拉取就能撤下标记。两个计数都为零时，列表行和单个 Session 的 GET 会省略这个字段。受众与 `session_state` 相同。
- 以下情况会触发 `session_approvals`：工具调用升级给人审批（`always-ask` 下的每个调用，`read-only` 下读写或权限未知的调用）；某个审批得到回答；中断拒绝了所有等待中的审批（只发一个事件）。`count` 是 Session 当前的 `pendingApprovalCount`，归零时同样发送。调用本身以 `approval_request` 出现在该 Session 自己的流上，订阅时会重放。受众与 `session_state` 相同。
- 以下情况会触发 `session_unsaved`：磁盘拒绝写入 Session 的部分 Trace；原因发生变化；全部内容重新写入（此时 `unsaved` 为 `null`）。`unsaved` 是 `SessionInfo.unsaved` 的当前值：`reason` 为 `disk_full`、`no_permission` 或 `other`，`since` 是第一次写入被拒绝的时间。列表行和单个 Session 的 GET 只在有记录等待写入时带有这个字段。它也包括该 Session 运行过和正在运行的子 Agent。每当有缺少的记录写入，该 Session 自己的流还会收到带 `filled: true` 的 `resync_required`：之前读取的历史缺少这些记录；如果当时磁盘几乎已满，它们之后的位置也已改变。历史中的 `record_unsaved` 事件代表一条仍然缺少的记录。受众与 `session_state` 相同。
- `credentials_updated` 在 `PUT /models` 或签发 API key 的流程完成之后发送。缓存的运行时已失效，客户端应清除因认证失败而禁用的输入框状态。
- `heartbeat` 由端点自己的 SSE 写入方每 20 秒写出一次——出现在 `/api/events` 上和机器的聚合流上（**socket hub 内每台机器一条事件流**）。读取方以它为尺衡量自己的静默：套接字的 ping 和 SSE 注释行对流的使用者都是不可见的，若没有它，一条套接字仍健康、流却停住的连接会永远看起来像活着。
- `web_updated` 以 `rev` 携带新的 web 修订号，发送到每个用户通道。
- `session_created` 在每次创建时发送到 Project 所有者和成员的用户通道；子 Agent Session 还会同时发送到父 Session 的通道。`source` 是新 Session 的 `session_meta` 所记录的来源。通过 `PATCH /api/sessions/:id` 设置的标题以同样方式作为 `session_title` 宣告。
- `session_archived` 在 Session 被归档或取消归档时发送：来自 `PATCH /api/sessions/:id` 设置 `archived`，或已归档对话页的批量取消归档，每个 Session 一个事件。`archived` 是新的状态，列表据此移除已归档的行，或按 id 取回取消归档的行。它发送到 Project 所有者和成员的用户通道。
- `session_deleted` 对每个被删除的 Session 发送：来自 `DELETE /api/sessions/:id`、随它一并删除的子 Agent Session，以及已归档对话页的批量删除，每个 Session 一个事件，各客户端据此移除这一行。受众与 `session_archived` 相同。
- `schedule_fired` 的 `sessionId` 是接收 Prompt 的 Session，在新建 Session 模式下是一个新 Session。排队的触发会在 Session 空闲后发送。
- `goal_round` 携带 `used`，即目前累计的 Token 数。
- `org_*` 事件发送到 Project 成员的用户通道。`org_channel` 包含消息里的提及信息，客户端可据此判断消息是否指向自己。这些事件是尽力而为的；持久状态以组织路由为准。

### 投递保证

- 事件 id 在每个通道内单调递增，格式为 `<epoch>-<seq>`。
- 每个通道保留一个有界的重放缓冲区：最近 10,000 个事件或 8MB。
- 携带 `Last-Event-ID` 重连时，如果 id 仍在缓冲区内，服务器会重放缺失的事件；否则先发送 `resync_required`，客户端重新拉取 `/messages` 后再继续。客户端自己新建连接时，也可以改用查询参数 `lastEventId` 传递这个 id，因为 `EventSource` 无法设置请求头。两者同时出现时以请求头为准。
- 初始事件之后立即发送一个 `ping` 事件（`data: {}`，没有 `id:` 行），之后每 20 秒一次。与注释行不同，浏览器会把它交给页面，所以收到过它的客户端可以把长时间的静默判定为连接已死。它不带 id，既不改变客户端的 `Last-Event-ID`，也不改变重放位置。同一次心跳会复查连接背后的会话，会话已删除或已过期时结束该流，因此登录被吊销的客户端会立即停止接收，而不必等到下一次请求失败才发现。直接吊销会话的操作——管理员重置密码或删除账号——会当场结束该用户所有打开中的流，心跳是兜底。以本地 API token 鉴权的流没有对应的会话记录，不受影响。
- socket 连续 40 秒没有发出任何数据的流会被关闭（有写入挂起时最长 80 秒）。`ping` 每 20 秒一次，只有对端已不再读取时（半开的连接、卡住的代理），流才会安静这么久。仍然在线的客户端会发现流已结束，随即重连，并从最后一个事件 id 续传。
- 事件顺序：携带 `Last-Event-ID`（或 `lastEventId`）重连时，先到达重放的缺失部分（或 `resync_required`），然后是初始事件（权威的 `task_state` 快照和所有仍待处理的 `approval_request`），再是一个 `ping`，最后是实时流。两者都不带的新连接跳过重放，第一个事件就是 `task_state` 快照。
- 用户流与机器聚合流还每 20 秒发送一个 `heartbeat` 服务器事件，供各流自己的 watchdog 使用。

### 推荐的客户端模式

内置的 Web App 按以下顺序连接：

1. 先连接 `/stream`，把收到的事件缓存起来。
2. 用 GET 请求 `/messages` 获取历史。
3. 如果响应带有 `live`（有 Task 正在运行），丢弃缓存中游标已覆盖的 partial 事件，把 `live.fragments` 应用在历史之上。进行中的消息会重新出现，已流式输出的前缀原样保留。
4. 重放缓存的事件，去掉重叠部分。
5. 之后继续处理实时流。
6. 流发送过 `ping` 之后，50 秒内没有收到任何事件即判定连接已死：关闭它，并以查询参数 `?lastEventId=` 带上最后收到的 id 重新连接。页面重新可见时立即检查一次，因为后台的定时器会延迟执行。从不发送 `ping` 的流来自早于心跳事件的服务器，交给浏览器自带的重连处理。

## API 套接字（WebSocket）

API 套接字是同一个 API 的第二种传输，供自带的 Web App 使用（PRFC-0011）：一个标签页一条套接字，每一帧是对既有端点的一次调用，每个长期的流是一次不结束的调用。上文没有任何东西是它特有的——HTTP 与套接字进入同一批路由，一次调用的授权、校验与应答与它的 HTTP 孪生完全一致。

它有自己的 upgrade 路由：`GET /api/socket`（Upgrade；`@prismshadow/penguin-server/api` 的 `apiSocketPath()` 负责拼写）。握手沿用终端流的那一套——会话 Cookie、同源的 `Origin`（或没有），以及浏览器发送 `Sec-Fetch-Site` 时它的值须为 `same-origin`——之后套接字以该 Cookie 命名的用户身份服务每次调用，每次调用都以建立套接字时的[公共源](/security#网络暴露面)为地址，与 HTTP 请求一致。它不创建、不列出、也不触碰任何终端，不涉及终端 id，因此也没有可伪造的 id。运行时自有的前缀（`/api/auth`、`/api/hmr`、`/api/desktop`）回 `421 not_on_socket`，客户端改经 HTTP 发起。

帧是 JSON 文本帧，id 由客户端分配、在套接字生命周期内唯一：

```jsonc
// 客户端 -> 服务端
{ "id": 1, "call": { "method": "GET", "path": "/api/projects" } }
{ "id": 2, "call": { "method": "GET", "path": "/api/sessions/session-…/stream", "headers": { "last-event-id": "3-41" } } }
{ "id": 3, "call": { "method": "GET", "path": "/server/<machineId>/api/events" } }   // 机器的端点，路径与代理相同
{ "id": 4, "call": { "method": "GET", "path": "/api/projects/<projectId>/machines/events" } }   // 所有机器的事件，只有一条流
{ "id": 2, "cancel": true }                                                          // 结束一次流式调用
{ "id": 5, "ack": 262144 }                                                           // 流控：已处理的事件数据量

// 服务端 -> 客户端
{ "id": 1, "status": 200, "headers": { "date": "…" }, "body": { "projects": [] } }   // 一次性响应：一帧
{ "id": 2, "status": 200, "stream": true, "headers": { "content-type": "text/event-stream" } }
{ "id": 2, "event": "server_event", "eventId": "3-42", "data": "{\"type\":\"task_state\"}" }   // 即 SSE 的 event / id / data
{ "id": 2, "end": true, "reason": "closed" }                                        // "lagging"：带 last-event-id 重新发起
```

`call.headers` 只接受 `last-event-id`、`accept`、`content-type` 与 `x-flow`；凭据来自握手。JSON 正文以 `application/json` 发送；多部分正文与二进制响应（下载）不经套接字——后者回 `415 unsupported_transport`，客户端改用 fetch。服务端按 SSE 心跳的节奏 ping，两拍无应答即断开；发送积压超过水位的客户端，其流以 `reason: "lagging"` 结束——上文的投递保证对重新发起的调用与对一次重连完全相同。

带 `x-flow: credit` 的流式调用由客户端控速。服务端在流的起始帧回显该头，客户端看到回显后才发 `{id, ack}`，回报该调用已处理的各事件帧 `data` 长度之和（`ping` 不计）——早于确认流控的服务端遇到不认识的帧会关闭套接字。服务端在途的未确认数据不超过该调用的窗口——确认速率的 2 秒量，介于 32 KiB 与 1 MiB 之间，起始 64 KiB——一次成批传输因此不会在同一套接字的其他调用之前堆积几分钟的数据；节拍 `ping` 不占窗口。不带该头的调用从不被限速。一次性调用在应答读取期间被释放（取消、套接字关闭）时，不再发出应答帧。握手没有 `Origin`（另一个服务端，如本服务端拨向机器）或来自另一台电脑上的浏览器时，套接字以不保留上下文的 permessage-deflate 压缩各帧（每帧单独压缩，任何一帧的大小都不取决于其他帧的内容）；本机浏览器的套接字不压缩。

显式 Project aggregate 与 socket proxy 读取方的上游传输只走套接字。对于单机器 socket proxy 流，当没有通往该机器的套接字能承载这条流时，proxy 以 `502`/`504` 作答，原因见上文 **已连接机器的 API**，绝不改走 HTTP 转发，由该 proxy 读取方按自身退避重新发起。Project aggregate 对被关注机器的 dial/open 失败采用不同处理：聚合流自身保持打开，由 hub 在后台重试该机器，读取方不会因该机器失败而重开聚合流；只有聚合流自身结束、静默或因背压被结束时，才由读取方重开聚合流。显式聚合读取方只开一次调用——`GET /api/projects/<projectId>/machines/events`——而不是每台机器各开一次 proxy 调用；hub 把每台机器一次订阅扇入其中，并给事件标上来源机器（**socket hub 内每台机器一条事件流**）。该聚合读取方的流数量与机器数无关；socket hub 每台机器只持有一条上游流，不是每个读取方每台机器各一条。这描述的既是显式 aggregate/proxy 路径，也是默认的 Web App：它像任何显式读取方一样读取聚合流，每台机器一次订阅的保证同样覆盖它。

## 类型导入

所有 DTO 类型都能以仅类型导入的方式，从服务器包的 `@prismshadow/penguin-server/api` 子路径引入：

```ts
import type { ServerEvent, SessionInfo } from "@prismshadow/penguin-server/api";
```
