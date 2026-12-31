/**
 * The words in the hero's window, in both languages. The job is the page's one job, the refund
 * support bot; the loop is told in three lines, as the RSI Loop section goes through it.
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";

const zh = {
  /** The picture in words, for a screen reader. */
  picture:
    "PenguinHarness 窗口：用户输入“写一个退票客服机器人”，Agent 生成应用并在对话旁打开。初版的退票手续费回答错误，Agent 评分、改进并复测，成绩提升后升级到 v2，顾客按新规则提交退票。",
  demo: "演示",
  replay: "重播",
  live: "打开可交互的应用",
  project: "我的项目",
  nav: { chat: "新建对话", agents: "智能体", apps: "应用中心" },
  workspaces: "工作区",
  folder: "客服",
  chats: ["退票客服机器人", "整理常见问题", "每周客诉小结"],
  user: "我",
  running: "运行中",
  done: "已完成",
  say: "写一个退票客服机器人，按最新的退票规则回答",
  work: { tool: "写代码", did: "退票客服机器人" },
  built: "应用已生成，可直接使用。正在测试并改进。",
  loop: {
    name: "RSI Loop",
    steps: [
      ["评分", "手续费回答错误"],
      ["改进", "开场前一天内退票，收取手续费"],
      ["复测", "成绩提升，升级到 v2"],
    ],
  },
  placeholder: "输入消息",
  model: "默认模型",
  app: "退票客服",
  shortcuts: ["明天的演出能退吗？", "怎么改期？"],
  ask: "明天的演出能退吗？",
  first: "可以，全额退款。",
  second: "可以，开场前一天内退票需收取手续费。",
  slip: {
    title: "退票单",
    show: ["场次", "明天的演出"],
    fee: "手续费",
    without: "不收",
    withFee: "按规则收取",
    submit: "提交退票",
    submitted: "已提交",
  },
  field: "输入你的问题",
};

export type HeroStageCopy = typeof zh;

const en: HeroStageCopy = {
  picture:
    "The PenguinHarness window. The prompt reads “Write a refund support bot”; the agent builds the app and opens it beside the chat. The first version gets the refund fee wrong. The agent scores, improves and retests it, and upgrades it to v2 on a better score. The customer submits the refund with the correct fee.",
  demo: "Demo",
  replay: "Replay",
  live: "Open the interactive app",
  project: "My project",
  nav: { chat: "New chat", agents: "Agents", apps: "App Center" },
  workspaces: "Workspaces",
  folder: "support",
  chats: ["Refund support bot", "Common questions", "Weekly complaints"],
  user: "Me",
  running: "Running",
  done: "Done",
  say: "Write a refund support bot that follows the latest refund rules",
  work: { tool: "write", did: "Refund support bot" },
  built: "The app is ready to use. Testing and improving it now.",
  loop: {
    name: "RSI Loop",
    steps: [
      ["Score", "Refund fee is incorrect"],
      ["Improve", "Refunds within a day of the show carry a fee"],
      ["Retest", "Better score, upgraded to v2"],
    ],
  },
  placeholder: "Type a message",
  model: "Default model",
  app: "Refund support",
  shortcuts: ["Can I return tomorrow's ticket?", "Change dates"],
  ask: "Can I return tomorrow's ticket?",
  first: "Yes, for a full refund.",
  second: "Yes, for a fee: it's within a day of the show.",
  slip: {
    title: "Refund request",
    show: ["Show", "Tomorrow"],
    fee: "Fee",
    without: "None",
    withFee: "Applies",
    submit: "Submit",
    submitted: "Submitted",
  },
  field: "Ask a question",
};

export function useHeroStageCopy(): HeroStageCopy {
  return useSiteLocale().locale === "zh" ? zh : en;
}
