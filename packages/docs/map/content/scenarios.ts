import type { MapNodeInput } from "../src/types";

/** Scenarios: what people need, and which abilities carry it. */
export const nodes: MapNodeInput[] = [
  {
    id: "scenarios",
    parent: null,
    kind: "region",
    title: { zh: "场景", en: "Scenarios" },
    line: {
      zh: "先看需求：谁要用它，要解决什么。",
      en: "Start from the need: who wants it, and for what.",
    },
    status: "shipped",
    weight: 1,
    stat: { label: { zh: "个需求", en: "needs" }, from: "count:scenarios" },
  },
  {
    id: "scenarios/robots",
    parent: "scenarios",
    kind: "scenario",
    title: { zh: "多模态机器人", en: "Multimodal robots" },
    line: {
      zh: "在聊天软件里看图、听音、说话的助手。",
      en: "An assistant in your chat app that sees, listens and speaks.",
    },
    status: "shipped",
    weight: 1,
  },
  {
    id: "scenarios/self-improving-agent",
    parent: "scenarios",
    kind: "scenario",
    title: { zh: "会自我改进的 Agent", en: "An Agent that improves itself" },
    line: {
      zh: "用领域任务打分，只留下得分更高的改动。",
      en: "Scored on your own tasks; only changes that raise the score stay.",
    },
    status: "shipped",
    weight: 1,
  },
  {
    id: "scenarios/plugin-app",
    parent: "scenarios",
    kind: "scenario",
    title: { zh: "一句话做出应用", en: "An app from one sentence" },
    line: {
      zh: "说出需求，边用边改，满意后发布成插件。",
      en: "Describe it, change it while you use it, then publish it as a plugin.",
    },
    status: "shipped",
    weight: 1,
  },
  {
    id: "scenarios/browser-operations",
    parent: "scenarios",
    kind: "scenario",
    title: { zh: "无人值守的网页操作", en: "Hands-off web operations" },
    line: {
      zh: "用你登录好的账号，到点完成重复的网页工作。",
      en: "Repeated web chores, done on time in the accounts you signed in to.",
    },
    status: "shipped",
    weight: 1,
  },
];
