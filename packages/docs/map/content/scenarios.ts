import type { MapEdge, MapNodeInput, Text, Walk } from "../src/types";

/**
 * Scenarios: the product's long-term goals. Each says what it is like when it fully works, and the
 * way a user takes through the components. A step that does not work yet says what is missing; the
 * spec walks the steps marked `tested`, the others that work were judged from the code. The titles are those of the Skill `project-goals`.
 */

const t = (zh: string, en: string): Text => ({ zh, en });

const doc = (page: string, zh: string, en: string) => ({
  label: t(zh, en),
  href: `/docs/${page}/`,
});

/** A step the scenario's spec walks. */
const tested = (component: string, does: Text): Walk["steps"][number] => ({
  node: `capabilities/${component}`,
  do: does,
  tested: true,
});

/** A step no spec walks: what the user does there, and what does not work yet. */
const step = (component: string, does: Text, missing?: Text): Walk["steps"][number] => ({
  node: `capabilities/${component}`,
  do: does,
  ...(missing && { missing }),
});

const scenario = (
  id: string,
  title: Text,
  line: Text,
  walk: Walk,
  more: Text,
  links: { label: Text; href: string }[],
): MapNodeInput => ({
  id: `scenarios/${id}`,
  parent: "scenarios",
  kind: "scenario",
  title,
  line,
  status: "shipped",
  weight: 1,
  walk,
  more,
  links,
});

export const nodes: MapNodeInput[] = [
  {
    id: "scenarios",
    parent: null,
    kind: "region",
    title: t("场景", "Scenarios"),
    line: t("先看需求：谁要用它，要解决什么。", "Start from the need: who wants it, and for what."),
    status: "shipped",
    weight: 1,
    stat: { label: t("个需求", "needs"), from: "count:scenarios" },
  },
  scenario(
    "many-apps",
    t("多个 Agent 应用，一处管理", "Many Agent apps, one place"),
    t("几个应用同时干活，一个窗口看全。", "Several apps at work, seen from one window."),
    {
      goal: t(
        "几个应用同时干活，进度和花费在一个窗口里看全。",
        "Several apps work at once. One window shows how far each is and what it costs.",
      ),
      steps: [
        step("model", t("填一次模型密钥", "Add a model key once")),
        tested("app-center", t("开一个应用提问", "Open an app and ask")),
        tested("app-center", t("再开一个应用", "Open another meanwhile")),
        tested("resources", t("看谁在运行", "See what is running")),
        step("cost", t("看各花了多少钱", "See what each cost")),
        step(
          "cost",
          t("给花费设上限", "Set a spending limit"),
          t("对话没有上限", "chats have no limit yet"),
        ),
      ],
      test: "packages/web/e2e/journey-many-apps.spec.mjs",
    },
    t(
      "**谁需要**：客服、写作、数据各用一个 Agent 应用，不想来回切换的人。\n\n**怎么做到**：应用都在应用中心里打开，共用模型库里的密钥；任务管理器列出正在运行的对话，成本中心按 Agent 和模型算账。",
      "**Who needs it**: anyone with one Agent app for support, one for writing and one for data, who does not want to jump between them.\n\n**What carries it**: every app opens in the App Center and uses the keys in Models. The Task Manager lists what is running, and the Cost Center adds it up by Agent and by model.",
    ),
    [doc("web-app", "应用中心", "App Center")],
  ),
  scenario(
    "self-improving-agent",
    t("会自我改进的 Agent", "An Agent that improves itself"),
    t(
      "用领域任务打分，只留下得分更高的改动。",
      "Scored on your own tasks; only changes that raise the score stay.",
    ),
    {
      goal: t(
        "说出它该做好什么，它自己出题、改进，分数越来越高。",
        "Say what it should do well. It writes the test, improves, and scores higher.",
      ),
      steps: [
        tested("app-center", t("打开自进化", "Open Self-Evolution")),
        step("agent", t("选一个 Agent", "Choose an Agent")),
        step("session", t("它出题、打分", "It writes and scores")),
        tested("agent", t("改进，再考一遍", "Improve and test again")),
        step("cost", t("看花了多少钱", "See what it cost")),
        step(
          "session",
          t("判断题目好不好", "Judge the test itself"),
          t("要懂行的人来看", "a person who knows the work"),
        ),
      ],
      test: "packages/web/e2e/journey-rsi.spec.mjs",
    },
    t(
      "**谁需要**：Agent 能用但不够好，又说不清该改哪里的人。\n\n**怎么做到**：自进化工作台把你的任务写成考题，另一个 Agent 负责打分，再由优化方法修改 Agent State。每个版本都有快照，每个分数都能查到对应的 Trace。\n\n**现在还做不到**：题目出得好不好，仍然要懂业务的人来判断。",
      "**Who needs it**: anyone whose Agent works but not well enough, and who cannot say what to change.\n\n**What carries it**: the Self-Evolution Workbench turns your tasks into a test. A separate Agent does the scoring and a method edits the Agent State. Each version has a snapshot, and each score leads to its Trace.\n\n**Not possible yet**: judging whether the test itself is a good one. That still takes a person who knows the work.",
    ),
    [
      doc("self-improvement", "自我改进", "Self-improvement"),
      doc("self-evolution-workbench", "自进化工作台", "Self-Evolution Workbench"),
    ],
  ),
  scenario(
    "plugin-app",
    t("一句话做出应用", "An app from one sentence"),
    t(
      "说出需求，边用边改，满意后发布成插件。",
      "Describe it, change it while you use it, then publish it as a plugin.",
    ),
    {
      goal: t(
        "一句话做出能用的应用，边用边改，一键分享给别人。",
        "One sentence makes a working app. Change it in use and share it in one click.",
      ),
      steps: [
        tested("chat", t("写一句需求", "Write one sentence")),
        tested("app-center", t("打开做好的应用", "Open the new app")),
        tested("chat", t("说哪里要改", "Say what to change")),
        tested("app-center", t("页面当场换新", "It updates in place")),
        step("app-center", t("退回上一版", "Or go back a version")),
        step(
          "plugins",
          t("发布给别人用", "Publish it"),
          t("要发 PR 等审核", "one click; today two pull requests"),
        ),
      ],
      test: "packages/web/e2e/journey-one-sentence-app.spec.mjs",
    },
    t(
      "**谁需要**：想要一个小工具，但不想等排期、也不会写代码的人。\n\n**怎么做到**：Agent 把应用写成工作台，在对话旁直接打开。提一个修改意见，页面当场换新，数据不丢，不满意就退回上一版。\n\n**现在还做不到**：发布到公开市场要向索引仓库提交，由人审核，不是一键完成。",
      "**Who needs it**: someone who wants a small tool without waiting for a developer or writing code.\n\n**What carries it**: the Agent writes the app as a workbench and it opens beside the chat. Ask for a change and the page is replaced on the spot with your data kept, or go back a version.\n\n**Not possible yet**: publishing in one click. The public market takes a submission to the index repository, and a person reviews it.",
    ),
    [doc("skills", "工作台插件", "Workbench plugins"), doc("web-app", "应用中心", "App Center")],
  ),
  scenario(
    "robots",
    t("多模态机器人", "Multimodal robots"),
    t(
      "在聊天软件里看图、做事、回传文件的助手。",
      "An assistant in your chat app that takes a picture and sends work back.",
    ),
    {
      goal: t(
        "手机上发一张图，做好的图、文件和语音发回来。",
        "Send a picture from your phone; images, files and speech come back.",
      ),
      steps: [
        tested("world", t("接入聊天软件", "Connect a chat app")),
        tested("chat", t("发图并说要求", "Send a picture and ask")),
        tested("multimodal", t("收到做好的图", "Get an image back")),
        tested("world", t("收到做好的文件", "Get the finished file")),
        tested("trigger", t("到点它先开口", "It writes first, on time")),
        step(
          "world",
          t("用语音和它说话", "Speak to it"),
          t("飞书等收不了语音", "voice in Feishu and Telegram"),
        ),
      ],
      test: "packages/web/e2e/journey-chat-robot.spec.mjs",
    },
    t(
      "**谁需要**：不想打开新软件的团队，和手边只有手机的人。\n\n**怎么做到**：消息渠道把机器人接到一段对话；模型看图，多模态工具负责画图和配音；定时任务让它主动发消息。\n\n**现在还做不到**：飞书和 Telegram 的语音、所有渠道的视频，以及实时通话。需要审批的操作也不能在聊天软件里点同意。管理员不在其中的 Project 里，Agent 还不能画图。",
      "**Who needs it**: a team that will not open one more app, and anyone with only a phone at hand.\n\n**What carries it**: World connects a bot to a conversation. The model reads the picture, the multimodal tools make images and speech, and a schedule lets it write first.\n\n**Not possible yet**: voice messages in Feishu and Telegram, watching a video, and live calls. A call that needs approval cannot be approved from the chat app either. In a Project the administrator is not in, the Agent cannot draw yet.",
    ),
    [doc("remote-control", "远程控制", "Remote control")],
  ),
  scenario(
    "browser-operations",
    t("无人值守的网页操作", "Hands-off web operations"),
    t(
      "用你登录好的账号，到点完成重复的网页工作。",
      "Repeated web chores, done on time in the accounts you signed in to.",
    ),
    {
      goal: t(
        "登录一次，重复的网页工作每天按时做完，结果发给你。",
        "Sign in once. The web chores are done every day and the result is sent to you.",
      ),
      steps: [
        tested("browser", t("登录一次网站", "Sign in to a site once")),
        tested("chat", t("交代要做的事", "Say what to do there")),
        step("browser", t("随时接管", "Watch, or take over")),
        tested("trigger", t("设成每天自动做", "Repeat it every day")),
        step("world", t("在手机上收结果", "Get the result in chat")),
        step(
          "browser",
          t("登录过期能续上", "Renew an old sign-in"),
          t("要你重新登录", "you sign in again yourself"),
        ),
      ],
      test: "packages/web/e2e/journey-web-operations.spec.mjs",
    },
    t(
      "**谁需要**：每天在几个后台之间抄数据、发内容、查状态的人。\n\n**怎么做到**：浏览器里你先登录一次，Agent 用同一个账号操作；定时任务每天启动它；结果发回聊天软件。\n\n**现在还做不到**：登录过期或遇到验证码时，Agent 会停下来等你。电脑和服务都要保持运行，错过的时间不会补跑。",
      "**Who needs it**: anyone who copies numbers, posts updates or checks a status in several back offices every day.\n\n**What carries it**: you sign in once in the browser and the Agent works in that account. A schedule starts it each day and the result goes to your chat app.\n\n**Not possible yet**: getting past an expired sign-in or a captcha; the Agent stops and waits for you. The computer and the server have to be on, and a missed time is not made up.",
    ),
    [
      doc("builtin-browser", "内置浏览器", "Built-in browser"),
      doc("schedules", "定时任务", "Scheduled tasks"),
    ],
  ),
];

const uses = (scene: string, ...capabilities: string[]): MapEdge[] =>
  capabilities.map((to) => ({
    from: `scenarios/${scene}`,
    to: `capabilities/${to}`,
    kind: "uses" as const,
  }));

export const edges: MapEdge[] = [
  ...uses("many-apps", "app-center", "model", "resources", "cost"),
  ...uses("robots", "world", "chat", "model", "multimodal", "trigger"),
  ...uses("self-improving-agent", "agent", "session", "plugins", "cost"),
  ...uses("plugin-app", "chat", "plugins", "agent"),
  ...uses("browser-operations", "browser", "chat", "trigger", "world"),
];
