import type { MapNodeInput } from "../src/types";

/** Ways in: every one of them talks to the same server and the same data. */
export const nodes: MapNodeInput[] = [
  {
    id: "entrances",
    parent: null,
    kind: "region",
    title: { zh: "入口", en: "Ways in" },
    line: {
      zh: "换个入口，看到的还是同一份对话和数据。",
      en: "Different doors to the same conversations and the same data.",
    },
    status: "shipped",
    weight: 1,
    stat: { label: { zh: "个入口", en: "ways in" }, from: "count:entrances" },
  },
  {
    id: "entrances/desktop",
    parent: "entrances",
    kind: "entrance",
    title: { zh: "桌面端", en: "Desktop" },
    line: {
      zh: "自带服务和浏览器，装好就能用。",
      en: "Brings its own server and browser; install it and start.",
    },
    status: "shipped",
    weight: 1,
  },
  {
    id: "entrances/web",
    parent: "entrances",
    kind: "entrance",
    title: { zh: "Web", en: "Web" },
    line: {
      zh: "一台服务器，团队各自登录使用。",
      en: "One server, and each teammate signs in from a browser.",
    },
    status: "shipped",
    weight: 1,
  },
  {
    id: "entrances/cli",
    parent: "entrances",
    kind: "entrance",
    title: { zh: "CLI", en: "CLI" },
    line: {
      zh: "人和 Agent 都用的 penguin 命令。",
      en: "The penguin command, used by people and by Agents.",
    },
    status: "shipped",
    weight: 1,
  },
  {
    id: "entrances/messaging",
    parent: "entrances",
    kind: "entrance",
    title: { zh: "聊天软件", en: "Messaging" },
    line: {
      zh: "在飞书、Telegram、QQ 或微信里接着聊。",
      en: "Carry a conversation on in Feishu, Telegram, QQ or WeChat.",
    },
    status: "shipped",
    weight: 1,
  },
  {
    id: "entrances/api",
    parent: "entrances",
    kind: "entrance",
    title: { zh: "Agent API 与 SDK", en: "Agent API and SDK" },
    line: {
      zh: "把 Agent 接进你自己的程序。",
      en: "Put an Agent inside a program of your own.",
    },
    status: "shipped",
    weight: 1,
  },
];
