/** The guide's own copy, in both languages (`en` takes `zh`'s shape). */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const zh = {
  title: "新手引导",
  progress: (done: number, total: number): string => `新手引导，已完成 ${done}/${total}`,
  fold: "收起",
  close: "关闭",
  skip: "跳过",
  more: (count: number): string => `还有 ${count} 步`,
  closing: "引导到这里就结束了。之后可以在「设置 › 新手引导」里再看。",

  titles: {
    model: "设置模型",
    message: "发出第一条消息",
    evolve: "跑一次 RSI Loop（自进化）",
    app: "安装第一个小应用",
    customise: "修改第一个插件",
    messaging: "连接远程消息应用",
  },
  states: { todo: "未完成", running: "进行中", done: "已完成", skipped: "已跳过" },
  // How a run ended, in the words of the report's card.
  outcomes: { improved: "已升级", kept: "无需改进", rolled_back: "未升级" },

  steps: {
    model: {
      description: "连接一个供应商，或填写自己的 API key。",
      action: "设置模型",
    },
    message: {
      description: "示例已经写好，也可以换成你的问题。",
      action: "打开新对话",
    },
    // Word for word what the mode's own row in the composer says.
    evolve: {
      description:
        "适合规则多、会反复做的任务，例如客服机器人、小工具、结算。其他任务只快速复核一遍。",
      action: "打开示例",
    },
    evolveRunning: {
      description: "正在后台运行，可以先做后面的步骤，结果会写在这里。",
      action: "查看进展",
    },
    evolveInstall: {
      description: "先给 Agent 装上 RSI Loop 插件，再用它自带的示例开始。",
      action: "查看插件",
    },
    app: {
      description: "从插件市场挑一个，装好后在应用中心打开。",
      action: "挑一个应用",
    },
    customise: {
      change: (app: string): string => `说一句话，让 Agent 改「${app}」。`,
      make: "先让 Agent 给你做一个每日清单。",
      action: "打开新对话",
    },
    messaging: {
      description: "用飞书、微信、QQ 或 Telegram 接着聊。",
      action: "打开远程控制",
    },
    messagingFirst: {
      description: "先发一条消息，再把那个对话绑定过去。",
      action: "打开新对话",
    },
  },

  // A step someone else has to act for says whose it is, in place of its button.
  needs: {
    app: "从市场下载应用要由管理员来做。请管理员下载一个，你就可以在这里安装。",
    model: "这个 Project 的模型由它的所有者设置。",
    messaging: "这个 Project 的远程消息应用由它的所有者连接。",
  },

  settings: {
    show: "在页面右下角显示",
    steps: "步骤",
    loadFailed: "暂时读不到引导的进度。",
  },
};

const en: typeof zh = {
  title: "Get started",
  progress: (done, total) => `Get started: ${done} of ${total} done`,
  fold: "Fold",
  close: "Close",
  skip: "Skip",
  more: (count) => `${count} more ${count === 1 ? "step" : "steps"}`,
  closing: "That is the end of the guide. You can find it again in Settings › Get started.",

  titles: {
    model: "Set up a model",
    message: "Send your first message",
    evolve: "Run one RSI Loop",
    app: "Install your first app",
    customise: "Change your first plugin",
    messaging: "Connect a messaging app",
  },
  states: { todo: "To do", running: "Running", done: "Done", skipped: "Skipped" },
  outcomes: { improved: "Upgraded", kept: "Nothing to improve", rolled_back: "No upgrade" },

  steps: {
    model: {
      description: "Connect a provider or add your own API key.",
      action: "Set up a model",
    },
    message: {
      description: "An example is written; change it if you like.",
      action: "Open a new chat",
    },
    evolve: {
      description:
        "Best for work with many rules that comes back: support bots, small tools, settlements. Anything else gets one quick check.",
      action: "Open the example",
    },
    evolveRunning: {
      description:
        "Running in the background, so go on with the next steps. The result will show here.",
      action: "See progress",
    },
    evolveInstall: {
      description: "Add the RSI Loop plugin to your agent first.",
      action: "See the plugin",
    },
    app: {
      description: "Pick one from the plugin market.",
      action: "Pick an app",
    },
    customise: {
      change: (app) => `Tell the agent what to change in "${app}".`,
      make: "Have the agent make you a daily checklist.",
      action: "Open a new chat",
    },
    messaging: {
      description: "Carry on your latest chat from your phone.",
      action: "Open remote control",
    },
    messagingFirst: {
      description: "Send a message first, then connect that chat.",
      action: "Open a new chat",
    },
  },

  needs: {
    app: "Apps are downloaded from the market by an administrator. Ask for one, then install it here.",
    model: "The owner of this Project sets its model.",
    messaging: "The owner of this Project connects its messaging apps.",
  },

  settings: {
    show: "Show in the page's corner",
    steps: "Steps",
    loadFailed: "The guide's progress can't be read right now.",
  },
};

export const S = defineStrings({ zh, en });
