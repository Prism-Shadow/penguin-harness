/** The guide's own copy, in both languages (`en` takes `zh`'s shape). */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const zh = {
  title: "新手引导",
  progress: (done: number, total: number): string => `新手引导，已完成 ${done}/${total}`,
  fold: "收起",
  close: "关闭",
  skip: "跳过",
  closing: "引导到这里就结束了。之后可以在「设置 › 新手引导」里再看。",

  titles: {
    model: "设置模型",
    message: "发出第一条消息",
    evolve: "运行第一次自进化",
    app: "安装第一个小应用",
    customise: "修改第一个插件",
    messaging: "连接远程消息应用",
  },
  states: { todo: "未完成", running: "进行中", done: "已完成", skipped: "已跳过" },
  outcomes: { improved: "已进化", kept: "保持原样", rolled_back: "已退回" },

  steps: {
    model: {
      description: "连接一个模型供应商，或填写自己的 API key，之后就可以开始对话。",
      action: "设置模型",
    },
    message: {
      description: "示例已经写好，也可以换成你自己的问题。",
      action: "打开新对话",
    },
    // The figures are the refund-bot runs recorded for the self-evolution plugin; run it again to change them.
    evolve: {
      description:
        "写一个退票机器人，在后台打分、改进、重考。新版得分更高才换上，否则保持原样。DeepSeek flash 实测 6 至 20 分钟、0.37 至 1.09 美元（高峰价），其他模型会不同。",
      action: "打开示例",
    },
    evolveRunning: {
      description: "正在后台运行，可以先做后面的步骤。结束后，结果会写在这里和那个对话里。",
      action: "查看进展",
    },
    evolveInstall: {
      description: "先给 Agent 装上自进化插件，再用它自带的示例开始。",
      action: "查看插件",
    },
    app: {
      description: "从插件市场挑一个，装好后在应用中心打开。",
      action: "挑一个应用",
    },
    customise: {
      change: (app: string): string => `让 Agent 把「${app}」改得更合你用，说一句话就行。`,
      make: "还没有可改的应用，先让 Agent 给你做一个每日清单。",
      action: "打开新对话",
    },
    messaging: {
      description: "绑定飞书、微信、QQ 或 Telegram，在手机上接着聊最近的对话。",
      action: "打开远程控制",
    },
    messagingFirst: {
      description: "先发出一条消息，再把那个对话绑定到飞书、微信、QQ 或 Telegram。",
      action: "打开新对话",
    },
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
  closing: "That is the end of the guide. You can find it again in Settings › Get started.",

  titles: {
    model: "Set up a model",
    message: "Send your first message",
    evolve: "Run one self-evolution",
    app: "Install your first app",
    customise: "Change your first plugin",
    messaging: "Connect a messaging app",
  },
  states: { todo: "To do", running: "Running", done: "Done", skipped: "Skipped" },
  outcomes: { improved: "Improved", kept: "Kept as it was", rolled_back: "Rolled back" },

  steps: {
    model: {
      description: "Connect a model provider or add your own API key, and you can start a chat.",
      action: "Set up a model",
    },
    message: {
      description: "An example is written for you. Change it to your own question if you like.",
      action: "Open a new chat",
    },
    evolve: {
      description:
        "Build a refund bot; in the background it is scored, improved and tried again. The agent takes the new version only if it scores higher, else it stays as it was. Measured with DeepSeek flash: 6 to 20 minutes and 0.37 to 1.09 USD at peak price. Other models differ.",
      action: "Open the example",
    },
    evolveRunning: {
      description:
        "It is running in the background, so you can carry on with the next steps. The result will show here and in that chat.",
      action: "See progress",
    },
    evolveInstall: {
      description: "Install the self-evolution plugin on your agent, then start from its example.",
      action: "See the plugin",
    },
    app: {
      description: "Pick one from the plugin market, then open it in the App Center.",
      action: "Pick an app",
    },
    customise: {
      change: (app) => `Ask the agent to change "${app}" to suit you. One sentence will do.`,
      make: "There is no app to change yet, so have the agent make you a daily checklist.",
      action: "Open a new chat",
    },
    messaging: {
      description:
        "Connect Feishu, WeChat, QQ or Telegram and carry on your latest chat from your phone.",
      action: "Open remote control",
    },
    messagingFirst: {
      description:
        "Send a message first, then connect that chat to Feishu, WeChat, QQ or Telegram.",
      action: "Open a new chat",
    },
  },

  settings: {
    show: "Show in the page's corner",
    steps: "Steps",
    loadFailed: "The guide's progress can't be read right now.",
  },
};

export const S = defineStrings({ zh, en });
