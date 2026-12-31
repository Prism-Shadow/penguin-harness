/**
 * The words in the hero's window, in both languages. The job is the page's one job, the refund
 * support bot; the loop is told in three lines, as the RSI Loop section goes through it.
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";

const zh = {
  /** The picture in words, for a screen reader. */
  picture:
    "PenguinHarness 的窗口：你说“写一个退票客服机器人”，Agent 做好应用，在对话旁边打开。机器人第一版答错了退票费，Agent 打分、改进、重考，考得更好之后升级到 v2，顾客按新规则提交了退票。",
  demo: "演示",
  replay: "重播",
  live: "打开可操作的应用",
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
  built: "做好了，在右边，你可以直接用。我接着考它、改进它。",
  loop: {
    name: "RSI Loop",
    steps: [
      ["打分", "退票费答错了"],
      ["改进", "开场前一天内退票，要收手续费"],
      ["重考", "考得更好，升级到 v2"],
    ],
  },
  placeholder: "输入消息",
  model: "默认模型",
  app: "退票客服",
  shortcuts: ["明天的演出能退吗？", "怎么改期？"],
  ask: "明天的演出能退吗？",
  first: "可以，全额退款。",
  second: "可以，开场前一天内退票要收手续费。",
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
    "The PenguinHarness window. You say “Write a refund support bot”; the agent builds the app and opens it beside the chat. The bot's first version gets the refund fee wrong. The agent scores it, improves it and retests it, and once it does better it becomes v2. The customer submits the refund with the right fee.",
  demo: "Demo",
  replay: "Replay",
  live: "Open the app and try it",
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
  built: "It's ready, right beside this chat. Now I'll test it and improve it.",
  loop: {
    name: "RSI Loop",
    steps: [
      ["Score", "It got the refund fee wrong"],
      ["Improve", "Refunds within a day of the show carry a fee"],
      ["Retest", "It did better. Upgraded to v2"],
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
