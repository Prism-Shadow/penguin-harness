import type { Journey, JourneyStep, Text } from "../src/types";

/**
 * Journeys: the home page's three questions, each walked through the product. These steps are
 * taken from the guides; the walked-through ones, with their end-to-end specs, replace them.
 */

const t = (zh: string, en: string): Text => ({ zh, en });

const step = (node: string, action: Text, see: Text): JourneyStep => ({ node, do: action, see });

export const journeys: Journey[] = [
  {
    id: "many-agents-one-place",
    title: t("多个 Agent 应用，一处管理", "Many Agent apps, one place"),
    line: t("它们共用模型、文件和账单。", "They share the models, the files and the bill."),
    steps: [
      step(
        "entrances/desktop",
        t("安装并打开桌面端。", "Install the desktop app and open it."),
        t("新对话页，默认 Agent 已经在那里。", "A new chat, with a default Agent already there."),
      ),
      step(
        "capabilities/model/connect",
        t(
          "在模型库填一个密钥，点「测试连接」，设为默认。",
          "On Models, paste a key, test the connection and set it as the default.",
        ),
        t(
          "所有 Agent 都能用这个模型，不用再配一遍。",
          "Every Agent can use that model, with nothing more to set up.",
        ),
      ),
      step(
        "capabilities/agent",
        t(
          "在 Agent 页再建一个，选上它需要的插件。",
          "On Agents, create another one and pick the plugins it needs.",
        ),
        t("它有自己的要求、记忆和密钥。", "It has instructions, a memory and secrets of its own."),
      ),
      step(
        "capabilities/plugins/app-center",
        t("打开应用中心。", "Open the App Center."),
        t("每个 Agent 的应用排在同一个桌面上。", "The apps of every Agent on one home screen."),
      ),
      step(
        "capabilities/resources/tree",
        t(
          "让两个 Agent 同时干活，打开任务管理器。",
          "Put both Agents to work and open the Task Manager.",
        ),
        t(
          "一棵树：哪段对话在跑，它启动了哪些进程。",
          "A tree of the chats at work and the processes each one started.",
        ),
      ),
      step(
        "capabilities/cost/breakdown",
        t("打开成本中心。", "Open the Cost Center."),
        t("各个 Agent、各个模型用了多少。", "What each Agent and each model has used."),
      ),
    ],
  },
  {
    id: "make-an-agent-better",
    title: t("Agent 不够好，让它变好", "Make an Agent better"),
    line: t(
      "先出题，再打分，最后只留下有效的改动。",
      "Write the tasks, score it, then keep only the changes that help.",
    ),
    steps: [
      step(
        "capabilities/plugins/app-center",
        t(
          "在应用中心打开「自进化工作台」。",
          "In the App Center, open the Self-Evolution Workbench.",
        ),
        t("三张步骤卡：出题、评估、优化。", "Three step cards: Create, Evaluate, Optimize."),
      ),
      step(
        "extensions/plugins/rsi-workbench",
        t(
          "点「用 AI 创建」，选要测的 Agent，说出它该擅长什么。",
          "Select Create with AI, choose the Agent, and say what it should be good at.",
        ),
        t(
          "卡片显示正在创建，考题写好后给出第一次得分。",
          "The card says it is being built; then comes the first score.",
        ),
      ),
      step(
        "extensions/plugins/rsi-workbench",
        t(
          "点「使用」，在「优化」页选择方法和轮数，然后开始。",
          "Select Use, then Optimize. Choose a method and the rounds, and start.",
        ),
        t(
          "一段新对话开始修改这个 Agent，并逐题重测。",
          "A new conversation edits the Agent and runs the tasks again.",
        ),
      ),
      step(
        "capabilities/session/trace",
        t("点开一次得分。", "Open one of the scores."),
        t(
          "那次运行的完整记录：它做了什么，为什么失分。",
          "The full record of that run: what it did and where it lost points.",
        ),
      ),
      step(
        "capabilities/agent/snapshots",
        t("回到分数图。", "Go back to the score chart."),
        t(
          "只有更高的分数成为新版本，旧版本都有快照。",
          "Only a higher score became a new version, and the old ones are kept.",
        ),
      ),
    ],
  },
  {
    id: "app-from-a-sentence",
    title: t("一句话做出一个应用", "An app from one sentence"),
    line: t("从一句话，到别人也能安装的插件。", "From a sentence to a plugin others can install."),
    steps: [
      step(
        "capabilities/chat",
        t("对默认 Agent 说出你想要的应用。", "Tell the default Agent which app you want."),
        t("它开始写代码，不需要你选框架。", "It starts writing, and asks for no framework."),
      ),
      step(
        "capabilities/plugins/workbench",
        t("等它写完。", "Wait until it is written."),
        t("应用在对话旁打开，可以直接用。", "The app opens beside the chat, ready to use."),
      ),
      step(
        "capabilities/plugins/workbench",
        t("用一用，再说哪里要改。", "Use it, then say what to change."),
        t(
          "页面当场换新，你填过的数据还在。",
          "The page is replaced on the spot, and your data is still there.",
        ),
      ),
      step(
        "capabilities/plugins/workbench",
        t(
          "改坏了就打开版本历史，恢复上一版。",
          "If a change went wrong, open the version history and restore.",
        ),
        t("代码回到那一版，数据不动。", "The code is back at that version; the data is untouched."),
      ),
      step(
        "capabilities/plugins/app-center",
        t("回到应用中心。", "Go to the App Center."),
        t(
          "它和其他应用排在一起，Project 里的人都能打开。",
          "It sits with the other apps, open to everyone in the Project.",
        ),
      ),
      step(
        "extensions/delivery/index",
        t(
          "让 Agent 把它打包成插件，提交到索引仓库。",
          "Ask the Agent to pack it as a plugin and submit it to the index.",
        ),
        t(
          "审核通过后，别人能在插件市场里找到它。",
          "Once it is reviewed, others find it on their Plugins page.",
        ),
      ),
    ],
  },
];
