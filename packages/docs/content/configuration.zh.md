---
title: 配置参考
description: PenguinHarness 的每一项设置及其默认值与限制，从环境变量到 Project、Agent、记忆、密钥保险柜和定时任务文件。
---

PenguinHarness 的配置分三层：环境变量决定部署形态，Project 配置管理模型和凭证，Agent 配置定义单个 Agent 的行为。每个 Agent 还有自己的[记忆](#记忆)、[Vault](#vault) 和[定时任务](#定时任务)状态文件。

## 环境变量

CLI 和服务器启动时会从工作目录加载 `.env` 文件。

| 变量 | 说明 | 默认值 |
| --- | --- | --- |
| `PENGUIN_HOME` | 数据根目录 | `~/.penguin/data` |
| `PENGUIN_MACHINE_HOME` | 工作台存放这台电脑上本 OS 用户的所有 PenguinHarness 共用内容的位置（machine 级） | `~/.penguin/machine` |
| `PORT` | Web 服务监听端口 | `7364` |
| `HOST` | Web 服务监听地址 | `127.0.0.1` |
| `PENGUIN_WEB_DB` | 服务器 SQLite 数据库路径 | `<root>/web.db` |
| `PENGUIN_WEB_DIST` | 前端静态资源目录 | 服务器包自带的 `web-dist`（源码检出中为 `packages/web/dist`） |
| `PENGUIN_PREVIEW_ORIGIN` | 提供 Workspace HTML 预览的源，例如 `https://preview.example.com` | 未设置：每次请求推导对应的回环地址 |
| `PENGUIN_GO_ORIGIN` | 服务端发起 Penguin Go Key 授权和余额查询时调用的可信源 | `https://go.penguin.ooo` |
| `MODELSCOPE_BRIDGE_URL` | 服务端发起 ModelScope Key 授权时调用的授权中转层地址 | `https://go.penguin.ooo/modelscope` |
| `PENGUIN_TRUST_PROXY` | 设为 `1` 时信任 `x-forwarded-proto` 与 `x-forwarded-host` 请求头 | 未设置：两者都忽略。桌面应用的服务端会设置它 |
| `PENGUIN_SEED_ADMIN_PASSWORD` | 预置内置管理员的固定初始密码（自动化测试 / e2e） | 未设置：生成随机密码 |
| `PENGUIN_LANG` | CLI 语言（`en` / `zh`），用 `penguin config lang` 设置 | `en` |
| `PENGUIN_UPDATE_CHECK` | 设为 `off` 时关闭 Web App 的新版本检查 | 启用 |
| `PENGUIN_NO_LOGIN_SHELL_ENV` | 设为任意非空值后，桌面应用在 macOS/Linux 上从图形界面启动时不再导入登录 shell 的环境变量 | 未设置：照常导入 |
| `PENGUIN_SHELL` | 运行 Agent 命令的 shell（可执行文件名或路径） | 未设置：自动选择，见[工具与审批](/tools#命令会话) |
| `PENGUIN_CLI_ENTRY` | 本安装提供给所运行 Agent 的 CLI 入口脚本（见 [PATH 启动脚本](#path-启动脚本)） | 由 `penguin server` / `penguin web` 和桌面应用设置 |

说明：

- `PENGUIN_TRUST_PROXY`：当部署在终结 TLS 的反向代理之后时设置。代理必须原样保留外部的 `Host` 请求头，并把 `x-forwarded-proto` 覆盖为 `https`；还应当用外部主机名覆盖 `x-forwarded-host`，或者删掉它。服务端对每个头都只认单个值：代理追加而不是覆盖时产生的列表不予采信，格式不对的值也一样。服务端据此得出浏览器所在的地址，即[公共源](/security#网络暴露面)：会话 Cookie 带上 `Secure` 标记，热更新的网络检查能识别出 HTTPS，模型厂商的授权也跳回这个地址。写请求的 `Origin` 则与转发的协议加原样的 `Host` 比对。不设置，或者代理改写了 `Host`、在 `x-forwarded-proto` 上追加了值，Web App 的每个写请求（包括登录）都会被 `403` `cross_origin_write` 拒绝。外部主机名也应当启用 HSTS。桌面应用内嵌的服务端会自己设置它：它只监听回环地址，从外部只能经 Penguin Remote 中继访问，中继的客户端应当让 `Host` 保持为公网主机名，并把 `x-forwarded-proto` 覆盖为 `https`、把 `x-forwarded-host` 覆盖为公网主机名，各只带一个值。
- `PENGUIN_SEED_ADMIN_PASSWORD`：不设置时，预置管理员时会生成一个随机密码，哈希后立即丢弃，没有人见过；账号通过首次登录链接认领。
- `PENGUIN_GO_ORIGIN`：它是服务端配置，不接受浏览器指定的端点。取值必须是不带路径的 HTTPS 源；只有 `localhost`、`127.0.0.1` 和 `[::1]` 这类集成环境可以用明文 HTTP。带路径、凭据、查询参数或 fragment 的取值会在启动时被拒绝。见[连接账户](/models#连接账户)。
- `MODELSCOPE_BRIDGE_URL`：与 `PENGUIN_GO_ORIGIN` 一样是服务端配置，不接受浏览器指定的端点。它必须是不带凭据、查询参数或 fragment 的 HTTPS 地址。不同之处是**它允许带路径前缀**，因为生产环境的中转层就挂在 `https://go.penguin.ooo/modelscope` 下。见[连接账户](/models#连接账户)。
- `PENGUIN_UPDATE_CHECK`：设为 `off` 只关闭自动的版本检查，不影响其他对外请求：模型请求、已启用的远程控制连接、Key 授权和代理测试照常联网。
- `PENGUIN_NO_LOGIN_SHELL_ENV`：不设置时，导入只填补启动过程没有设置的变量。见[桌面应用快速开始](/quickstart-desktop)。
- `PENGUIN_CLI_ENTRY`：未设置时，从源码检出启动的服务器提供该检出自己的 CLI（见 [PATH 启动脚本](#path-启动脚本)）。开发入口 `pnpm dev`、`pnpm desktop` 和 `pnpm penguin` 会清掉继承来的值（例如已安装应用的终端传下来的值），始终使用检出自己的 CLI；打包版与安装版的启动仍以它为准。

### Agent 所执行命令的环境

Agent 用 `exec_command` 运行的命令继承宿主环境，但有以下改动：

- **移除：** `PORT`、`HOST`、`FORCE_COLOR`、`CLICOLOR_FORCE` 以及所有 `PENGUIN_*` 变量。这些变量配置的是 PenguinHarness 本身，不是命令。如果不移除，`exec_command` 启动的开发服务器会读到 `PORT`，试图绑定本应留给 PenguinHarness 的端口，而不是自己另选。
- **代理：** 在服务器运行的 Session 中，由[设置](/settings#代理选项)里的 **Agent 环境使用代理** 开关决定代理变量。关闭时移除 `HTTP_PROXY`、`HTTPS_PROXY` 和 `ALL_PROXY`；开启时注入已配置的代理地址，没有配置地址时透传宿主的变量。
- **密钥保险柜：** 之后再叠加 Agent 的[密钥保险柜](#vault)，所以在保险柜里设置的 `PORT` 或 `PENGUIN_*` 变量确实能传给命令。
- **控制变量：** 由服务器驱动的 Session 随后注入 `PENGUIN_API_URL`、`PENGUIN_API_TOKEN`、`PENGUIN_PROJECT_ID`、`PENGUIN_AGENT_ID` 和 `PENGUIN_SESSION_ID`（公司模式下还有 `PENGUIN_ORG_ID`），Agent 自己发起的 `penguin` 调用因此能到达运行它的服务器。这些变量会覆盖密钥保险柜里的同名条目。见 [CLI 参考](/cli)。
- **强制：** `GIT_EDITOR`、`GIT_TERMINAL_PROMPT`、`TERM`、`PAGER` 和 `GIT_PAGER` 始终取固定值，命令不会因为等待编辑器、凭证提示或分页器而卡住。任何来源都无法覆盖它们，密钥保险柜也不例外。 命令继承已设置的 `NO_COLOR`。

### PATH 启动脚本

Agent 运行的每条命令，PATH 的第一位都是本安装自带的 `penguin`。服务器启动时会在 `<root>/bin/penguin` 写入一个启动脚本：脚本用服务器自己的 Node 运行 `PENGUIN_CLI_ENTRY` 指向的 CLI 入口，并把这个目录放到每条命令 PATH 的最前面。这样，命令里调用的 `penguin` 就是 Agent 正在运行的这套 harness，无论机器上全局装的是什么版本。它连接的也是这套 harness：只要 `PENGUIN_HOME` 尚未设置，启动脚本就为它启动的 CLI 把它设为本服务器的数据根目录，且只作用于这个 CLI；服务器的数据库不在 `<root>/web.db` 时，还会一并设置 `PENGUIN_WEB_DB`。

终端面板打开的终端也会在你自己的 shell 启动文件运行之后，把同一个目录放到 PATH 最前面，因此在终端里输入的 `penguin` 同样是本安装的。在 bash、zsh 和 fish 里，这个目录在每个提示符出现前都会回到最前面，排在你自己的提示符钩子之后执行，插件在启动之后才加上的钩子也不例外。要在这里运行别的 `penguin`，请使用它的完整路径，或在启动文件里定义名为 `penguin` 的 alias 或函数：shell 会先查找它们，再查 PATH。终端的环境不带服务器自己的 `PENGUIN_*`、`PORT` 和 `HOST` 变量，所以无论 `penguin` 还是你在终端里启动的服务器，都不会沿用本服务器的设置；你自己的启动文件导出的变量照常生效。其中属于你自己的设置会保留：`PENGUIN_LANG`、`PENGUIN_UPDATE_CHECK`、`PENGUIN_NO_LOGIN_SHELL_ENV`、`PENGUIN_SHELL`、`PENGUIN_INSTALL_DIR`、下载与更新源的变量（`PENGUIN_DOWNLOAD_*`、`PENGUIN_UPDATE_SOURCE`、`PENGUIN_UPDATE_SPEED_PROBE`），以及 `PENGUIN_GO_API_KEY` / `PENGUIN_GO_BASE_URL`。没有启动脚本时，终端会保留服务器的 `PENGUIN_HOME` 和 `PENGUIN_WEB_DB`，因为此时没有别的途径让 `penguin` 找到这台服务器。

从源码检出启动的服务器，其每个终端的第一行会写明 `penguin` 运行的是哪份 CLI，以及它的数据根目录。这一行由你的 shell 在第一个提示符出现前、你的启动文件运行之后打印（它们输出的内容排在这一行之上），因此反映它们的设置：启动文件导出了 `PENGUIN_API_URL`，或指向另一个数据根目录的 `PENGUIN_HOME` 时，这一行会改为说明此处的 `penguin` 连接的是那台服务器，而不是这个实例。在 cmd，以及 bash、zsh、fish、sh 和 PowerShell 以外的 shell 里，这一行由服务器在 shell 启动前写入，内容不变。

这个目录既前置到环境变量里，也前置到 shell 内部，因为命令通过登录 shell 运行，而登录 shell 的 profile 常常随后重写 PATH。这也让它排在[密钥保险柜](#vault)里设置的 `PATH` 之前，而保险柜里的 `PATH` 原本会整体替换继承来的值。

启动脚本在每次启动时都会重写，因此安装位置移动后，下次启动会自动跟上。没有可指向的入口时就不写启动脚本，`penguin` 的解析结果与没有启动脚本时相同。从源码检出启动、而检出自己的 CLI 无法运行的服务器，则写入一个说明原因并以失败退出的启动脚本，不让别的安装的 `penguin` 顶替。

### Workspace 预览源

`PENGUIN_PREVIEW_ORIGIN` 与应用本身的源必须在**主机名**上不同，不能只是端口不同：Cookie 不区分端口，换个端口仍然共享同一个会话 Cookie。

- **本地使用：** 保持不设置。应用会规范化到 `localhost`，预览由 `127.0.0.1` 提供，不需要配置，也不需要 DNS。
- **局域网地址或正式域名：** 必须设置。否则预览会回退到同源沙箱，`localStorage`、Cookie 和第三方嵌入都无法工作。使用正式域名时，会话 Cookie 要保持 host-only（不设 `Domain=`），否则同级子域名会共享这个 Cookie。

值无法解析时，服务器会在启动时直接停止，而不是静默回退。

### 供应商凭证变量

模型的 base URL、协议与 API key 各自只从 Project 配置解析：先取模型自己的值，再取所在分组 `[providers.<id>]` 的值（见[分组连接信息](#分组连接信息)）。PenguinHarness 把这些值原样交给模型路由到的 [MMSP](https://www.npmjs.com/package/@prismshadow/mmsp) 客户端，没有 key 时怎么办由客户端决定：只有不带 base URL，或 base URL 就是该客户端自己的缺省端点（如 DeepSeek 的 `https://api.deepseek.com`）时，它才读取自己的 `*_API_KEY`；不带 base URL 时，端点取它的 `*_BASE_URL`，没有则取缺省端点。没有 key、却带其他 base URL 的模型，在任何请求之前即被拒绝，无论环境里有什么；唯一的例外是走 `mmsp` 客户端的模型，即开放的 MMSP 服务器，它不发送任何 key。要用厂商变量访问厂商的第二个主机、代理或 Bedrock，就让模型与分组的 base URL 都留空，在 key 旁一并设置厂商的 `*_BASE_URL`（如 `ANTHROPIC_BASE_URL=bedrock://us-east-1`）。要使用文件里的其他 base URL，就把 key 也写进文件。见[设置 API key](/models#设置-api-key)。

| 分组 | API key | Base URL |
| --- | --- | --- |
| deepseek | `DEEPSEEK_API_KEY` | `DEEPSEEK_BASE_URL` |
| anthropic | `ANTHROPIC_API_KEY` | `ANTHROPIC_BASE_URL` |
| openai | `OPENAI_API_KEY` | `OPENAI_BASE_URL` |
| minimax | `MINIMAX_API_KEY` | `MINIMAX_BASE_URL` |
| google | `GEMINI_API_KEY` | `GEMINI_BASE_URL` |
| zhipu | `ZAI_API_KEY` | `ZAI_BASE_URL` |
| moonshot | `MOONSHOT_API_KEY` | `MOONSHOT_BASE_URL` |

新建 Project 不给这七个一方厂商分组写 `base_url`，组内没有 key 的模型因此读取上表的变量；base URL 是厂商缺省端点的分组或模型同样读取。网关分组（openrouter、fireworks、siliconflow、atlascloud、runcrate、tokendance、opencode-go、qwen-pay-as-you-go、qwen-token-plan、modelscope）的分组带网关的 base URL，组内模型须在文件里有 key：它们的 OpenAI 兼容客户端会读取 `OPENAI_*`（opencode-go 中走 Anthropic Messages 的模型读取 `ANTHROPIC_*`），里面存的是你的 OpenAI 或 Anthropic key。custom 或自建分组的模型若在任何一层都不带 base URL，则读取其协议客户端的那对变量（OpenAI 兼容协议为 `OPENAI_*`），请求发往该客户端的缺省端点（`https://api.openai.com/v1`），设置了 `OPENAI_BASE_URL` 时发往它。vllm 分组的客户端读取 vLLM 自己的那对变量 `VLLM_API_KEY` 与 `VLLM_BASE_URL`，从不读取 `OPENAI_*`：新建 Project 把 `vllm serve` 默认监听的 `http://127.0.0.1:8000/v1` 写为该分组的 base URL；任何一层都不带 base URL 的 vllm 模型发往 `VLLM_BASE_URL`，未设置时同样发往该地址。Penguin Go 与 ModelScope 只从分组的连接信息取 key：在分组标题栏连接，或在分组设置里粘贴 key。`PENGUIN_GO_API_KEY` 与 `PENGUIN_GO_BASE_URL` 不再读取；只设置过这两个变量的用户，请在 Penguin Go 的分组标题栏重新连接，或粘贴 key。MiniMax 的官方 Responses 客户端使用 `MINIMAX_*`；内置的 MiniMax 预设不带 base URL，经这个客户端的缺省端点到达官方端点。走 `mmsp` 客户端（MMSP 服务器）或 `openai-chat-vllm-adapter` 客户端（vLLM 服务器）的模型有 `base_url` 而没有 `api_key` 时不发送任何 key，未设置 key 启动的服务器正是这样接受请求；vLLM 客户端发送 vLLM 的占位 key `EMPTY`。供应商分组和内置模型目录见[模型与供应商](/models)。

## Project 配置

`<root>/projects/<project>/.project_config.toml` 是 Project 唯一的配置文件：隐藏文件，以 0600 权限写入，凭证内联在文件里：每个分组在 `[providers.<id>]` 存一份，模型条目上只存覆盖分组的值。模型的标识始终是 `(provider, model_id)` 这一对，绝不把字符串拼接成单个 id；指向这个文件的每处引用都同时带上两部分，也绝不会只凭 `model_id` 推断供应商。

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `name` | 字符串 | — | Project 显示名；未设置时显示 id |
| `default_model` | 成对引用 | — | 指向默认模型的 `{ provider, model_id }` 成对引用；必须指向 `models` 里的条目 |
| `vision_model` | 成对引用 | — | 为纯文本模型读取图像的视觉模型（`read_file` 会把图像交给它）；成对引用 |
| `[tools]` | 表 | — | 插件所提供工具绑定的模型，每个绑定一行 `key = { provider = "…", model_id = "…" }`，键由插件声明。在 Project 设置中选择；删除模型即解除绑定 |
| `[default_chat]` | 表 | — | 新对话的预填默认值；见[新对话默认值](#新对话默认值) |
| `[command_policy]` | 表 | 关闭，带出厂规则集 | shell 命令的需确认与拒绝规则，打开后先于审批模式生效；见[命令策略](#命令策略) |
| `[plugins]` | 表 | — | Project 要求的服务端插件；见[插件](#插件) |
| `[providers.<id>]` | 表 | — | 分组的连接信息，组内模型跟随它；见[分组连接信息](#分组连接信息) |
| `[[models]]` | 表数组 | — | 可用的模型条目 |


### 模型条目

Gemini 4 Argon 在 `google` 和 `penguin-go` 分组使用 `model_id = "gemini-4-argon"`，在 `openrouter` 分组使用 `model_id = "google/gemini-4-argon"`。预置条目分别使用 Google 官方 Interactions 客户端、MMSP HTTP 和 OpenRouter Responses。Gemini 4 Neon 在 `google` 分组使用 `model_id = "gemini-4-neon"`，在 `openrouter` 分组使用 `model_id = "google/gemini-4-neon"`，分别使用 Google 官方 Interactions 客户端和 OpenRouter Responses。已有 Project 可在模型库页面点击**同步新增模型**补齐这些条目。

协议与所在分组不同的条目会在自身存储 `client_type`。例如 OpenRouter 的图像预置固定使用 Images 客户端，而分组使用 Responses：

```toml
[[models]]
provider = "openrouter"
model_id = "google/gemini-nano-banana-2.1"
client_type = "openai-image"
```

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `provider` | 字符串 | — | 供应商分组；与 `model_id` 一起构成条目的唯一键 |
| `model_id` | 字符串 | — | 上游请求 id，原样发给 MMSP |
| `context_window` | 数字 | — | 上下文窗口大小 |
| `client_type` | 字符串 | 分组的；两者都没有时按 `model_id` 开头的厂商系列路由 | 该模型自己的 MMSP 客户端类型 |
| `display_name` | 字符串 | 内置模型目录中的名称 | 显示名；与模型目录不同时才会持久化 |
| `vision` | 布尔 | `true` | 模型是否接受图像输入 |
| `max_tokens` | 数字 | Agent 的 `model.max_tokens` | 单个模型的最大输出 Token；设置后覆盖 Agent 的 `model.max_tokens` |
| `max_output_tokens` | 数字 | — | 模型自身的输出上限，即供应商公布的数值。内置模型目录知道时由目录写入；任何请求都不会超过它 |
| `fast_mode` | 布尔 | 关闭 | 单个模型的快速模式（供应商收取溢价的快速服务档位） |
| `thinking_levels` | 字符串列表 | 为该模型推导的等级 | 思考等级选择器为该模型列出的等级；从推导出的等级中选，至少两档 |
| `pricing` | 表 | — | 三档价格 `cache_read` / `cache_write` / `output`，以美元每百万 Token 计价（`unit = "usd_per_mtok"`），是文本价。可选的 `image` / `video` / `audio` 子表按档给对应模态定价，`tool.output` 按次给计费的工具调用定价。这里记的始终是牌价 |
| `api_key` | 字符串 | 分组密钥（以能借给该条目为限）；没有时，若解析不出 `base_url` 或解析出的是客户端缺省端点，为客户端自己的环境变量 | 该模型自己的内联凭证 |
| `base_url` | 字符串 | 分组的；两者都没有时为客户端的缺省端点 | 该模型自己的 base URL |
| `created_at` | 字符串 | — | `api_key` 的写入时间（ISO 8601）；由界面层维护的展示字段 |

字段说明：

- `client_type`：自定义端点使用通用协议客户端：`openai-responses`、`ant-messages`、`openai-chat`、`google-genai`（Google 的 generateContent）或 `mmsp`（MMSP 服务器）。Web 对话框能根据 base URL 检测前四种协议。MMSP 需要手动选择。0.4.2 之前的写法 `openai` 是 `openai-chat` 的废弃别名，读取时会规范化。MMSP 的其他客户端类型同样可用：厂商的官方客户端（`openai-official`、`anthropic-official`、`google-official`、`zai-official`、`moonshot-official`、`deepseek-official`、`minimax-official`），以及其余通用客户端（`openai-chat-vllm-adapter`、`openai-embedding`）。`gemini-official` 是 MMSP 0.5.2 之前 `google-official` 的名称，仍然可用，并按原样保留。不设置时，模型 id 路由到它开头的厂商系列（`gpt-`、`text-embedding-`、`claude-`、`gemini-`、`glm-`、`kimi-`、`deepseek-`、`minimax-`）的官方客户端；其他系列的 id 必须设置 `client_type`。
- `fast_mode`：只持久化 `true`。只有 MMSP 客户端能支持快速模式的模型才会提供这个选项，其他模型会拒绝携带它的请求。见[模型](/models#快速模式)。
- `thinking_levels`：只收窄选择器，请求仍发送已保存的等级。模型不再区分的等级会被忽略，剩下不足两档时选择器列出全部推导等级。见[模型](/models#收窄模型的等级)。
- `pricing`：三个标量是文本 Token 的价格。`[models.pricing.image]`（或 `video`、`audio`）子表用同样的三个键给该模态定价，没写的档沿用文本价。`[models.pricing.tool]` 的 `output` 是每次计费工具调用（联网搜索、抓取）的美元价，不写则调用不计费。只有标量的价格表与从前一样，全部按文本计价。这里记的是牌价。正在进行的促销不写入这个文件：服务端把它保存在 `web.db` 里，计算成本时再从牌价中扣除。见[价格与促销](/models#价格与促销)。
- `base_url`：新建 Project 时，各网关的端点存在其分组上；预置条目只在与分组不同时才存自己的（OpenCode Go 的 Anthropic Messages 条目、custom 里的 Atria Dawn）。使用模型时不会补上缺少的值：直连厂商的条目没有 base URL，请求发往厂商的缺省端点，或它的 `*_BASE_URL` 变量。
- `api_key`：为空时使用分组密钥，除非条目自己的 `base_url` 与分组的不同 origin（见[分组连接信息](#分组连接信息)）。两者都没有时，只有解析不出 `base_url`、或解析出的是客户端缺省端点时，才使用客户端自己的环境变量（见[供应商凭证变量](#供应商凭证变量)）；其余条目需要自己的或分组的 key。

配置 Hy4 时，TokenDance 使用 `provider = "tokendance"` 和 `model_id = "hy4"`，OpenRouter 使用 `provider = "openrouter"` 和 `model_id = "tencent/hy4"`。这两条预设的协议均为 `openai-responses`。

```toml
default_model = { provider = "deepseek", model_id = "deepseek-flash" }

[providers.deepseek]
api_key = "sk-..."
created_at = "2026-10-02T08:00:00.000Z"

[providers.openrouter]
base_url = "https://proxy.example.com/openrouter/v1"
client_type = "openai-responses"

[[models]]
provider = "deepseek"
model_id = "deepseek-flash"
context_window = 1000000

[models.pricing]
unit = "usd_per_mtok"
cache_read = 0.005714
cache_write = 0.285714
output = 1.142857

[[models]]
provider = "openrouter"
model_id = "openrouter/free"
context_window = 128000
vision = false
api_key = "sk-or-..."
```

deepseek 条目不存 key，使用分组密钥；openrouter 条目发往其分组设置的代理，使用分组的协议和自己的 key。`pricing.unit` 目前始终是 `usd_per_mtok`（美元每百万 Token）。三档价格对应 `token_usage` 的三个计数器，子表对应它的 `modalities` 细分。以一个图像模型的条目为例：

```toml
[models.pricing]
unit = "usd_per_mtok"
cache_read = 1.5
cache_write = 1.5
output = 7.5

[models.pricing.image]
output = 30
```

通过 CLI（`penguin config model …`）或 Web App 的「模型库」页面编辑这个文件。

> [!WARNING]
> 服务运行期间不要手动编辑 `.project_config.toml`。模型无权读写这个文件。

### 分组连接信息

`[providers.<id>]` 存一个分组的连接信息，以 provider id 为键：内置分组或你创建的分组。新建 Project 的文件为目录给出端点或协议的每个内置分组写好这张表：网关的 base URL 与协议、Penguin Go 的中转 base URL、vLLM 的协议与本地 base URL `http://127.0.0.1:8000/v1`。一方厂商分组与 custom 没有。模型库页面的分组设置与连接分组时都会写入它，不带 `--model-id` 的 `penguin config model add --provider <分组>` 同样写入。自建分组的这张表随该分组最后一个模型一并删除。

| 键 | 类型 | 说明 |
| --- | --- | --- |
| `api_key` | 字符串 | 分组密钥，组内没有自己 key、访问分组端点的模型都使用它 |
| `base_url` | 字符串 | 分组的 base URL |
| `client_type` | 字符串 | 分组的 MMSP 客户端类型；模型自己的 `client_type` 优先于它 |
| `created_at` | 字符串 | `api_key` 的写入时间（ISO 8601）；由界面层维护的展示字段 |

模型的每个连接字段各自解析，取第一个非空值：

| 字段 | 解析顺序 |
| --- | --- |
| `base_url` | 模型条目 → 分组 → 无：客户端的缺省端点 |
| `client_type` | 模型条目 → 分组 → 无：按 `model_id` 路由 |
| `api_key` | 模型条目 → 分组（以能借给该模型为限）→ 无：客户端自己的环境变量，仅限不带 `base_url` 或为客户端缺省端点时（见[供应商凭证变量](#供应商凭证变量)） |

这些值的唯一来源是这个文件。内置模型目录只是参考：新建 Project 时，以及模型库页面的**同步新增模型**与**恢复默认**会把目录写进文件，构建请求时从不读目录。key 属于签发它的端点：分组密钥只借给没有自己 `base_url` 的模型，或自己的 `base_url` 与分组 `base_url` 同 origin（scheme、host、port）的模型。OpenCode Go 的 Anthropic Messages 条目位于 `https://opencode.ai/inference/go/anthropic`，与分组的 `https://opencode.ai/inference/go/openai/v1` 同 origin，能借到；custom 里自带端点的 Atria Dawn 借不到。

### 新对话默认值

`[default_chat]` 块为 Web App 的新对话预填默认值，在 **Project 设置** 的 **默认值** 标签页管理。每个键都可选且相互独立；加载时发现无效的值会直接丢弃，不影响其他键。`approval_mode` 例外：不是任何一种模式的值（例如拼错的值）按 `always-ask` 处理，不会当作未设置。此时**默认值**标签页会引用文件里的原文，服务器日志也会记一次文件与该值。

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `agent_id` | 字符串 | — | 新对话预选的 Agent；必须是已存在的 Agent |
| `workspace` | 字符串 | 临时 Workspace | 预填的 Workspace 目录 |
| `approval_mode` | 字符串 | `allow-all` | 预填的审批模式：`allow-all`、`deny-all`、`read-only` 或 `always-ask` |
| `thinking_level` | 字符串 | 默认模型自身的默认等级 | 新对话思考等级（`none` / `low` / `medium` / `high` / `xhigh` / `max`）：新建 Agent 写入的等级，也是配置里没有 `model.thinking_level` 的 Agent 的回退值 |

默认模型不在这个块里：它仍然是顶层的 `default_model`。

### 插件

`[plugins]` 表列出 Project 要求的[服务端插件](/skills#服务端插件)，供所有机器共用，在**插件市场**页面只读；页面安装与移除写入所看机器的 `[plugins.<machineId>]` 表。每个键是一个包名，值是形如 Cargo `[dependencies]` 的要求：

插件页不提供会移除共用表与其他机器条目的整包 Delete plugin。「安装到 Agent」仍管理 Agent 副本，模块 Remove 只写所看机器自己的表。前一次 Project 访问的响应（包括离开后再回到同一 Project）不会替换当前模块快照。

```toml
[plugins]
"@penguinharness/sandbox-bwrap" = "*"
"@scope/name" = "1.2.3"
"@scope/other" = { version = "1.2" }
```

- `"*"` 表示部署发布的任意版本。版本字符串和 `{ version = "…" }` 形式会作为要求保留下来；目前加载只看包名。
- 服务器运行所有 Project 表的并集，因此任何一个 Project 要求的插件，都会为所有 Project 加载。
- 读取文件时，其他形式的条目会被丢弃，文件的其余部分照常加载。`plugins` 键不是表时，视为不要求任何插件。
- 空表照样写成空表，表示这个 Project 不要求任何插件。
- 随 PenguinHarness 发布、提供应用中心系统应用的插件始终留在列表里：会让本服务端不再为该 Project 运行它的写入以 `409` `system_app_module_locked` 拒绝；手工从文件中删掉的条目，服务器下次启动时写回本服务端的 `[plugins.<machineId>]` 表。

## 命令策略

`[command_policy]` 块是 Project 为 shell 命令设下的护栏：一组在审批边界直接生效的规则。每条规则对命中的命令要么直接拒绝（`deny`），要么等人允许后才放行（`ask`）。

只有块里写着 `enabled = true` 时策略才生效。块里没有这个键，或者根本没有这个块，都算关闭。文件里无法识别的值不会让策略变松，见[无法识别的值](#无法识别的值)。新建的 Project 带着出厂规则，策略处于关闭状态。

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `enabled` | 布尔 | 关闭 | 总开关。只有 `enabled = true` 才打开策略；每次保存都写成 `true` 或 `false` |
| `[[command_policy.rules]]` | 表数组 | 出厂规则集 | 规则列表。存储为空列表表示没有规则；不存储列表则表示使用出厂规则集 |

每条规则包含以下键：

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `name` | 字符串 | — | 在设置界面中标识这条规则 |
| `pattern` | 字符串 | — | JavaScript 正则表达式源码，与空白符归一化后的命令匹配。须能在服务端的运行时上编译：编译不过的已存规则在匹配命令时被跳过，记一次日志，并在设置页标出 |
| `description` | 字符串 | — | 可选的描述 |
| `enabled` | 布尔 | 启用 | 单条规则的开关 |
| `action` | `"deny"` \| `"ask"` | `"deny"` | 命中后怎么办：`deny` 拒绝调用；`ask` 无论审批模式都交人决定。只以 `action = "ask"` 的形式存储 |

```toml
[command_policy]
enabled = true

[[command_policy.rules]]
name = "rm-recursive-force"
pattern = "…" # seeded from the factory set
description = "rm with recursive + force flags in one command (rm -rf and friends)"
action = "ask"

[[command_policy.rules]]
name = "gh-pr-merge-close"
pattern = "…" # seeded from the factory set
description = "gh pr merge / close — a pull request is merged or closed only with a person's go-ahead"
action = "ask"

[[command_policy.rules]]
name = "no-force-push"
pattern = "git push [^;|&]*--force"
enabled = false
```

打开 Web App 的 **Project 设置**，在 **安全策略** 标签页管理这套策略，打开那里的 **启用策略**，规则才会生效。只有 Project 所有者能编辑；成员看到的是当前生效的策略。

### 无法识别的值

拼错或类型不对的值按更严格的一侧处理。**安全策略**标签页会指出是哪一个、实际按什么处理，服务器日志记一次文件与该值；下次保存时，写入的就是标签页上显示的策略。

| 文件里的内容 | 实际生效 |
| --- | --- |
| `enabled` 既不是 `true` 也不是 `false`，或 `command_policy` 不是表 | 策略打开 |
| `rules` 不是列表 | 出厂规则集 |
| 规则没有 `name` | 规则照常生效，以它在列表中的位置命名（`rule 2`） |
| 规则的 `enabled` 不是布尔值 | 规则启用 |
| 规则的 `action` 不是 `"deny"` 或 `"ask"` | `deny` |
| 规则没有 `pattern` | 不生效：没有可匹配的正则表达式，不拦截任何命令 |

### 生效方式

- **检查范围：** 两个会触达 shell 的工具：`exec_command` 的 `cmd`（启动的命令）和 `input_command` 的 `chars`（往运行中的命令键入的内容）。
- **生效时机：** `Session.run` 会用策略包住注入的审批回调，在任何审批模式下（`allow-all` 也不例外）都生效。命中 `deny` 规则，在询问宿主之前直接拒绝；命中 `ask` 规则，带着策略原因交给宿主的审批回调，由它交给人决定而不按审批模式作答（见[工具与审批](/tools#审批)），审批卡片会写明是哪条规则要求确认。
- **以哪条为准：** 无论两者在列表里的先后，`deny` 命中都优先于 `ask` 命中，所以新增一条 `ask` 规则不会把原本的拒绝变成询问。同一种规则之间，以列表中第一条命中的规则命名这次决定。
- **模型看到什么：** 命中 `deny` 时，是一行固定的 `Tool call denied by policy.`，与人为取消不同，模型会据此改变做法；命中 `ask` 时，是人的决定，与其他审批一样记录。
- **钩子：** 策略的优先级高于 [pre-tool-use 钩子](/agent-loop#pre-tool-use-hook)的 `allow`。无论已安装的钩子给出什么答复，命中 `deny` 规则的调用都保持禁止，命中 `ask` 规则的调用仍交人决定。
- **Subagent：** 子 Session 对继承来的审批回调施加同一套策略，而这个回调就是父 Session 的，所以 Subagent 里的 `ask` 命中会带着原因交给同一个人。
- **无人值守的 Session：** 组织的工位与工单 Session 无人可问，`ask` 命中当场拒绝；`deny-all` 下同样拒绝。
- **存放位置：** 策略存放在 Project 配置里，而不是 Agent State 里，所以 Agent 通过自身设置修改配置时碰不到它。
- **修改何时生效：** 策略属于严格层级的运行时参数，只在模型上下文开启时读取一次。改动要等运行中的 Session 下一次轮换（压缩）才生效，新对话则立即生效。

### 出厂规则

规则就是**普通数据，没有特殊层级**。出厂规则集会像模型预设一样预置到每个新建 Project 里：创建时复制一份，之后绝不重写。此后每条规则都能编辑、停用或删除，你也可以添加自己的规则。在预置机制上线之前创建的 Project（存储中没有 `rules` 列表）会按出厂规则集运作，直到第一次保存编辑、把列表写进去为止。设置页面上的 **恢复默认** 会把出厂规则集重新载入编辑器，保存后写回。

由于预置的规则之后绝不重写，后续版本对出厂规则集的改动不会自动进入已经存储了规则列表的 Project。规则列表来自较早出厂规则集的 Project 会原样保留它，其中的 `deny` 规则也不例外，直到 **恢复默认** 在保存后替换整张列表（包括自定义规则）。从未保存过规则列表的 Project 按当前的出厂规则集运作。

出厂规则集刻意保持精简，而且每条都是 `ask`：命中后无论审批模式都等人同意，而不是直接拒绝。在设置页新增的规则同样缺省为 **需确认**。要直接拒绝某类命令，把对应规则改为 **拒绝**。审批回调不读策略原因的宿主（例如只按审批模式作答的 SDK 回调）会像对待其他调用一样决定这些命中；服务端会把它们交给人决定。最前面几条覆盖那些原样执行就会造成破坏、且无法撤销的命令：

- 同时带递归和强制标志的 `rm`
- `mkfs`
- 直接向块设备写入的 `dd`
- 经典的 fork 炸弹
- 重定向到块设备的 shell 命令（`/dev/null` 这类仍然允许）

另有四条规则用 Windows 写法覆盖同样的场景，因为 `exec_command` 在 Windows 上可能解析为 pwsh 或 cmd：

- 递归强制删除（`Remove-Item -Recurse -Force`、`rd /s /q`）
- 卷格式化（`format C:`、`Format-Volume`）
- 裸盘覆写（`\\.\PhysicalDriveN`、`Clear-Disk`）
- cmd 版的 fork 炸弹

其后还有五条。它们覆盖的命令都会作用到本机之外、难以收回，却也是人很可能确实想做的日常操作：

| 规则 | 匹配 |
| --- | --- |
| `gh-pr-merge-close` | `gh pr merge`、`gh pr close` |
| `gh-release` | `gh release create`、`delete`、`edit` |
| `git-push-force` | 带 `-f`、`--force` 或 `--force-with-lease` 的 `git push` |
| `git-push-default-branch` | 推到 `main` 或 `master` 的 `git push`，作为目标或 refspec 的目的端。不写目标的 `git push` 无从判别，留给 Agent 的提示词 |
| `package-publish` | `npm publish`、`pnpm publish`、`yarn publish` |

与所有规则一样，它们只匹配文本：`gh pr merge --help` 和 `npm publish --dry-run` 也会要求确认（点一下即可），而经别名、脚本或 API 调用做同一件事则会绕过。默认系统提示词的 `# Tool use` 小节要求 Agent 在做这些动作以及同一类动作之前先征得同意。

### 匹配规则

在规则运行之前，匹配逻辑会先归一化几种常见写法，避免直白的输入碰巧漏网。下面这些写法全部都能命中：

- 开头带路径（`/bin/rm`）
- 前面套了一层包装命令（`sudo`、`env`、`command`、`nice`、`xargs`）
- 命令词加了引号或反斜杠转义（`"rm"`、`r''m`、`\rm`）
- 原样传入的 `sh -c 'rm -rf /'`

归一化只删除引号。展开、替换、解码，一律不做。

### 策略不覆盖的范围

命令策略是一道**防误操作的护栏，不是安全边界**。这句话描述的是模式匹配能做到什么，不是对本实现的自谦。Shell 是一门编程语言，规则加得再多，也无法在程序运行前靠阅读它的文本来更准确地判断它会做什么。策略覆盖人和模型实际会敲出来的写法，到此为止：

- **运行时计算出来的命令不在覆盖范围内，以后也不会有。** 例如：用 `$IFS` 代替空格、变量或别名（`X=rm; $X -rf /`）、命令替换、`eval`、通过管道把 base64 送进 shell、`python -c`、经由管道调用的解释器。每一种都得配一条需要永久维护的模式，换来的只是「已覆盖」的假象。真想让命令跑起来的人，总有办法让它跑起来。
- **MCP 工具是另一个层面。** 策略只读 `exec_command` 和 `input_command`。MCP Server 自身的 `permission` 等级才是那个层面上的设置，但它只设定 Server 的工具向审批模式上报的等级，既不给 Server 加沙箱，也不限制工具运行时的行为（见[工具与审批](/tools)）。把 shell 文本匹配器扩展到任意 MCP 参数，只会给一个真正需要硬控制的层面再叠一道更弱的控制。
- **不在清单上的命令不覆盖。** `shred`、`wipefs`、`find -delete`、`git clean -xfd`、`chmod -R 000 /` 都匹配不到任何出厂规则。为你的 Project 在意的命令自行添加规则。
- **它不是文件系统权限。** 能写任意路径的工具仍然可以改写配置文件本身，改动在下一次轮换时生效。

策略打开后，确实换来的是：一条破坏性的单行命令，无论通过哪个触达 shell 的工具、写成 POSIX 还是 Windows 的形式、处于哪种审批模式，都不会未经人同意就执行。这是一道减速带，而在不可逆的命令前面，减速带值得设置。至于真正的边界，也就是让进程无论执行什么都碰不到文件系统的其他部分，靠的是隔离机制（bubblewrap、dsh）。那是独立的另一层，这套策略补充它，而不是取代它。

## Agent 配置

`agent_state/system_config.yaml` 定义一个 Agent 的行为。文件是 YAML 格式，在 Web App 中编辑时，注释会保留。

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `name` | — | Agent 显示名称；未设置时回退到 id |
| `description` | — | Agent 描述 |
| `author` | `user` | Agent 由谁创建：`user`、`agent` 或 `company` |
| `version` | `1` | Agent State 版本（自然数），每次成功优化后递增 |
| `kernel_version` | 当前内核版本 | 配置基于哪一代内置默认值（日期字符串） |
| `system_prompt` | 内置模板 | 必填；唯一支持占位符替换的模板 |
| `max_turns` | `-1` | 每个 Task 的最大 LLM 轮数 |
| `model.max_tokens` | `32000` | 每次 Request 的输出 Token 上限 |
| `model.thinking_level` | Project 的新对话等级 | 新 Session 开始时使用的思考等级，由该 Session 保存 |
| `model.timeoutMs` | `600000` | 每次 Request 的**空闲**时间预算，单位毫秒 |
| `compaction.max_context_length` | `"auto"` | 手动 Token 上限、`"auto"` 自动模型感知推导，或 `-1` 关闭 |
| `compaction.max_session_turns` | `-1` | Session 累计轮数阈值 |
| `compaction.post_turn_ratio` | — | 可选的自然 Task 结束软阈值比例（`[0.5, 1.0)`） |
| `compaction.max_consecutive_failures` | `3` | 自动摘要或致命轮转连续失败的熔断上限 |
| `compaction.prune_tool_outputs` | `{ enabled: true, protect_recent_tokens: 40000, strip_old_images: false }` | 阶段 1 确定性工具输出裁剪与重复 `read_file` 去重 |
| `compaction.retain_tokens` | `0` | 轮转时原样保留的近期工具闭合轮次 Token 预算 |
| `compaction.summarize_model` | — | 可选的 `{ provider, model_id }` 单次摘要辅助模型 |
| `compaction.restore_state` | `{ recent_files: true, scratchpad_plan: true, background_tasks: true }` | 阶段 3 工作状态恢复开关 |
| `compaction.mode` | `summarize` | `summarize` / `discard` |
| `compaction.prompt` | 内置模板 | summarize 模式压缩使用的提示词 |
| `compaction.max_rounds` | `8` | 摘要之前 harness 至多再问几次 |
| `compaction.reminder` | 内置的一行 | 每次再问时追加在工具输出之后 |
| `compaction.handoff_note` | 内置模板 | 取不到摘要时新上下文开头的交接说明 |
| `memory.enabled` | `true` | 记忆是否进入上下文，以及是否准备记忆目录 |
| `memory.prompt` | 内置模板 | `{{MEMORY}}` 块中始终注入的那一半；包含 `{{USER_MEMORY_INDEX}}` |
| `memory.workspace_prompt` | 内置模板 | 仅在持久 Workspace 中追加；包含 `{{WORKSPACE_MEMORY_INDEX}}` 和 `{{WORKSPACE_MEMORY_DIR}}` |
| `vault.enabled` | `true` | 密钥保险柜小节是否进入上下文 |
| `vault.prompt` | 内置模板 | `{{VAULT}}` 块；包含 `{{VAULT_KEYS}}` |
| `skills.enabled` | `true` | 技能小节是否进入上下文 |
| `skills.prompt` | 内置模板 | `{{SKILLS}}` 块；包含 `{{SKILL_METADATA}}` |
| `schedules.enabled` | `true` | 定时任务小节是否进入上下文 |
| `schedules.prompt` | 内置模板 | `{{SCHEDULES}}` 块，讲解基于文件的任务管理；包含 `{{SCHEDULE_LIST}}` |
| `hooks.enabled` | `true` | 是否在循环的钩子点运行已安装的钩子包 |
| `tools.builtin` | 省略时为完整默认工具集 | 工具条目；一旦写入，就整体替换默认列表 |
| `tools.mcpServers` | `[]` | MCP Server 配置（`name` + `config`，插件安装的条目另带 `plugin`） |

### 字段说明

- `author`：用户在 Web App 中创建的 Agent 为 `user`，由 Agent 创建的（**用 AI 创建**，或在对话中运行 `penguin agent create`）为 `agent`，由公司模式创建的为 `company`。值缺失或不认识时视为 `user`。可以在**概览**标签页修改，**智能体**页面可以按它分组。
- `kernel_version`：在创建时、还原为默认配置时以及内核更新时打上标记。它与 `version` 无关，也不会因你的编辑而改变。值缺失说明配置早于这套机制，视为过时。
- `max_turns`：`-1` 表示不限制；正整数则为单个 Task 的轮数上限。
- `model.max_tokens`：`-1` 表示不设上限（使用供应商默认值）。它是上限而非预留，没有生成的 Token 不计费。每次请求都会把实际生效值限制在模型自身的输出上限（`max_output_tokens`）与「模型 `context_window` − 估算输入」以内，因此不会向任何模型要求超出它能返回的输出量；没有 `context_window` 的条目按 128000 窗口处理。升级应用会保留已保存的值。手动执行「更新内核」时，只有仍沿用旧版默认配置的运行参数页才会采用新默认值。
- `model.thinking_level`：可选 `none` / `low` / `medium` / `high` / `xhigh` / `max`。思考等级在一个模型上下文内固定，修改要等下一次压缩才生效。每个 Agent 都写有等级；手工删去此字段时，采用 Project `[default_chat]` 中的 `thinking_level`，若仍未设置，则用模型自身的默认等级。
- `model.timeoutMs`：等待下一个上游事件的最长时长，每收到一个事件就重新计时。它限制的不是请求总时长，而是两段等待：从建立连接到收到第一个事件，以及事件之间的空档。有的模型在思考阶段不向网络输出任何内容，整个思考期都落在第一段空档里；有的中转站会在上游消费掉思考内容，直到开始作答才发出数据，经由它访问的模型也是如此。默认值已为这两种情况留出余量。
- `compaction.max_context_length`：实际阈值取此值与「模型 `context_window` − 预留」中较小的一个。预留为窗口的八分之一，至少 8192、至多 32768 Token，为压缩自己的请求和摘要留出空间。因此窗口小的模型会在自己的窗口内触发压缩（32k 窗口在 24,576 处，200k 窗口在 175,000 处）；窗口不小于 288,768 的模型则按此数值触发。没有 `context_window` 的模型条目按 128000 窗口处理，即 112,000。输入看起来超出窗口剩余空间时，会先压缩上下文。上下文的大小取供应商上次回报的总数，只估算其后新增的内容；无论压缩结果如何，输入都会发出，放不放得下由供应商判断。设为 `0` 或更小会关闭大小限制，`post_turn_ratio` 也随之关闭：上下文不会因为大小自行压缩。`max_session_turns`、钩子与 `/compact` 仍会触发压缩。请求被供应商拒绝时，上下文仍会交接（见[供应商拒绝请求时](#供应商拒绝请求时)）。
- `compaction.max_session_turns`：`-1` 表示不限制。
- `compaction.post_turn_ratio`：`0.50` 到 `1.0` 之间的数字。Task 进行中的检查点仍按完整的 `max_context_length` 判断；Task 边界（刚完成的这一轮没有工具调用、插话队列为空且没有待投递的后台通知）在 `lastRequestTotal >= floor(effective_threshold * post_turn_ratio)` 时提前完成压缩。
- `compaction.max_consecutive_failures`：正整数（默认 `3`）。自动触发的 `summarize` 连续失败达到该次数且中间没有成功产出摘要时，后续自动轮转跳过 `summarize`，直接执行其余无需调用模型的步骤；手动执行 `/compact` 或修改 `compaction` 配置会重置计数。
- `compaction.prune_tool_outputs`、`compaction.retain_tokens`、`compaction.summarize_model` 与 `compaction.restore_state`：见[压缩策略与触发条件](#压缩策略与触发条件)。
- `compaction.max_rounds`：这是上限，不是计划。轮数由 harness 计数，而不是由模型计数；默认 Prompt 要求约三轮内完成，不写上限。设为 `0` 时不再追问，未自定义 `prompt` 时会自动补上一句直接输出摘要的指令，第一个不是摘要的回复即转入交接说明。每轮按缓存读价重读已缓存的上下文，250k 的上下文走三轮，每次压缩约多出 0.75 M 缓存读 Token。
- `compaction.prompt`、`compaction.reminder`、`compaction.handoff_note`：见 [summarize 压缩的流程](#summarize-压缩的流程)。
- `*.prompt`：各小节的提示词都能在对应的设置标签页编辑：两段记忆提示词在 **记忆**，`vault.prompt` 在 **密钥保险柜**，`skills.prompt` 在 **插件** 的 **技能** 子页面，`schedules.prompt` 在 **定时任务**。
- `vault.enabled`：关闭时，值仍会注入子进程环境，只是模型看不到键名列表。
- `skills.enabled`：关闭时，已安装的 Skill 仍可通过 `[use_skills]` 显式调用。
- `schedules.enabled`：关闭时，服务端仍会触发任务，只是模型不再了解任务系统。
- `hooks.enabled`：唯一没有提示词的小节，因为钩子包是脚本，不是上下文文本。关闭时，钩子包仍保持安装，只是不再有任何环节调用它们。
- `tools.builtin`：每个条目包含 `name` / `description` / `parameters` / `permission`（`r` 或 `rw`）/ `forModel` / `timeoutMs` / `maxOutputLength` / `call_description`。`call_description` 是按工具控制调用参数 `description` 的开关；开启时调用必须带上这个参数；字段缺失则视为保留。
- `tools.mcpServers`：传输方式为 `stdio`、`http` 或 `sse`，发现的工具以 `mcp__<server>__<tool>` 的形式加入工具集。`config.permission`（`auto` / `r` / `rw`，默认 `auto`）为对应 Server 的所有工具固定审批等级，不再采信它们的 `readOnlyHint`。`config` 中的字符串值可以写指向 Vault 键的 `${KEY}` 引用，在 Server 连接时填入，见 [Vault 引用](/tools#vault-引用)。`plugin` 是写入该条目的那次安装所属的插件：重新安装或卸载这个插件，只动带它名字的条目；不带这个字段的条目归你自己。删掉这个字段，条目就归你所有，此后该插件读作未安装，而且名称被占用期间无法再安装它。见 [MCP Server](/tools#mcp-server)。

`compaction.*` 字段是本文件中唯一即时生效的部分，运行中的对话无需等待。引擎会在每个压缩检查点重新读取 Project 的 `[compaction]` 表与 Agent 的 `compaction` 一节（每次请求上报 Token 用量之后、自然 Task 结束评估 `post_turn_ratio` 与钩子时，以及手动执行 `/compact` 时），因此保存的修改对已在运行的 Session 同样生效；一次压缩始终使用开始它时读到的策略，压缩进行中保存的修改从下一次压缩起生效。其余内容都在模型上下文开启时读取，修改要到下一次压缩才生效。在 Web App 里，你还可以在上下文面板中拖动条上的虚线切刀来[修改阈值](/chat#修改压缩阈值)。

工具权限与审批语义见[工具与审批](/tools)。

本文件**不与默认值做深度合并**。写出的键整体生效；只有省略的键，才会在用到时回退到上述默认值。`system_prompt` 必填，缺少此字段的文件无法加载，因此编辑其他字段时请保留完整生成的模板。下面是一个部分覆盖的示例，由 init 步骤生成的文件修改而来：

```yaml
name: default_agent
description: General-purpose agent
version: 3

# Required: keep the full generated default template ({{AGENTS_MD}} and friends; elided here).
system_prompt: |
  …

# -1 (the default) = unlimited; set a positive integer to cap the turns of a single Task.
max_turns: -1

model:
  max_tokens: 32000
  thinking_level: medium
  timeoutMs: 600000

compaction:
  max_context_length: 256000
  max_session_turns: -1
  mode: summarize
  max_rounds: 8

# Omitting the whole tools section = the full default toolset. Writing tools.builtin
# REPLACES the default list wholesale: carry the complete definition (including the
# parameters JSON Schema) for every tool you keep — see Tools & Approval.
```

### summarize 压缩的流程

上下文达到 `max_context_length`（或 `max_session_turns`）时，harness 在运行中的上下文末尾追加 `prompt`。每个回复只读一次：含摘要，下一个上下文即以它开头；不含摘要，harness 应答回复中的工具调用——`read_file` 以及本 Session scratchpad 内的 `write_file` / `edit_file` 会执行，其余一律以错误应答——再追加 `reminder`，读取下一个回复，至多 `max_rounds` 次。此后仍不是摘要的回复，或最终失败的请求（被拒、停在输出上限，或照常重试之后仍然失败），以 `handoff_note` 结束这次压缩：下一个上下文以这段依 Trace 文件填好的交接说明开头，不再发模型请求。两种情形下 Task 都照常继续。harness 发出的每一行也按顺序记录在被关闭的 Trace 文件里。见[上下文压缩](/agent-loop#上下文压缩)。

harness 填入以下占位符：

| 占位符 | 所在键 | 填入 |
| --- | --- | --- |
| `{{SCRATCHPAD_DIR}}` | 三者 | 本 Session scratchpad 的绝对路径，在读取这一节时填入 |
| `{{ROUNDS_USED}}` | `reminder` | 已用的轮数，含刚应答的这一轮 |
| `{{ROUNDS_LEFT}}` | `reminder` | `max_rounds` 减去已用的轮数（默认值不用） |
| `{{ERROR}}` | `handoff_note` | 没有摘要的原因：压缩结束时的统一错误对，一行 `[request_error code="…"]…[/request_error]`，报文至多 500 字符 |
| `{{USER_MESSAGES}}` | `handoff_note` | 被压缩上下文的第一条与最后三条用户消息（尚未得到回答的不在其中，它们会按原样重新发送），每条一行 `[user_input]`、至多 1,500 字符，其间一行注明舍去的条数 |
| `{{LAST_TURN}}` | `handoff_note` | 压缩之前最后完成的一次请求：它的文本与最后四个工具调用及其输出，每项至多 500 字符 |
| `{{TRACE_PATH}}` | `handoff_note` | 被关闭的 Trace 文件的绝对路径 |

没有内容可引的占位符读作 `(not recorded)`。空白即 harness 不发这段文字：空白的 `reminder` 只发一轮的工具输出，空响应此时没有可发的内容，即转入交接说明；空白的 `handoff_note` 只留四项引述，各占一行。文件中缺少的键读作默认值：没有 `max_rounds`、`reminder` 与 `handoff_note` 的旧文件按默认值运行，其中编辑过的 `prompt` 照常保留；这几个键要等[内核更新](#内核更新)或还原默认改写这一节，或在 Agent 的**运行参数**标签页保存其中一项之后，才出现在文件里；三项都在该标签页与 `prompt` 一起编辑。

### 压缩策略与触发条件

压缩配置采用扁平的两层结构：`.project_config.toml` 的 `[compaction]` 表保存 Project 默认值，`agent_state/system_config.yaml` 的 `compaction` 一节保存单个 Agent 的覆盖值。每个字段与子字段按 **Agent 覆盖 → Project 默认 → 内置模型感知默认值** 独立解析；新建 Project 与 Agent 默认省略两层配置，仅在改动设置后写入。早于两层结构创建的 Agent 可能仍带着创建时写入的值，修改 Project 策略对它不生效：`penguin config compaction set` 与 HTTP API 会列出每个这样的 Agent，以及让它跟随 Project 的命令。

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `mode` | `"summarize"` \| `"discard"` | `"summarize"` | 压缩触发时关闭旧上下文的方式 |
| `max_context_length` | 整数 \| `"auto"` | `"auto"` | 手动 Token 上限；`"auto"` 按模型上下文窗口自动推导阈值（在 Agent 层写 `"auto"` 可把 Project 层的手动整数覆盖回自动）；`-1` 关闭按 Token 阈值自动触发 |
| `post_turn_ratio` | 小数（`[0.5, 1.0)`） | 未设置 | 可选的软阈值，仅在自然 Task 结束时评估（零工具调用、插话队列为空、无待投递后台通知） |
| `max_session_turns` | 整数 | `-1`（不限） | 正整数限制实时对话轮数上限；`-1` 或省略表示不限轮数 |
| `max_consecutive_failures` | 整数（`>= 1`） | `3` | 连续摘要失败或连续致命轮转失败的熔断上限 |
| `prune_tool_outputs` | 布尔 \| 表 | `{ enabled: true, protect_recent_tokens: 40000, strip_old_images: false }` | 阶段 1 确定性裁剪较早的大体积 `tool_call_output` 与同一只读区段内被后续覆盖的相同 `read_file` 输出；设为 `false` 关闭 |
| `retain_tokens` | 整数（`>= 0`） | `0` | 当目标模型客户端支持 `setHistory` 时，原样带入下一上下文的近期工具闭合轮次 Token 预算；切换模型时不带入 |
| `summarize_model` | `{ provider, model_id }` | 未设置 | 可选的独立摘要模型，以单次调用（`max_rounds: 0`）生成摘要；条目缺失、缺凭证或调用失败时回退到当前活跃模型，聊天里的压缩行与 CLI 会写明是哪个模型失败、原因是什么 |
| `restore_state` | 布尔 \| 表 | `{ recent_files: true, scratchpad_plan: true, background_tasks: true }` | 阶段 3 工作状态恢复；仅在允许无人值守读取时读盘（`deny-all` 与 `always-ask` 下跳过），并排除 `.project_config.toml`、`.vault.toml`、`agent_state`、`.env*` 与当前 `maskPaths` |

Agent 的 `system_config.yaml` 还接受 `summarize` 专用的 `prompt`、`max_rounds`、`reminder` 与 `handoff_note`。经由 `penguin config compaction set` 或 HTTP API 写入时严格校验（未知键、类型错误或越界数值返回 `400`）；运行时读取逐字段宽容解析，对非法或弃用键给出警告并安全回退，且绝不回写磁盘文件。

每次 `summarize` 压缩都按固定的四阶段流程执行：

1. **阶段 1（`retain_tokens` + `prune_tool_outputs`）**：先拟合原样保留的尾部轮次，保护 `max(protect_recent_tokens, tokens(retained_tail))`，裁剪较早的大体积工具输出与重复 `read_file` 视图。在支持 `setHistory` 的客户端上，若因自动上下文压力触发（`reason: "context"`，或无 `focus` 的 `reason: "hook"`）且裁剪后预估上下文降到 `<= floor(0.75 * active_trigger)` 并低于模型窗口上限，则跳过阶段 2 的模型摘要调用。
2. **阶段 2（`summarize`）**：配置了 `summarize_model` 时在辅助模型上单次生成摘要，否则直接在活跃模型的热前缀上原地总结，并在上下文超长被拒时做有界的隔离头部裁剪重试。会话内切换模型时，即使 `mode: "discard"` 也会在原模型的热前缀上总结全部历史，且不使用 `summarize_model`。
3. **阶段 3（`restore_state`）**：在开篇文本中追加有界的近期工作区文件、暂存区计划与运行中后台任务小节。
4. **阶段 4（首轮余量与持久化 Trace）**：将组装好的开篇文本裁剪至首轮余量内，并在写出 `compaction_end(status: "completed")` 之前，把开篇文本与保留轮次持久化写入当前分片的关闭区段。经 Anthropic Messages API 访问的 Claude 模型收到的保留轮次不含思考内容，因为思考之前的内容一旦改变，它就会拒收；其他模型照原样收回自己的思考内容。

已安装的钩子包还可在 `hooks.json` 中声明 `compaction` 命令（在 `turn_end` 与 `task_end` 执行，标准输入传入上下文 Token 指标，标准输出返回 `{ decision: "compact" | "skip", focus?, reason? }`）；`stop` 钩子也可通过 `compact: true` 与 `compact_focus` 在继续之前请求压缩。`hooks.enabled` 为 `false`、`session_turns === 0` 或处于子 Agent 中时会跳过压缩钩子；在 `mode: "discard"` 下，钩子触发会推迟到自然 Task 边界。

`.project_config.toml` 中的 Project 默认配置：

```toml
[compaction]
mode = "summarize"
max_context_length = "auto"
post_turn_ratio = 0.85
retain_tokens = 12000

[compaction.prune_tool_outputs]
enabled = true
protect_recent_tokens = 40000
strip_old_images = false

[compaction.restore_state]
recent_files = true
scratchpad_plan = true
background_tasks = true
```

`agent_state/system_config.yaml` 中的 Agent 覆盖配置：

```yaml
compaction:
  max_context_length: auto
  summarize_model:
    provider: openai
    model_id: gpt-5-mini
  retain_tokens: 16000
```

### 供应商拒绝请求时

供应商拒绝了一个它此前接受过的上下文上的请求（HTTP 400、413、415 或 422），通常说明上下文已经超出模型的真实窗口：模型条目的 `context_window` 大于供应商实际提供的窗口，压缩因此被设在比供应商允许的更晚的位置触发。对话会改由 Trace 交接说明接续（见[请求被拒时的交接](/agent-loop#请求被拒时的交接)），Web App 会标记那一行压缩，并在输入框上方给出提示；CLI 的完成行也会说明同样的情况。请修正下面两个数值之一：

- **更正模型的上下文窗口**，改为供应商实际提供的大小：在模型页面编辑该模型（**详细配置** › **上下文窗口**，见[编辑或删除模型](/models#编辑或删除模型)），或修改[模型条目](#模型条目)的 `context_window`。自建服务器取它配置的上限，例如 vLLM 的 `--max-model-len`。
- **调低 Agent 的压缩阈值** `compaction.max_context_length`：在 Agent 设置中修改，或拖动上下文面板里的虚线（见[修改压缩阈值](/chat#修改压缩阈值)），对正在进行的对话立即生效。

压缩的摘要停在输出上限时，也会给出同样的建议：窗口下方留给压缩本身的空间不够。

### 内核更新

已有 Agent 始终按磁盘上的配置原样运行，新版代码的默认值绝不会自动合并进来。当内置默认值发生实质性变化时，配置的 `kernel_version` 会落后于当前内核，设置页面和智能体列表会显示更新提示。设置总览上有两个操作可以采纳当前默认值。

**更新内核**是一次无损合并，按设置标签页逐一进行（**系统提示词**、**运行参数**、**工具**、**插件**标签页**技能**子页面上的技能设置、**记忆**、**密钥保险柜**、**定时任务**）：

- 配置里完全没有的标签页，或者哈希仍与某一*已记录*代的内置默认值一致的标签页，会按当前默认值重写。之后版本新增的工具，也是通过这条途径进入已有 Agent 的。
- 只要你以任何方式改动过，标签页就会**完整**保持不变，并列入结果。哪怕只改了一个内置工具，整个**工具**标签页也会保留：你新增的工具和删除的工具都原样留存，这个标签页也不再跟随新默认值，直到你执行还原为默认配置。
- `name`、`description`、`author`、`version`、`hooks` 和 `tools.mcpServers` 不属于任何标签页，更新永远不会碰它们。
- 最后，配置会打上当前 `kernel_version` 的标记。
- 匹配是**保守**的：只有哈希与某一已记录代一致的标签页才算旧默认值。代太老、不在记录之内的标签页，会当作自定义内容保留。

**还原为默认配置**的工作方式类似 Skill 更新：用当前默认值覆盖配置，只保留 `name`、`description`、`author` 和 `version`。其余全部替换，包括自定义系统提示词、工具列表、模型与压缩设置，以及 MCP Server，插件安装的也不例外（在**插件市场**页面用**安装到 Agent** 可以把它们装回来）。当内核更新的保守匹配留下旧字段时，用它做一次彻底刷新。

面向开发者的说明：

- `kernel_version` 由人工推进，且只在内置默认值发生实质性变化时更新，取当天日期。同一天的多次改动可能复用同一天的版本。
- CI 中的固定哈希测试（`core/test/kernel-version.test.ts`）会重新计算每个标签页的哈希，并与 `kernel-history.ts` 里的 `KERNEL_DEFAULT_TAB_HASHES` 比对。发现偏差时测试失败，并列出每个变动的标签页及所需的修改：递增 `KERNEL_VERSION`，把这个标签页原先的哈希追加到 `KERNEL_SUPERSEDED_TAB_HASHES`，再写入重新计算出的哈希。
- 已淘汰的哈希永久冻结：判断一个标签页是否仍是旧默认值，靠的就是它们。

### 系统提示词占位符

`system_prompt` 是唯一支持占位符替换的模板。可用占位符如下：

| 占位符 | 注入内容 |
| --- | --- |
| `{{AGENTS_MD}}` | `AGENTS.md` 全文 |
| `{{VAULT}}` | 渲染后的 `vault.prompt` 块（密钥保险柜小节）；`vault.enabled` 关闭时为空 |
| `{{SKILLS}}` | 渲染后的 `skills.prompt` 块（技能小节）；`skills.enabled` 关闭时为空 |
| `{{MEMORY}}` | 渲染后的 `memory.prompt` 块，持久 Workspace 中还会加上 `memory.workspace_prompt`；记忆关闭时为空 |
| `{{SCHEDULES}}` | 渲染后的 `schedules.prompt` 块（定时任务小节）；`schedules.enabled` 关闭时为空 |
| `{{VAULT_KEYS}}` | 在 `vault.prompt` 内：密钥保险柜的密钥名称列表（只有名称，每个密钥一行 `- KEY`） |
| `{{SKILL_METADATA}}` | 在 `skills.prompt` 内：已安装 Skill 的元数据行 |
| `{{SCHEDULE_LIST}}` | 在 `schedules.prompt` 内：当前的任务名称列表（每个任务一行 `- name`；没有任务时显示空列表说明） |
| `{{USER_MEMORY_INDEX}}` | 在记忆提示词内：用户作用域的 `MEMORY.md` 索引（最多 200 行，总计不超过 25,000 字符） |
| `{{WORKSPACE_MEMORY_INDEX}}` | 仅在 `memory.workspace_prompt` 内：Workspace 作用域的 `MEMORY.md` 索引（最多 200 行，总计不超过 25,000 字符） |
| `{{WORKSPACE_MEMORY_DIR}}` | 仅在 `memory.workspace_prompt` 内：当前 Workspace 记忆目录的绝对路径 |
| `{{PLATFORM}}` | 运行平台 |
| `{{OS_VERSION}}` | 操作系统版本 |
| `{{DATE}}` | 当前日期 |
| `{{PROJECT_DIR}}` | App Data Dir：PenguinHarness 的应用数据根目录（即 Project 目录） |
| `{{AGENT_ID}}` | Agent id |
| `{{CWD}}` | Workspace 路径 |
| `{{PROVIDER}}` | 模型供应商分组 |
| `{{MODEL_ID}}` | 上游模型 id |
| `{{SESSION_ID}}` | Session id |

**小节占位符。** 密钥保险柜、技能、记忆、定时任务四个小节共用一套模式：一个占位符、一个开关、一段可编辑的提示词。模板里只保留 `{{VAULT}}` / `{{SKILLS}}` / `{{MEMORY}}` / `{{SCHEDULES}}` 占位符，小节文本放在对应的 `*.prompt` 键里（在设置标签页编辑），关闭 `*.enabled` 则整块为空。模板缺少其中某个占位符时，对应小节不会注入；相应的设置标签页会提供显式插入占位符或迁移旧版模板的操作。四个小节占位符在组装时最后展开，一趟完成。展开后的文本不会再次扫描，因此记忆索引或小节提示词里看起来像占位符的文本会按字面保留。

**App Data Dir。** `{{PROJECT_DIR}}` 会以 **App Data Dir** 的名义展示给模型：这是 PenguinHarness 的应用数据根目录，存放所有 Agent 的数据文件（`agents/<agent_id>/…`）和 Project 级数据。刻意不把它描述成 Project 或 Task 目录，避免模型误以为它是任务的工作目录（`CWD`）。

**Windows 路径。** 在 Windows 上，`{{PROJECT_DIR}}` 和 `{{CWD}}` 一律以正斜杠注入；core 为模型拼出的其他路径也是如此（附件行、目标模式的 goal 文件行、截断输出的恢复路径）。模型会把这种写法照搬进 JSON 工具参数和 shell 命令。Node 的 fs API 和包内工具所用的 Git Bash 都接受正斜杠，还能避开 JSON 反斜杠转义错误。

**AGENTS.md。** `agent_state/AGENTS.md` 是开发者可编辑的指令文件，通过 `{{AGENTS_MD}}` 注入，默认为空。它也是优化器编辑最多的文件；参见[自我进化](/self-improvement)。与 Agent State 的其余内容（包括 `system_config.yaml`）一样，它在每次模型上下文开启时读取：创建 Session 时读一次，压缩开启下一个上下文时再读一次。因此，修改会在运行中 Session 的下一次压缩时生效，而不只对新建 Session 生效，且绝不会影响正在运行的上下文。`compaction` 一节是例外；见[上下文压缩](/agent-loop)。

**旧版模板。** `system_config.yaml` 在创建 Agent 时写入，此后不会自动升级。在小节占位符出现之前创建的 Agent，模板里硬编码了 `# Vault` / `# Skills` 小节文本，并内联了 `{{VAULT_KEYS}}` / `{{SKILL_METADATA}}`。这类模板仍然可用：内联占位符照常替换，并遵守小节开关（开关关闭时替换为空字符串）。对应的设置标签页会提示旧版模板并提供一键迁移：把旧的默认小节文本原封不动地就地替换为新占位符，组装出的提示词保持不变。如果小节文本有过自定义，原样迁移便匹配不上，此时模板按缺少占位符处理，可在 `# Environment` 之前一键插入。

## 记忆

`agent_state/memory/` 保存 Agent 在多次 Session 之间记住的内容：用户反馈、项目决策、工作惯例、外部系统的入口，也就是无法从 Workspace 或它的代码历史中重新推导的内容。记忆不是上下文压缩，压缩保留的是单个 Session 的短期状态。

记忆分两个作用域。两者都只属于一个 Agent，绝不与其他 Agent 共享：

- **用户作用域**（`memory/user/`）：Agent 无论在哪里工作都成立的内容，比如用户是谁、长期偏好，以及不绑定某个代码库的参考资料。每个 Session 都会读取它，包括运行在临时 Workspace 里的 Session，因为这种 Session 没有别的地方可写。
- **Workspace 作用域**（`memory/<workspace_memory_key>/`）：关于某个 Workspace 的事实。同一 Agent 在同一 Workspace 中的 Session 共享这些内容；不同 Workspace 的主题文件彼此独立。

```text
agent_state/memory/
├── user/                         # user scope (no marker: it stands for no path)
│   ├── MEMORY.md                 # this scope's index
│   └── prefers-pnpm.md
└── my-app-a81f32c4/              # one Workspace
    ├── .workspace                # the Workspace path this key stands for
    ├── MEMORY.md
    ├── testing-conventions.md
    ├── csv-tools.md
    └── csv-tools/                # optional: the scripts csv-tools.md keeps
        ├── dedupe.py
        └── lib/io.py
```

每个作用域都有自己的 `MEMORY.md` 索引，而且不同 Agent 绝不共享记忆，即使在同一个 Workspace 里也是如此。记忆存放在 Agent State 中，因此会随导出、导入和快照一起迁移。

> [!WARNING]
> 能访问这个 Agent 的所有 Project 成员都能读到它的记忆，脚本也不例外。不要把凭证和敏感的个人数据存进去。

要读取或删除记忆，或者让 Agent 来修改，使用 [Agent 设置](/agents)的 **记忆** 标签页。

### Workspace 记忆键

Workspace 记忆键的格式是 `<safe-basename>-<8 hex of the real path's sha256>`。

- `user` 是保留的目录名，这样做是安全的：生成的键都形如 `<base>-<8 hex>`，一定包含连字符。
- 标识就是目录本身，与 Git 无关。指向同一目录的两个符号链接解析出同一个键；移动或重命名目录会让它变成一个新 Workspace，旧记忆仍以旧键留在磁盘上。
- 临时 Workspace 由 PenguinHarness 分配在 `agents/<agent_id>/workspaces/` 下，完全没有 Workspace 作用域，子 Agent 继承时也不例外。临时 Workspace 按 Session 分配，之后不会再有 Session 在那里运行并读回内容。这种 Session 仍然会拿到用户作用域，它学到的东西本来也该存在那里。

### 主题文件

每个主题文件保存一个事实或主题，而不是每个 Task、Session 或日期一个文件，并带有 frontmatter：

```markdown
---
name: testing-conventions
description: the project's test environment and verification rules
updated_at: 2026-08-07
---

- Integration tests connect to a real database; no mock repositories.
```

frontmatter 就只有这三个字段。记忆属于哪个作用域由所在目录决定，因此没有 `type` 字段；早期文件里遗留的 `type:` 行会当作未知字段忽略。

默认的记忆提示词告诉模型保存哪些内容：

- 用户是谁、希望 Agent 怎么工作，以及背后的原因
- 从代码推导不出的目标、决策和约束
- 指向外部系统、文档和资源的指引

它还列出了会产生这类事实的时刻：同一个请求第二次出现、一条超出当前任务仍然成立的纠正、不止一次提到的习惯或做法，或者一个不记住就得再问的可复用工作细节。重复只会让事实更明显；长期偏好只要清楚地说过一次就够了。分不清某件事值不值得保存时，Agent 会在对话里直接询问。

提示词明确排除以下内容：

- 代码、配置或 Git 历史里已经写明的事实
- 未经验证的猜测
- 对话记录摘录（即使用户要求保存，Agent 也只保存其中非显然的部分）

用户想保存的其他内容都可以存。对于纠正和决策，模型会加上 **Why:** 和 **How to apply:** 两行。事后证明有误的记忆会连同索引行一起删除。日期一律写绝对日期（`YYYY-MM-DD`），因为相对日期对后续 Session 毫无意义。

### 脚本

一条记忆可以附带脚本：Agent 不保存就得重写一遍的程序，比如解析器、报表生成器或检查器。脚本放在与记忆文件同名（去掉 `.md`）、紧挨着它的文件夹里：`csv-tools.md` 附带 `csv-tools/`。文件夹里的文件数量不限，语言和扩展名也不限，脚本需要的话可以有子文件夹。Agent 写下第一个文件之前，这条记忆没有文件夹。

默认的记忆提示词要求模型：

- 文件只依赖自己的解释器
- 在这条记忆自己的正文里列出各文件，写明用途、运行方式并附相对链接，如 `[dedupe.py](csv-tools/dedupe.py)`；绝不写进 `MEMORY.md`，那里每条记忆只占一行
- 用 `exec_command` 经解释器（`python3`、`node`、`bash` 等）按绝对路径运行脚本，因为文件工具写出的文件没有执行位
- 删除记忆时连同文件夹一起删除
- 运行一个不是本 Session 写的脚本之前先读它的内容；密钥放在 vault 里，绝不写进文件

脚本没有专用工具。运行脚本就是一次普通的 `exec_command`，和其他命令一样显示在对话中，也同样受该 Session 的沙盒、审批模式与命令策略约束。写入脚本与写入记忆的任何内容一样需要完全访问：受限的[沙盒](/settings#沙盒)会让 Agent State 保持只读。

脚本与 Agent 为自己写的 Skill 处于同一信任级别。该 Agent 此后的每个 Session 都可能运行它，能访问该 Agent 的每位 Project 成员都能在 **记忆** 标签页、附带它的那条记忆下读到它。旁边没有同名记忆的文件夹不属于任何记忆，标签页把其中的文件单独列在 **不属于任何记忆的文件** 下。

脚本出现之前创建的 Agent 保留其存储的记忆提示词，其中不提脚本，直到[内核更新](#内核更新)换上当前版本。

### 注入方式

只有索引会进入上下文，通过模板中的 `{{MEMORY}}` 占位符注入。每个 `MEMORY.md` 每行列出本作用域的一条记忆，格式为 `- [Title](file.md) — hook`，链接相对于作用域目录。模型更新文件时同步更新索引，删除也不例外，两者始终保持一致。

`{{MEMORY}}` 展开为：

- `memory.prompt`：记忆的用途和保存方法，然后是一个 `## User memory` 小节，内含索引（`{{USER_MEMORY_INDEX}}`）。
- `memory.workspace_prompt`：仅当 Session 运行在持久 Workspace 中时存在，是一个包含 `{{WORKSPACE_MEMORY_INDEX}}` 的 `## Workspace memory` 小节。

这两段提示词都是 Agent 级配置，可在 **记忆** 标签页编辑，和模板其他小节一样按 Markdown 标题组织。`User Memory Dir` 一行是字面模板 `<app_data_dir>/agents/<agent_id>/agent_state/memory/user`，模型根据 Environment 小节自行解析。`Workspace Memory Dir` 一行则通过 `{{WORKSPACE_MEMORY_DIR}}` 直接渲染为解析后的路径，因为它的最后一段是 Workspace 记忆键，这是模型自己拼不出来的路径哈希。

限制：

- 索引为空时，会注入一条明确的「还没有保存任何内容」提示。
- 每个作用域的注入上限是 200 行（按惯例一条记忆一行），另外还有一个 25,000 字符的总量兜底上限，应对索引里出现几条超长行的情况。超过上限时，会附上一条截断说明，让模型自己去打开完整的 `MEMORY.md`。磁盘上的文件始终原样不动。
- 默认记忆提示词写明了行数上限，并要求索引行控制在约 150 字符以内，让模型在触及上限之前就把索引保持得很短。字符数兜底只存在于代码中。
- 模型按需读取主题正文及其附带的文件。

这两段是各自独立的配置键，因为占位符替换不支持条件判断。临时 Workspace 绝不能收到 Workspace 小节（即它的目录行和选择作用域的规则），所以那一段在那里根本不会追加。Harness 只决定记忆存放在哪里，并把写入限制在这个范围内。判断什么值得保存、拆分主题、维护索引，这些都是模型的工作，用普通文件工具完成。

模板里没有 `{{MEMORY}}` 就不会注入任何记忆；在记忆功能发布之前创建的 Agent 就是例子。**记忆** 标签页会说明这一情况，并提供一个明确的一键操作：把占位符插入到 `# Environment` 之前，也就是默认模板中它所在的位置。任何内容都不会自动拼接进去。组装好的完整提示词记录在 `session_meta` 中。

## Vault

`agent_state/.vault.toml` 是 Agent 级的环境变量密钥保险柜：一个隐藏文件，以 0600 权限写入。

- 键名必须匹配 `^[A-Za-z_][A-Za-z0-9_]*$`（即 shell 环境变量的命名规则）。值的长度上限为 8,192 个字符。
- 值只注入工具子进程的环境，以及 MCP Server 条目中以 `${KEY}` 引用该键的地方（见 [Vault 引用](/tools#vault-引用)）。这些值绝不会进入模型上下文，也不会出现在 Trace 里。
- 系统提示词里只显示键名。模板中的 `{{VAULT}}` 占位符展开为 `vault.prompt`，其中带有 `{{VAULT_KEYS}}` 键名列表，可在 **密钥保险柜** 标签页编辑。`vault.enabled` 关闭时这一块为空：值仍会注入子进程，只是模型看不到键名。旧版模板里内联的 `{{VAULT_KEYS}}` 在同一个开关控制下仍会照常替换，标签页还提供一键迁移（参见[系统提示词占位符](#系统提示词占位符)）。
- 保存后的更改立即对新 Session 生效；正在运行的 Session 则在下一次压缩时生效，与其他 Agent State 的更改一样。无论在 Web App 里保存、通过 API 保存还是用 CLI 保存，行为都相同。
- 用 `penguin config vault set/list/remove` 管理，或在 **密钥保险柜** 标签页操作。

## 定时任务

每个文件 `agent_state/schedule/<name>.toml` 描述一个定时任务，按设定的周期向 Agent 发送预设 Prompt。文件名就是任务的标识。定时任务只在 Web 服务（服务器运行时）运行期间执行。可以在 Agent 设置的 **定时任务** 标签页或对话页面管理，见[定时任务](/schedules)。

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `prompt` | 字符串 | 必填 | 每次触发时发送的 Prompt |
| `enabled` | 布尔 | `false` | 任务是否触发 |
| `start_at` | 日期时间（ISO 8601） | 必填 | 首次触发时间 |
| `period` | 字符串 | 省略表示一次性任务 | 执行周期，如 `30m` / `12h` / `7d`；最小 5 分钟 |
| `end_at` | 日期时间（ISO 8601） | — | 结束时间；必须晚于 `start_at` |
| `session_id` | 字符串 | — | 把任务绑定到一个已有 Session；与下面三个字段互斥 |
| `workspace` | 字符串 | — | 新建 Session 模式使用的 Workspace |
| `provider` / `model_id` | 字符串对 | Project 的默认模型 | 新建 Session 模式的成对模型引用 |

`provider` 和 `model_id` 要么都写，要么都不写。只写 `model_id` 的文件无效；两者都不写时使用 Project 的默认模型。

不会再触发的任务——已触发或已错过的一次性任务，以及已过 `end_at` 的任务——会由调度器原样移进 `agent_state/schedule/expired/`，见[结束的任务会归档](/schedules#结束的任务会归档)。

```toml
prompt = "Check yesterday's builds and summarize the failures"
enabled = true
start_at = 2026-08-01T09:00:00Z
period = "12h"
```

模板中的 `{{SCHEDULES}}` 占位符展开为 `schedules.prompt`。它教模型用自己的文件工具管理这些 TOML 文件：目录位置、字段规则、约 30 秒内自动生效，以及防止重复的规则。末尾通过 `{{SCHEDULE_LIST}}` 附上当前的任务名列表。这段提示词可在 **定时任务** 标签页编辑。`schedules.enabled` 关闭时这一块为空：服务器仍按计划触发任务，只是不再教模型这套任务系统。在这个机制出现之前创建的 Agent，模板里没有这个占位符，标签页提供一键插入。

## 设计原则

Agent 的行为完全由磁盘上可编辑的文件决定：Prompt、Skill 和配置都是数据，而不是代码。正因如此，Agent 才能改进 Agent：优化器编辑的正是你手动编辑的那些文件。参见[自我进化](/self-improvement)和 [CLI 参考](/cli)。
