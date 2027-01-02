import { principles } from "./principles";
import type { CodeRef, FactRef, MapLink, MapNodeInput, Text } from "../src/types";

/** Rules: what holds everywhere — defaults to know, versions, releases, and the kinds of docs. */

const t = (zh: string, en: string): Text => ({ zh, en });

const at = (path: string, zh: string, en: string, symbol?: string): CodeRef => ({
  path,
  role: t(zh, en),
  ...(symbol ? { symbol } : {}),
});

const fact = (from: string, zh: string, en: string, text?: Text): FactRef => ({
  label: t(zh, en),
  from,
  ...(text ? { text } : {}),
});

/** A page of the documentation. */
const doc = (page: string, zh: string, en: string): MapLink => ({
  label: t(zh, en),
  href: `/docs/${page}/`,
});

/** The pull request a default or a decision dates from. */
const since = (number: number, zh: string, en: string): MapLink => ({
  label: t(`#${number} ${zh}`, `#${number} ${en}`),
  href: `https://github.com/Prism-Shadow/penguin-harness/pull/${number}`,
});

type Written = Extract<MapNodeInput, { source?: undefined }>;
type Rest = Pick<Written, "more" | "facts" | "code" | "links">;

const group = (id: string, title: Text, line: Text, stat: FactRef): MapNodeInput => ({
  id: `rules/${id}`,
  parent: "rules",
  kind: "group",
  title,
  line,
  status: "shipped",
  weight: 1,
  stat,
});

/** A member of the group its id starts with. */
const member =
  (parent: string, kind: "default" | "standard" | "stage" | "doc") =>
  (id: string, weight: 1 | 2 | 3, title: Text, line: Text, rest: Rest): MapNodeInput => ({
    id: `rules/${parent}/${id}`,
    parent: `rules/${parent}`,
    kind,
    title,
    line,
    status: "shipped",
    weight,
    ...rest,
  });

const SYSTEM_CONFIG = "packages/core/src/state/default-config.ts#defaultSystemConfig";

const rule = member("defaults", "default");

/** Weight 1 (at most eight): what costs money, opens access or loses data. */
const defaults: MapNodeInput[] = [
  group(
    "defaults",
    t("要留意的默认值", "Defaults to know"),
    t(
      "不改设置时，会花钱、放开权限或丢数据的地方。",
      "What costs money, opens access or loses data.",
    ),
    fact("count:defaults", "项默认值", "defaults"),
  ),

  rule(
    "spending",
    1,
    t("没有花费上限", "No spending cap"),
    t(
      "普通对话不设花费上限，默认轮数也不限。",
      "A chat has no cost limit and, by default, no turn limit.",
    ),
    {
      more: t(
        "对你意味着什么：任务会一直做到完成、出错或你按下停止。无人看管时，花费只受模型供应商那边的额度限制。\n\n在哪里改：Agent 设置 › 运行参数里填轮次上限；真正的花费上限要在模型供应商处设置。公司模式例外：CEO 带有月度预算，用满后它和全体下属的日程暂停，但你仍能直接派活。",
        "What it means: a Task goes on until it finishes, fails or you press Stop. Unattended, only your limit at the model provider bounds the cost.\n\nWhere to change it: set a turn limit in Agent settings › Runtime, and set a real spending cap at your provider. Company mode is the exception: the CEO has a monthly budget, and once it is used up the scheduled work of the CEO and everyone below stops, though you can still ask them directly.",
      ),
      facts: [
        fact(
          `value:${SYSTEM_CONFIG}.max_turns`,
          "轮次上限（-1 为不限）",
          "Turn limit (-1 is none)",
        ),
        fact(
          "value:packages/core/src/interfaces/llm.ts#DEFAULT_MAX_TURN_ATTEMPTS",
          "一轮失败时最多尝试",
          "Attempts at one failing turn",
          t("{} 次", "{}"),
        ),
        fact(
          "value:library/organization/src/files.ts#DEFAULT_CEO_BUDGET",
          "公司模式的月度预算",
          "Monthly budget in company mode",
          t("{} 美元", "${}"),
        ),
      ],
      code: [
        at(
          "packages/core/src/state/default-config.ts",
          "新 Agent 的默认配置",
          "The configuration a new Agent starts with",
          "defaultSystemConfig",
        ),
      ],
      links: [
        since(232, "轮数改为不限", "no turn limit"),
        since(587, "公司模式的预算", "budgets in company mode"),
        doc("usage", "用量与花费", "Usage and cost"),
      ],
    },
  ),
  rule(
    "approvals",
    1,
    t("默认不询问就执行", "Tools run without asking"),
    t(
      "新对话里工具调用一律自动放行，命令也在内。",
      "A new chat lets every tool call run unasked, commands included.",
    ),
    {
      more: t(
        "对你意味着什么：没有沙箱时，Agent 能执行你的系统账户能执行的任何命令，中途不停下来问你。定时任务、Agent API 和公司模式的对话没有人在场，默认同样全部批准。\n\n在哪里改：输入框旁的权限按钮改当前对话；Project 设置里改新对话的默认方式。Project 的命令规则可以让 `rm -rf` 这类命令总是先问你，但要自己打开。",
        "What it means: without a sandbox, an Agent can run any command your system account can, and does not stop to ask. Scheduled Tasks, the Agent API and company mode have nobody present, and approve everything by default too.\n\nWhere to change it: the permission button beside the composer for this chat, the Project's settings for new chats. A Project's command policy can make commands such as `rm -rf` always ask, but you have to switch it on.",
      ),
      facts: [
        fact(
          "value:library/session/src/session.ts#DEFAULT_APPROVAL_MODE",
          "新对话的审批方式",
          "Approval mode of a new chat",
        ),
        fact(
          "value:library/organization/src/files.ts#ORG_CONFIG_DEFAULTS.approvalMode",
          "公司模式的审批方式",
          "Approval mode in company mode",
        ),
      ],
      code: [
        at(
          "library/session/src/session-service.ts",
          "决定新对话从哪种方式开始",
          "Decides which mode a new chat starts in",
          "SessionService.startApproval",
        ),
        at(
          "packages/core/src/state/command-policy-defaults.ts",
          "命令规则的出厂清单",
          "The command policy's factory rules",
          "DEFAULT_COMMAND_POLICY_RULES",
        ),
      ],
      links: [
        since(191, "Project 的新对话默认值", "a Project's defaults for new chats"),
        since(374, "命令规则", "the command policy"),
        doc("tools", "工具与审批", "Tools and approval"),
      ],
    },
  ),
  rule(
    "sandbox",
    1,
    t("沙箱默认关闭", "The sandbox is off"),
    t(
      "打开之前，Agent 能读写你能读写的一切。",
      "Until you turn it on, an Agent can touch every file you can.",
    ),
    {
      more: t(
        "对你意味着什么：文件和网络都不受限制，唯一的关卡是审批方式。\n\n在哪里改：管理员在设置 › 插件打开沙箱。打开之后，新对话从默认预设开始；已有的对话保持原样。Linux、macOS、Windows 各由一个沙箱插件来执行限制。",
        "What it means: files and network are open, and the approval mode is the only gate.\n\nWhere to change it: an administrator turns the sandbox on in Settings › Plugins. New chats then start from the default preset; existing chats keep what they had. A sandbox plugin enforces the limits on each of Linux, macOS and Windows.",
      ),
      facts: [
        fact(
          "value:library/sandbox/src/policy.ts#DEFAULT_PRESET",
          "打开后的默认预设",
          "Default preset once on",
        ),
      ],
      code: [
        at(
          "library/sandbox/src/policy.ts",
          "判断沙箱是否打开，没设置过就是关",
          "Whether it is on; never set means off",
          "sandboxEnabledOf",
        ),
      ],
      links: [
        since(975, "开关与命名预设", "the switch and named presets"),
        doc("settings", "设置沙箱", "Sandbox settings"),
      ],
    },
  ),
  rule(
    "network",
    1,
    t("只有本机能访问", "Only this computer can reach it"),
    t(
      "服务只监听本机地址，对外开放要你自己决定。",
      "The server listens on this machine alone; opening it is up to you.",
    ),
    {
      more: t(
        "对你意味着什么：同一局域网的其他设备打不开它。设成 `HOST=0.0.0.0` 就把一个能执行命令的服务放上了网络，登录密码是唯一的门。\n\n在哪里改：用 `HOST` 和 `PORT` 启动。对外开放时，前面必须有 HTTPS 反向代理，并设 `PENGUIN_TRUST_PROXY=1`，否则浏览器连登录都会被拒绝。",
        "What it means: no other device on your network can open it. `HOST=0.0.0.0` puts a server that can run commands on the network, with the sign-in as its only door.\n\nWhere to change it: start it with `HOST` and `PORT`. Once it is open it needs an HTTPS reverse proxy in front and `PENGUIN_TRUST_PROXY=1`; without them the browser cannot even sign in.",
      ),
      facts: [
        fact("value:packages/cli/src/commands/serve.ts#DEFAULT_HOST", "监听地址", "Listens on"),
        fact("value:packages/core/src/internal/ports.ts#DEFAULT_SERVER_PORT", "端口", "Port"),
        fact("env:PENGUIN_TRUST_PROXY", "信任反向代理", "Trust the reverse proxy"),
      ],
      code: [
        at(
          "library/http/src/public-origin.ts",
          "判断一次写入是否来自本站",
          "Decides whether a write comes from this site",
        ),
      ],
      links: [doc("security", "安全模型", "Security model")],
    },
  ),
  rule(
    "keys",
    1,
    t("能读数据目录，就等于管理员", "Who reads the data folder owns it"),
    t(
      "API Key 明文存在本机文件里，只靠文件权限保护。",
      "API keys sit in a local file, guarded by file permissions only.",
    ),
    {
      more: t(
        "对你意味着什么：模型的 API Key 必须原样发给供应商，所以无法加密成读不出来的样子。谁能读 `~/.penguin/data`，谁就能拿到全部 Key 和对话，也能以管理员身份调用本机服务。同步盘和整机备份会把它们一起带走。\n\n在哪里改：不要把数据目录放进共享或同步的文件夹。设置 › 备份与迁移做出的备份会去掉 Key。",
        "What it means: a model's API key has to reach the provider as it is, so it cannot be hashed. Whoever can read `~/.penguin/data` has every key and conversation, and can call the local server as an administrator. A synced folder or a full-disk backup carries them along.\n\nWhere to change it: keep the data folder out of shared and synced places. A backup made in Settings › Backup & move leaves the keys out.",
      ),
      facts: [fact("env:PENGUIN_HOME", "换一个数据目录", "Use another data folder")],
      code: [
        at(
          "packages/core/src/state/paths.ts",
          "数据目录里每样东西的位置",
          "Where everything in the data folder is",
        ),
      ],
      links: [doc("security", "磁盘上存了什么", "What is on disk")],
    },
  ),
  rule(
    "traces",
    1,
    t("对话一直保留，删除不可恢复", "Chats are kept until you delete them"),
    t(
      "记录没有自动过期；删掉对话，记录也一起消失。",
      "Records never expire; deleting a chat deletes its record for good.",
    ),
    {
      more: t(
        "对你意味着什么：每个对话的全部内容，包括工具输出，都记在本机的 Trace 文件里，会越积越多。删除对话会连同它的 Trace、附件和子 Agent 的对话一起删掉，没有回收站。\n\n清理闲置对话的临时文件时要小心：图片和附件就在其中，删掉后对话里就看不到了，所以这一项默认不勾选。\n\n在哪里改：设置 › 存储空间查看占用并清理。",
        "What it means: everything in a chat, tool output included, is recorded in Trace files on this machine, and they add up. Deleting a chat deletes its Trace, its attachments and its subagents' chats. There is no recycle bin.\n\nTake care when cleaning up the temporary files of idle chats: pictures and attachments live there and disappear from the chat, so that choice starts unticked.\n\nWhere to change it: Settings › Storage shows what takes space and cleans it up.",
      ),
      facts: [
        fact(
          "value:plugins/storage/src/server/cleanup.ts#IDLE_DAYS_DEFAULT",
          "多久没用才算闲置",
          "Idle means unused for",
          t("{} 天", "{} days"),
        ),
        fact(
          "value:library/machine/src/trace-cache.ts#TRACE_CACHE_RETAIN_MS",
          "远程机器对话的本地副本保留",
          "Local copy of a remote chat is kept",
          t("{days} 天", "{days} days"),
        ),
      ],
      code: [
        at("library/trace/src", "读写 Trace", "Reads and writes Traces"),
        at(
          "plugins/storage/src/server/cleanup.ts",
          "决定什么可以清理",
          "Decides what may be cleaned up",
        ),
      ],
      links: [
        since(1641, "存储空间页", "the Storage page"),
        doc("sessions-and-traces", "对话与 Trace", "Sessions and Traces"),
      ],
    },
  ),
  rule(
    "context",
    1,
    t("上下文多大才压缩", "When a long chat is compacted"),
    t(
      "每轮都会重发整段上下文，越长越贵。",
      "Every turn resends the whole context, so length costs money.",
    ),
    {
      more: t(
        "对你意味着什么：上下文到达阈值，或接近模型窗口的极限时，旧内容会被总结成一段交接说明，细节只留在 Trace 里。阈值调低更省钱，但更早丢掉细节。没有填写上下文长度的模型，按假定的窗口计算。\n\n在哪里改：Agent 设置 › 运行参数，或拖动输入框上下文圆环里的刻度。",
        "What it means: at the threshold, or near the end of the model's window, older content is summarized into a hand-off and the detail stays only in the Trace. A lower threshold costs less and loses detail sooner. A model whose window nobody entered is assumed to have the one below.\n\nWhere to change it: Agent settings › Runtime, or drag the mark in the composer's context ring.",
      ),
      facts: [
        fact(
          "value:packages/core/src/llm/context-limits.ts#DEFAULT_MAX_CONTEXT_LENGTH",
          "压缩阈值",
          "Compacts at",
          t("{} 个 Token", "{} tokens"),
        ),
        fact(
          "value:packages/core/src/llm/context-limits.ts#DEFAULT_CONTEXT_WINDOW",
          "模型没填窗口时假定",
          "Window assumed when none is set",
          t("{} 个 Token", "{} tokens"),
        ),
        fact(`value:${SYSTEM_CONFIG}.compaction.mode`, "压缩方式", "How"),
      ],
      code: [
        at(
          "packages/core/src/llm/context-limits.ts",
          "算出实际生效的阈值",
          "Works out the threshold that applies",
          "effectiveMaxContextLength",
        ),
      ],
      links: [
        since(366, "提高阈值", "raises the threshold"),
        doc("agent-loop", "Agent 循环与压缩", "The agent loop and compaction"),
      ],
    },
  ),
  rule(
    "output",
    1,
    t("一次回答有长度上限", "One answer has a length limit"),
    t(
      "单次请求的输出超过上限，会从中间断开。",
      "An answer longer than the limit is cut off in the middle.",
    ),
    {
      more: t(
        "对你意味着什么：这是上限而不是预留，没有生成的部分不收费。实际发送的值取三者中最小的：这个上限、模型自己的输出上限、上下文剩余的空间。\n\n在哪里改：Agent 设置 › 运行参数改整个 Agent；模型页改单个模型。升级不会改动已有 Agent 存下的值。",
        "What it means: it is a ceiling, not a reservation, and nothing you do not generate is billed. What is sent is the smallest of three: this limit, the model's own output limit, and the room left in the context.\n\nWhere to change it: Agent settings › Runtime for the Agent, the Models page for one model. An update leaves the value an existing Agent stored.",
      ),
      facts: [
        fact(
          `value:${SYSTEM_CONFIG}.model.max_tokens`,
          "新 Agent 的上限",
          "Limit of a new Agent",
          t("{} 个 Token", "{} tokens"),
        ),
      ],
      code: [
        at(
          "packages/core/src/llm/context-limits.ts",
          "取三者中最小的一个",
          "Takes the smallest of the three",
          "effectiveMaxOutputTokens",
        ),
      ],
      links: [
        since(2132, "按模型自己的上限收紧", "clamps to the model's own limit"),
        since(2169, "当前的默认值", "today's default"),
        doc("configuration", "配置参考", "Configuration reference"),
      ],
    },
  ),

  rule(
    "remote-control",
    2,
    t("远程控制不核对发送者", "Remote control trusts every sender"),
    t(
      "能给机器人发消息的人，都能指挥这个对话。",
      "Anyone who can message the bot can direct the chat.",
    ),
    {
      more: t(
        "对你意味着什么：机器人没有白名单。拉进群之后，群里每个人都能发起任务，并按这个对话的审批方式在你的机器上运行工具。\n\n在哪里改：不要公开机器人；把这个对话的审批方式改成先询问。",
        "What it means: the bot has no list of allowed senders. In a group, everyone can start Tasks and run tools on your machine under that chat's approval mode.\n\nWhere to change it: keep the bot private, and set that chat to ask first.",
      ),
      code: [at("library/messaging/src", "连接聊天软件", "Connects the chat apps")],
      links: [doc("remote-control", "远程控制的安全", "Remote control and safety")],
    },
  ),
  rule(
    "agent-api",
    2,
    t("Agent API 逐个打开", "The Agent API is per Agent"),
    t(
      "默认谁也调不了；打开后凭密钥调用。",
      "Nobody can call an Agent until you enable it and hand out a key.",
    ),
    {
      more: t(
        "对你意味着什么：打开之后，拿到密钥的程序就能让这个 Agent 工作，默认不经询问就批准工具调用，花的是你的模型额度。\n\n在哪里改：Agent 设置 › API。管理员可以在设置 › Agent API 一次关掉全部。",
        "What it means: once enabled, a program with a key can put the Agent to work, tools are approved without asking by default, and your model account pays.\n\nWhere to change it: Agent settings › API. An administrator can switch all of them off in Settings › Agent API.",
      ),
      facts: [
        fact(
          "value:library/agent-api/src/agent-api.ts#DEFAULT_API_CONCURRENT_RUNS",
          "同时运行",
          "Runs at the same time",
          t("{} 个", "{}"),
        ),
      ],
      code: [
        at(
          "library/agent-api/src/types.ts",
          "设置的内容",
          "What its settings are",
          "AgentApiSettings",
        ),
      ],
      links: [
        since(1000, "Agent API", "the Agent API"),
        doc("agent-api", "Agent API", "Agent API"),
      ],
    },
  ),
  rule(
    "first-sign-in",
    2,
    t("第一次登录靠一个链接", "A link claims a new server"),
    t(
      "谁先打开启动时打印的链接，谁就是管理员。",
      "Whoever opens the printed link first becomes the administrator.",
    ),
    {
      more: t(
        "对你意味着什么：新服务没有默认密码。启动时打印一个登录链接，设好密码后失效，重启会换新的。桌面应用自己登录，链接写在它的日志里。\n\n在哪里改：第一次启动前设 `PENGUIN_SEED_ADMIN_PASSWORD` 可以指定初始密码。",
        "What it means: a new server has no default password. It prints a sign-in link that stops working once a password is set, and a restart prints a new one. The desktop app signs itself in and writes the link to its log.\n\nWhere to change it: set `PENGUIN_SEED_ADMIN_PASSWORD` before the first start to choose the password.",
      ),
      facts: [fact("env:PENGUIN_SEED_ADMIN_PASSWORD", "指定初始密码", "Choose the first password")],
      code: [at("library/auth/src/initial-password.ts", "打印登录链接", "Prints the sign-in link")],
      links: [doc("security", "认领新服务器", "Claim a fresh server")],
    },
  ),
  rule(
    "desktop",
    2,
    t("更新会停掉它的全部进程", "An update stops all its processes"),
    t(
      "桌面应用更新前，会结束本次安装的每个进程。",
      "Before updating, the app ends every process of this installation.",
    ),
    {
      more: t(
        "对你意味着什么：正在运行的任务会中断；有未保存的修改会先问你。从别处安装的 `penguin` 和源码运行的服务不受影响。\n\n桌面应用只是一个普通客户端：数据目录已有服务在运行就直接连上，没有才自己启动一个。用户和成员管理在桌面上同样可用。",
        "What it means: running Tasks are interrupted, and unsaved edits are asked about first. A `penguin` installed elsewhere and a server run from source are left alone.\n\nThe desktop app is an ordinary client: it connects to the server already running on its data folder and starts one only when there is none. Users and members are managed there too.",
      ),
      code: [
        at(
          "packages/desktop/src/update-drain.ts",
          "更新前结束进程",
          "Ends the processes before an update",
        ),
        at(
          "packages/desktop/src/server-choice.ts",
          "连接已有服务或启动新的",
          "Connects to a server or starts one",
        ),
      ],
      links: [
        since(2137, "桌面应用成为普通客户端", "the desktop app becomes a plain client"),
        doc("updates", "更新", "Updates"),
      ],
    },
  ),
  rule(
    "updates",
    2,
    t("只提醒更新，不自动下载", "Updates are announced, not installed"),
    t(
      "应用会联网查新版本，下载和安装由你点。",
      "It looks for new versions; you decide to download and install.",
    ),
    {
      more: t(
        "对你意味着什么：你可能一直停在有缺陷的旧版本上，记得看应用信息上的圆点。查询只访问发布页。\n\n在哪里改：桌面应用在「设置 → 通用」里有「自动检查更新」开关；设 `PENGUIN_UPDATE_CHECK=off` 后，网页版和桌面应用都不再自动查询新版本。",
        "What it means: you can stay on an old version with known bugs, so mind the dot on the app information. The check contacts the release page only.\n\nWhere to change it: the desktop app has a switch, Check for updates automatically, in Settings, General. `PENGUIN_UPDATE_CHECK=off` stops the automatic check of the Web App and of the desktop app.",
      ),
      facts: [
        fact(
          "value:packages/desktop/src/updater.ts#CHECK_INTERVAL_MS",
          "桌面应用每隔",
          "The desktop app checks every",
          t("{hours} 小时查一次", "{hours} hours"),
        ),
        fact("env:PENGUIN_UPDATE_CHECK", "关闭查询", "Turn the check off"),
      ],
      code: [
        at(
          "packages/server/src/services/update-check-service.ts",
          "网页版查询新版本",
          "The Web App's check",
        ),
      ],
      links: [since(74, "更新提醒", "update check"), doc("updates", "更新", "Updates")],
    },
  ),
  rule(
    "existing-agents",
    2,
    t("新默认值不会进入旧 Agent", "Old Agents keep old defaults"),
    t(
      "已有 Agent 仍用创建时的配置，直到你更新它。",
      "An Agent keeps the settings it was created with until you update it.",
    ),
    {
      more: t(
        "对你意味着什么：新版本改了提示词、工具或上限，只影响新建的 Agent。\n\n在哪里改：Agent 设置 › 概览 › 更新内核。你没改过的标签页换成新默认值，改过的整页保留。",
        "What it means: when a release changes the prompt, the tools or a limit, only new Agents get it.\n\nWhere to change it: Agent settings › Overview › Update kernel. Tabs you never edited take the new defaults; a tab you edited is kept whole.",
      ),
      facts: [
        fact(
          "value:packages/core/src/state/kernel-history.ts#KERNEL_VERSION",
          "当前默认配置的版本",
          "Version of today's defaults",
        ),
      ],
      code: [
        at(
          "packages/core/src/state/kernel-history.ts",
          "分辨没改过的旧默认值",
          "Tells an untouched old default from an edit",
          "KERNEL_SUPERSEDED_TAB_HASHES",
        ),
      ],
      links: [doc("agents", "更新内核", "Update the kernel")],
    },
  ),
  rule(
    "collection",
    2,
    t("不主动要权限，也不采集", "Asks for nothing, samples nothing"),
    t(
      "首次启动不要权限；CPU 与内存默认不采集。",
      "First start asks no permission; CPU and memory are not sampled.",
    ),
    {
      more: t(
        "对你意味着什么：任务管理器默认只列进程，不显示数字，从旧版本升级来的也一样。命令行工具需要管理员权限时，页面只给一个按钮，由你来点。\n\n在哪里改：设置 › 插件 › 任务管理器打开采集。",
        "What it means: the Task Manager lists processes without figures, also on an install that was updated. When the command line tool needs administrator rights, the page offers a button and waits for you.\n\nWhere to change it: Settings › Plugins › Task Manager turns sampling on.",
      ),
      code: [at("plugins/task-manager/src/index.ts", "采集开关", "The sampling switch")],
      links: [since(2133, "权限与采集都改为自愿", "permissions and sampling become opt-in")],
    },
  ),
  rule(
    "prices",
    2,
    t("花费按本机存的价格算", "Cost uses the prices you stored"),
    t(
      "页面上的花费是估算，账单以供应商为准。",
      "The cost shown is an estimate; your provider's bill decides.",
    ),
    {
      more: t(
        "对你意味着什么：图片、音频、视频和按次计费的工具各有单价。供应商调价后，已有 Project 里的价格不会自己变；你改过的价格，迁移也不会覆盖。\n\n在哪里改：模型页里每个模型的价格。",
        "What it means: images, audio, video and per-call tools have prices of their own. When a provider changes a price, an existing Project's copy does not follow, and a migration never overwrites a price you edited.\n\nWhere to change it: each model's prices on the Models page.",
      ),
      code: [
        at(
          "library/model/src/model-catalog/catalog.ts",
          "内置模型的价格",
          "Prices of the built-in models",
        ),
      ],
      links: [
        since(2105, "按模态计价", "prices by modality"),
        doc("usage", "用量与花费", "Usage and cost"),
      ],
    },
  ),
  rule(
    "images",
    2,
    t("图片存成文件，记录里只留名字", "Pictures are files, not records"),
    t(
      "只拷走 Trace，不会带上你发过的图片。",
      "A copied Trace does not bring the pictures you sent.",
    ),
    {
      more: t(
        "对你意味着什么：发送的图片存在对话的临时目录，Trace 里只记文件名，所以记录小得多。单独导出 Trace 时不含图片。更早的 Trace 不迁移，照常显示。",
        "What it means: a picture you send is stored in the chat's scratch folder and the Trace names it, which keeps records small. An exported Trace comes without the pictures. Older Traces are not migrated and still show theirs.",
      ),
      facts: [
        fact(
          "value:packages/amsp/src/records/image-reference.ts#IMAGE_FILE_REFERENCE_SCHEME",
          "记录里的写法",
          "How a record names one",
        ),
      ],
      code: [
        at(
          "packages/amsp/src/records/image-reference.ts",
          "图片的引用格式",
          "The reference to a picture",
        ),
      ],
      links: [since(2134, "图片改存文件", "pictures become files")],
    },
  ),
  rule(
    "subagents",
    2,
    t("子 Agent 只能有一层", "Subagents go one level deep"),
    t(
      "子 Agent 沿用上级的审批，不能再派下级。",
      "A subagent uses its parent's approvals and cannot start its own.",
    ),
    {
      more: t(
        "对你意味着什么：上级全部批准时，子 Agent 也会不经询问地执行，花费另计。等待时间过后，它转到后台继续，做完再回来报告。",
        "What it means: when the parent approves everything, its subagents run without asking too, and their cost comes on top. After the wait below a subagent goes on in the background and reports when it is done.",
      ),
      facts: [
        fact("value:packages/core/src/agent.ts#MAX_SUBAGENT_DEPTH", "最多层数", "Levels"),
        fact(
          "value:packages/core/src/environment/tools/subagent/limits.ts#DEFAULT_SUBAGENT_YIELD_MS",
          "多久后转到后台",
          "Goes to the background after",
          t("{seconds} 秒", "{seconds} seconds"),
        ),
      ],
      code: [
        at(
          "packages/core/src/agent.ts",
          "拒绝更深一层",
          "Refuses one more level",
          "MAX_SUBAGENT_DEPTH",
        ),
      ],
      links: [doc("tools", "子 Agent", "Subagents")],
    },
  ),
  rule(
    "compatibility",
    2,
    t("旧数据兼容到 1.0", "Old data works until 1.0"),
    t(
      "数据迁移保留到下一个大版本 1.0 才清理。",
      "Data migrations stay until 1.0, the next major version.",
    ),
    {
      more: t(
        "对你意味着什么：1.0 之前，隔多少个版本升级都行，数据会在启动时自动搬到新格式。少数过渡代码标明在 0.3.0 移除。数据库只往前改，回到旧版本前先备份。\n\n每次改动的影响都写在更新日志里，标题是「向后兼容」。",
        "What it means: before 1.0 you may skip any number of versions, and your data moves to the new format at the next start. A few transition paths are marked for removal in 0.3.0. The database only moves forward, so back up before you go back to an older version.\n\nEach change's effect is in the changelog, in the entries named backward compatibility.",
      ),
      facts: [
        fact("count:files:library/*/src/schema.ts", "自带数据表的库", "Libraries that own tables"),
        fact(
          "count:files:library/project/src/*-migration.ts",
          "Project 配置的一次性迁移",
          "One-time migrations of a Project's settings",
        ),
      ],
      code: [
        at("library/db/src/migrations.ts", "数据库迁移", "Database migrations"),
        at(
          "packages/core/src/state/layout-migration",
          "数据目录布局的迁移",
          "Migration of the data folder's layout",
        ),
        at("changelog/README.md", "更新日志的规则", "The rules of the changelog"),
      ],
      links: [doc("updates", "更新", "Updates")],
    },
  ),
  rule(
    "waiting",
    3,
    t("供应商多久没动静算超时", "How long it waits for a model"),
    t(
      "两次事件之间的等待上限，不限制总时长。",
      "The wait between two events, not the length of an answer.",
    ),
    {
      facts: [
        fact(
          `value:${SYSTEM_CONFIG}.model.timeoutMs`,
          "等待上限",
          "Longest wait",
          t("{minutes} 分钟", "{minutes} minutes"),
        ),
      ],
      links: [doc("agents", "运行参数", "Runtime settings")],
    },
  ),
  rule(
    "uploads",
    3,
    t("附件大小有上限", "Attachments have a size limit"),
    t("单个文件和一条消息的总量各有上限。", "One file and one message each have a limit."),
    {
      facts: [
        fact(
          "value:library/setting/src/attachment-limits.ts#DEFAULT_ATTACHMENT_MAX_MB",
          "单个文件",
          "One file",
          t("{} MB", "{} MB"),
        ),
        fact(
          "value:library/setting/src/attachment-limits.ts#DEFAULT_ATTACHMENT_TOTAL_MB",
          "一条消息合计",
          "One message in total",
          t("{} MB", "{} MB"),
        ),
      ],
      links: [doc("settings", "上传限制", "Upload limits")],
    },
  ),
];

const standard = member("versions", "standard");

const versions: MapNodeInput[] = [
  group(
    "versions",
    t("版本号", "Version numbers"),
    t("看写法就知道谁在用这个版本号。", "The form of a version says who it is for."),
    fact("count:standards", "条约定", "conventions"),
  ),
  standard(
    "one-rule",
    1,
    t("先问：谁会拿它来比较？", "First ask: who compares it?"),
    t("三种写法够用，新东西从中选一种。", "Three forms are enough; anything new picks one."),
    {
      more: t(
        "1. **会被安装或依赖的东西**用 `主.次.修订`：发行版、npm 包、插件。别人要靠它判断能不能一起用。\n2. **复制进 Agent、你还能改的内容**用日期 `年.月.日.序号`：Skill、钩子包、工作台。只需要知道哪份更新。\n3. **只和自己比较的东西**用整数 1、2、3：Agent State、文件格式、通信协议。\n\n内容变了，版本号必须变；已经发布的版本号不再指向别的内容。\n\n这条规则只约束新东西，现有的写法都不改。唯一不合的是默认配置：它是复制进 Agent 的内容，日期却没有序号，作为例外保留。",
        "1. **What is installed or depended on** uses `major.minor.patch`: releases, npm packages, plugins. Others rely on it to know what works together.\n2. **What is copied into an Agent and may be edited there** uses a date, `YYYY.MM.DD.N`: Skills, hook packages, workbenches. All that matters is which copy is newer.\n3. **What is only compared with itself** uses whole numbers, 1, 2, 3: an Agent State, a file format, a wire protocol.\n\nChanged content always takes a new version, and a published version never comes to mean something else.\n\nThe rule binds new things only; no existing version changes its form. One does not fit: the default configuration is copied into an Agent, yet its date has no number. It stays as an exception.",
      ),
      code: [
        at(
          "scripts/check-plugin-versions.mjs",
          "CI 拦下改了内容却没改版本的提交",
          "CI refuses changed content under an old version",
        ),
      ],
    },
  ),
  standard(
    "release",
    1,
    t("发行版", "The release"),
    t("所有包共用一个版本号，一起发布。", "Every package shares one number and ships together."),
    {
      facts: [fact("version:release", "当前", "Now")],
      code: [
        at("package.json", "版本号的出处", "Where the number is written", "version"),
        at(
          "packages/core/src/internal/version.ts",
          "程序里报告的版本",
          "The version the program reports",
          "VERSION",
        ),
        at("scripts/release-npm.sh", "发布时统一盖上版本号", "Stamps the number on every package"),
      ],
    },
  ),
  standard(
    "plugins",
    1,
    t("插件", "Plugins"),
    t(
      "内置插件跟随发行版，例外自带版本号。",
      "Built-in plugins follow the release; exceptions carry their own.",
    ),
    {
      more: t(
        "自带版本号的插件，在改动它的那次提交里就要升版本。其他仓库的插件按自己的节奏发布，这里只固定用哪个版本。",
        "A plugin with its own number raises it in the change itself. Plugins from other repositories release at their own pace; this one only pins which version it ships.",
      ),
      facts: [
        fact(
          "value:plugins/goal/package.json#version",
          "跟随发行版的例子：goal",
          "Follows the release: goal",
        ),
        fact(
          "value:plugins/computer-use/package.json#version",
          "自带版本号：computer-use",
          "Has its own: computer-use",
        ),
      ],
      code: [
        at(
          "scripts/lib/own-version-plugins.mjs",
          "自带版本号的名单",
          "The plugins with their own number",
          "OWN_VERSION",
        ),
        at(
          "rfcs/PRFC-0005-plugin-versioning.md",
          "插件版本的设计",
          "The design of plugin versions",
        ),
      ],
    },
  ),
  standard(
    "content",
    1,
    t("Skill、钩子包、工作台", "Skills, hooks, workbenches"),
    t(
      "装进 Agent 的每份内容各带一个日期版本。",
      "Each part copied into an Agent has a dated version.",
    ),
    {
      more: t(
        "Agent 里的副本就靠它发现插件库有了更新。只改内容不改版本，用户永远收不到，所以 CI 会拒绝。",
        "It tells the copy in an Agent that the library has a newer one. A change under an old version would never reach anyone, so CI refuses it.",
      ),
      facts: [
        fact(
          "count:files:plugins/*/skills/*/SKILL.md",
          "本仓库插件自带的 Skill",
          "Skills in this repository's plugins",
        ),
      ],
      code: [
        at(
          "scripts/check-plugin-versions.mjs",
          "检查内容与版本一起变",
          "Checks that content and version move together",
          "DATED",
        ),
      ],
    },
  ),
  standard(
    "kernel",
    2,
    t("默认配置", "The default configuration"),
    t("Agent 记着自己基于哪天的默认值。", "An Agent records the day its defaults date from."),
    {
      more: t(
        "这是版本标准的例外，保持原样：只写日期，没有序号，同一天的几次改动共用一个版本。默认值变了而版本没变，测试会失败。",
        "This is the exception to the version rule, and it stays: a plain date without a number, shared by several changes on one day. A test fails when the defaults change and the version does not.",
      ),
      facts: [
        fact("value:packages/core/src/state/kernel-history.ts#KERNEL_VERSION", "当前", "Now"),
      ],
      code: [
        at(
          "packages/core/src/state/kernel-history.ts",
          "版本与每次改动的记录",
          "The version and the record of each change",
          "KERNEL_VERSION",
        ),
      ],
    },
  ),
  standard(
    "agent-state",
    2,
    t("Agent State", "Agent State"),
    t(
      "从 1 开始，每接受一次优化加 1。",
      "Starts at 1 and gains 1 with each accepted optimization.",
    ),
    {
      more: t(
        "它数的是 Agent 进化了几次，和发行版无关。两次之间的每个改动另有 git 历史可查。",
        "It counts how often the Agent evolved and has nothing to do with the release. The changes in between are in its git history.",
      ),
      facts: [fact(`value:${SYSTEM_CONFIG}.version`, "新 Agent", "A new Agent")],
      code: [
        at(
          "library/agent/src/snapshot-service.ts",
          "保存和恢复版本",
          "Saves and restores versions",
        ),
      ],
    },
  ),
  standard(
    "formats",
    2,
    t("文件格式与协议", "File formats and protocols"),
    t("读的一方只认自己支持的整数。", "A reader accepts only the whole number it knows."),
    {
      facts: [
        fact(
          "value:packages/browser-extension/src/wire.ts#PROTOCOL_VERSION",
          "浏览器扩展的通信协议",
          "The browser extension's protocol",
        ),
        fact(
          "value:library/trace/src/message-window.ts#CACHE_VERSION",
          "Trace 缓存的格式",
          "The Trace cache's format",
        ),
        fact(
          "value:library/agent/src/memory-transfer-document.ts#SCOPE_FORMAT_VERSION",
          "记忆导出文件",
          "An exported memory file",
        ),
      ],
      code: [
        at(
          "library/db/src/migrations.ts",
          "数据库按名字登记每次改动，只往前走",
          "The database records each change by name and only moves forward",
        ),
      ],
    },
  ),
];

const stage = member("release", "stage");

const release: MapNodeInput[] = [
  group(
    "release",
    t("打包与发布", "Packaging and release"),
    t("人做三件事，其余由流水线完成。", "A person does three things; the pipeline does the rest."),
    fact("count:stages", "个环节", "stages"),
  ),
  stage(
    "prepare",
    1,
    t("1. 准备分支", "1. Prepare the branch"),
    t("人：升版本号，合并更新日志，写发布公告。", "A person: version, changelog, release notes."),
    {
      more: t(
        "从 main 拉出 `release/<版本号>`。公告 `RELEASE.md` 会原样成为发布页，必须在打标签之前提交。npm 上从未出现过的包名要先由人手工发布一次，否则流水线会停在那里。",
        "Branch `release/<version>` from main. `RELEASE.md` becomes the release page word for word, so it must be committed before the tag. A package name npm has never seen must be published once by hand first, or the pipeline stops there.",
      ),
      code: [
        at(
          ".agents/skills/penguin-harness-dev/reference/release.md",
          "完整的发布手册",
          "The full release guide",
        ),
        at(
          "scripts/check-publishable.mjs",
          "找出还没在 npm 出现过的包",
          "Finds names npm has never seen",
        ),
        at("changelog/unreleased", "等待发布的更新日志", "Entries waiting for a release"),
      ],
    },
  ),
  stage(
    "rehearse",
    1,
    t("2. 预演", "2. Rehearse"),
    t(
      "推送分支就构建全部签名安装包，但不发布。",
      "Pushing the branch builds every signed installer, unpublished.",
    ),
    {
      more: t(
        "产物能下载来试装。还要手动运行一次三个系统的完整测试，因为平时的提交只测 Linux。在这里发现问题只需再推送一次；打标签之后才发现，这个版本号就作废。",
        "The results can be downloaded and tried. Also run the full test suite on all three systems by hand, since everyday changes are tested on Linux alone. A problem found here costs a push; found after the tag, it costs the version number.",
      ),
      code: [
        at(
          ".github/workflows/desktop-build.yml",
          "三个系统的桌面安装包",
          "Desktop installers on three systems",
        ),
        at(
          ".github/workflows/ci.yml",
          "完整测试，手动选择所有系统",
          "The full tests; choose all platforms",
          "platforms",
        ),
      ],
    },
  ),
  stage(
    "tag",
    1,
    t("3. 打标签", "3. Tag"),
    t(
      "人：推送标签。之后全自动，且不能撤回。",
      "A person pushes the tag. From here it is automatic and final.",
    ),
    {
      more: t(
        "已推送的标签从不移动。流水线中途失败时，只重跑失败的任务；内容有错就换下一个版本号。标签和仓库里的版本号不一致，流水线会拒绝。",
        "A pushed tag never moves. When a job fails, only that job is run again; when the content is wrong, the next version number is used. A tag that differs from the version in the repository is refused.",
      ),
      code: [at(".github/workflows/release.yml", "标签触发的流水线", "The pipeline a tag starts")],
    },
  ),
  stage(
    "validate",
    2,
    t("完整测试", "Full tests"),
    t(
      "自动：三个系统都通过，才开始发布。",
      "Automatic: nothing ships until all three systems pass.",
    ),
    {
      code: [
        at(
          ".github/workflows/release.yml",
          "发布前的关卡",
          "The gate before publishing",
          "validate:",
        ),
      ],
    },
  ),
  stage(
    "desktop",
    2,
    t("桌面安装包", "Desktop installers"),
    t(
      "给普通用户：macOS、Windows、Linux 安装包。",
      "For most people: installers for macOS, Windows and Linux.",
    ),
    {
      more: t(
        "macOS 版经过签名和公证，Windows 版经过签名，这是整个流程里最慢的一步。签名失败，发布就停下。",
        "The macOS build is signed and notarized, the Windows build is signed, and this is the slowest step. If signing fails, the release stops.",
      ),
      code: [
        at(".github/workflows/desktop-build.yml", "构建与签名", "Builds and signs"),
        at("packages/desktop", "桌面应用", "The desktop app"),
      ],
    },
  ),
  stage(
    "page",
    2,
    t("发布页", "The release page"),
    t(
      "安装包、一行安装脚本和公告，一次发出。",
      "Installers, one-line install scripts and the notes, all at once.",
    ),
    {
      more: t(
        "发出之后，任何文件都不能替换。桌面应用和网页版从这里得知有新版本。",
        "Once it is out, no file can be replaced. The desktop app and the Web App learn about the new version here.",
      ),
      code: [
        at(
          "scripts/package-release-bundles.sh",
          "打包命令行安装包",
          "Packs the command line bundles",
        ),
        at("install.sh", "Linux 与 macOS 的安装脚本", "Install script for Linux and macOS"),
        at("install.ps1", "Windows 的安装脚本", "Install script for Windows"),
      ],
      links: [
        {
          label: t("发布页", "Releases"),
          href: "https://github.com/Prism-Shadow/penguin-harness/releases",
        },
      ],
    },
  ),
  stage(
    "npm",
    2,
    t("npm 包", "npm packages"),
    t(
      "给开发者：CLI、SDK 和每个内置插件。",
      "For developers: the CLI, the SDK and every built-in plugin.",
    ),
    {
      more: t(
        "用平台签发的临时身份发布，仓库里不存 npm 密钥。中断后可以重跑，已发布的版本自动跳过。",
        "Published with a short-lived identity, so no npm key is stored. An interrupted run can be repeated; versions already out are skipped.",
      ),
      code: [
        at("scripts/release-npm.sh", "盖版本号并测试", "Stamps the version and tests"),
        at(
          "scripts/pack-own-plugins.mjs",
          "自带版本号的插件单独打包",
          "Packs the plugins with their own number",
        ),
      ],
    },
  ),
  stage(
    "mirror",
    2,
    t("下载镜像", "Download mirror"),
    t(
      "把发布页的文件原样复制一份，方便国内下载。",
      "Copies the same files to a mirror that is faster in China.",
    ),
    {
      more: t(
        "先核对校验和再上传，最后才更新「最新版」的指针，所以镜像不会指向一份不完整的版本。",
        "Checksums are verified first and the pointer to the latest version moves last, so the mirror never points at half a release.",
      ),
      code: [at("scripts/publish-release-to-oss.sh", "核对并上传", "Verifies and uploads")],
    },
  ),
  stage(
    "docker",
    2,
    t("Docker 镜像", "Docker image"),
    t(
      "给服务器：每版一个标签，latest 随 main 更新。",
      "For servers: a tag per version; latest follows main.",
    ),
    {
      more: t(
        "`latest` 不等于最新的发行版：改动到镜像内容的提交合入 main 就会更新它。要稳定，请写明版本号。",
        "`latest` is not the latest release: it moves whenever a change to the image lands on main. For stability, name a version.",
      ),
      code: [
        at(".github/workflows/docker.yml", "构建并发布镜像", "Builds and publishes the image"),
        at("Dockerfile", "镜像的内容", "What is in the image"),
      ],
      links: [doc("quickstart-docker", "用 Docker 运行", "Run it with Docker")],
    },
  ),
  stage(
    "nightly",
    2,
    t("每晚检查", "Every night"),
    t(
      "自动在三个系统上测试 main，失败就开 issue。",
      "Tests main on three systems and files an issue on failure.",
    ),
    {
      more: t(
        "它只测试，不产出可以安装的每晚版。发布之前先看最近一次结果。",
        "It only tests; there is no nightly build to install. Look at the last result before a release.",
      ),
      code: [
        at(".github/workflows/nightly.yml", "每晚的流水线", "The nightly pipeline"),
        at("scripts/nightly-report.mjs", "把失败写成 issue", "Turns a failure into an issue"),
      ],
    },
  ),
  stage(
    "site",
    3,
    t("网站", "The website"),
    t("合入 main 就部署，不等发行版。", "Deployed from main, without waiting for a release."),
    { code: [at(".github/workflows/pages.yml", "构建并部署网站", "Builds and deploys the site")] },
  ),
];

const kind = member("docs", "doc");

const docs: MapNodeInput[] = [
  group(
    "docs",
    t("三种文档", "Three kinds of docs"),
    t("按读者分开写，同一件事只写一处。", "Split by reader; each fact is written once."),
    fact("count:docs", "种", "kinds"),
  ),
  kind(
    "people",
    1,
    t("给使用者和开发者", "For users and developers"),
    t(
      "怎么安装、使用和接入，中英文各一份。",
      "How to install, use and build on it, in two languages.",
    ),
    {
      facts: [fact("count:files:packages/docs/content/*.en.md", "页数", "Pages")],
      code: [at("packages/docs/content", "每页一个文件", "One file per page")],
      links: [doc("introduction", "从这里读起", "Start here")],
    },
  ),
  kind(
    "contributors",
    1,
    t("给改代码的编码 Agent", "For agents that change the code"),
    t("在仓库里工作的规则和操作手册。", "The rules and how-tos for working in this repository."),
    {
      more: t(
        "人和编码 Agent 读同一份。只在需要时才加载对应的 Skill，所以每份都写明什么时候用它。",
        "People and coding agents read the same text. A Skill is loaded only when it is needed, so each one says when that is.",
      ),
      facts: [fact("count:files:.agents/skills/*/SKILL.md", "Skill", "Skills")],
      code: [
        at(".agents/skills", "开发用的 Skill", "The contributor Skills"),
        at(".github/CONTRIBUTING.md", "贡献指南", "The contributing guide"),
        at("rfcs/README.md", "设计决定怎样记录", "How design decisions are recorded"),
      ],
    },
  ),
  kind(
    "runtime",
    1,
    t("给运行中的 Penguin Agent", "For the running Penguin Agent"),
    t(
      "Agent 用它了解自己的能力和怎样写插件。",
      "How an Agent learns its own abilities and how to write plugins.",
    ),
    {
      more: t(
        "服务启动后把文档写进数据目录的 `docs/`，并随装上的插件更新。每个插件的操作方法在它自己的 Skill 里。",
        "The server writes the docs into `docs/` in the data folder and keeps them in step with the installed plugins. How to operate a plugin is in its own Skills.",
      ),
      facts: [
        fact(
          "count:files:plugins/*/skills/*/SKILL.md",
          "插件自带的 Skill",
          "Skills that come with plugins",
        ),
      ],
      code: [
        at("library/docs/src", "把文档写进数据目录", "Writes the docs into the data folder"),
        at(
          "library/toolchain/src/gen-docs",
          "为每个插件生成参考页",
          "Generates each plugin's reference pages",
        ),
        at("plugins", "插件和它们的 Skill", "The plugins and their Skills"),
      ],
    },
  ),
];

export const nodes: MapNodeInput[] = [
  {
    id: "rules",
    parent: null,
    kind: "region",
    title: t("规则", "Rules"),
    line: t(
      "默认值、版本、发布和文档，处处都一样。",
      "Defaults, versions, releases and docs: what holds everywhere.",
    ),
    status: "shipped",
    weight: 1,
    stat: fact("count:defaults", "项要留意的默认值", "defaults to know"),
  },
  ...defaults,
  ...versions,
  ...release,
  ...docs,
  ...principles,
];
