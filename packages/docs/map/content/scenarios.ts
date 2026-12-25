import type { MapEdge, MapNodeInput, Text } from "../src/types";

/** Scenarios: what people need, which abilities carry it, and what is still missing. */

const t = (zh: string, en: string): Text => ({ zh, en });

const doc = (page: string, zh: string, en: string) => ({
  label: t(zh, en),
  href: `/docs/${page}/`,
});

const scenario = (
  id: string,
  title: Text,
  line: Text,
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
    "robots",
    t("多模态机器人", "Multimodal robots"),
    t(
      "在聊天软件里看图、做事、回传文件的助手。",
      "An assistant in your chat app that takes a picture and sends work back.",
    ),
    t(
      "**谁需要**：不想打开新软件的团队，和手边只有手机的人。\n\n**怎么做到**：消息渠道把机器人接到一段对话；模型看图，多模态工具负责画图和配音；定时任务让它主动发消息。\n\n**现在还做不到**：飞书和 Telegram 的语音、所有渠道的视频，以及实时通话。需要审批的操作也不能在聊天软件里点同意。",
      "**Who needs it**: a team that will not open one more app, and anyone with only a phone at hand.\n\n**What carries it**: World connects a bot to a conversation. The model reads the picture, the multimodal tools make images and speech, and a schedule lets it write first.\n\n**Not possible yet**: voice messages in Feishu and Telegram, watching a video, and live calls. A call that needs approval cannot be approved from the chat app either.",
    ),
    [doc("remote-control", "远程控制", "Remote control")],
  ),
  scenario(
    "self-improving-agent",
    t("会自我改进的 Agent", "An Agent that improves itself"),
    t(
      "用领域任务打分，只留下得分更高的改动。",
      "Scored on your own tasks; only changes that raise the score stay.",
    ),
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
    t(
      "**谁需要**：想要一个小工具，但不想等排期、也不会写代码的人。\n\n**怎么做到**：Agent 把应用写成工作台，在对话旁直接打开。提一个修改意见，页面当场换新，数据不丢，不满意就退回上一版。\n\n**现在还做不到**：发布到公开市场要向索引仓库提交，由人审核，不是一键完成。",
      "**Who needs it**: someone who wants a small tool without waiting for a developer or writing code.\n\n**What carries it**: the Agent writes the app as a workbench and it opens beside the chat. Ask for a change and the page is replaced on the spot with your data kept, or go back a version.\n\n**Not possible yet**: publishing in one click. The public market takes a submission to the index repository, and a person reviews it.",
    ),
    [doc("skills", "工作台插件", "Workbench plugins"), doc("web-app", "应用中心", "App Center")],
  ),
  scenario(
    "browser-operations",
    t("无人值守的网页操作", "Hands-off web operations"),
    t(
      "用你登录好的账号，到点完成重复的网页工作。",
      "Repeated web chores, done on time in the accounts you signed in to.",
    ),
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
  ...uses("robots", "world", "chat", "model", "trigger"),
  ...uses("self-improving-agent", "agent", "session", "plugins", "cost"),
  ...uses("plugin-app", "chat", "plugins", "agent"),
  ...uses("browser-operations", "browser", "trigger", "world"),
];
