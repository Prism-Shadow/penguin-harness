import type { Journey, JourneyStep, Text } from "../src/types";

/**
 * Journeys: the home page's three examples, each walked through the product on 2026-12-22 by a
 * new user with one model key (DeepSeek V4.1 Flash). A step says what was done and what was
 * seen; the end-to-end spec a journey names walks the same road against a scripted model.
 */

const t = (zh: string, en: string): Text => ({ zh, en });

const step = (node: string, action: Text, see: Text): JourneyStep => ({ node, do: action, see });

export const journeys: Journey[] = [
  {
    id: "many-agents-one-place",
    title: t("多个 Agent 应用，一处管理", "Many Agent apps, one place"),
    line: t(
      "几个应用同时干活，一个窗口看全。",
      "Several apps at work at once, all seen from one window.",
    ),
    steps: [
      step(
        "capabilities/model/connect",
        t(
          "在模型库打开一个模型，填入密钥，点「测试连接」，再设为默认。",
          "On Models, open a model, paste its key, test it and make it the default.",
        ),
        t(
          "内置的应用都用上了这个模型，不用再配。",
          "The apps that come built in use this model, with nothing more to set up.",
        ),
      ),
      step(
        "capabilities/chat",
        t(
          "新建对话，交给 Agent 一件要做几分钟的事。",
          "Start a chat with a task that takes minutes.",
        ),
        t("它开始干活，你可以离开这一页。", "It gets to work, and you are free to leave the page."),
      ),
      step(
        "capabilities/plugins/app-center",
        t(
          "打开应用中心，进入「客服工作台」，提一个问题。",
          "Open the App Center, go into Support and ask a question.",
        ),
        t(
          "问题显示「查阅中」，并给出预计时间。",
          "The question reads Researching, with an expected time.",
        ),
      ),
      step(
        "capabilities/plugins/app-center",
        t("不等它答完，再打开另一个应用。", "Do not wait: open another app."),
        t(
          "侧边栏「应用」里两个都在，前一个继续工作。",
          "Both are under Apps in the sidebar, and the first keeps working.",
        ),
      ),
      step(
        "capabilities/resources/tree",
        t("打开任务管理器，切到「树形」。", "Open the Task Manager and switch to Tree."),
        t(
          "正在运行的对话，和各自用掉的 Token。",
          "The conversations that are running, and the Tokens each has used.",
        ),
      ),
      step(
        "capabilities/cost/breakdown",
        t("打开成本中心。", "Open the Cost Center."),
        t(
          "今天花了多少钱，每个 Agent、每个模型发了多少请求。",
          "What today cost, and the requests of each Agent and each model.",
        ),
      ),
      step(
        "capabilities/plugins/workbench",
        t("从侧边栏回到「客服工作台」。", "Go back to Support from the sidebar."),
        t("答案已经写好，并附出处。", "The answer is there, with its sources."),
      ),
    ],
    test: "packages/web/e2e/journey-many-apps.spec.mjs",
  },
  {
    id: "make-an-agent-better",
    title: t("Agent 不够好，让它变好", "Make an Agent better"),
    line: t(
      "先出题，再打分，只留下得分更高的版本。",
      "Write the tasks, score it, and keep a version only when it scores higher.",
    ),
    steps: [
      step(
        "capabilities/plugins/app-center",
        t(
          "在应用中心打开「自进化工作台」。",
          "In the App Center, open the Self-Evolution Workbench.",
        ),
        t("三张卡片：创建、评估、优化。", "Three cards: Create, Evaluate, Optimize."),
      ),
      step(
        "extensions/plugins/rsi-workbench",
        t(
          "点「用 AI 创建」，选 Agent，写一句它该做好的事。",
          "Select Create with AI, choose the Agent, and say what it should do well.",
        ),
        t(
          "一段对话开始出题，边试边加难。实测约 8 分钟。",
          "A conversation writes the cases and makes them harder. It took about 8 minutes.",
        ),
      ),
      step(
        "extensions/plugins/rsi-workbench",
        t("回到工作台，打开新的 Benchmark。", "Back in the workbench, open the new Benchmark."),
        t("三道题，和第一次得分：56。", "Three cases and the first score: 56."),
      ),
      step(
        "extensions/plugins/rsi-workbench",
        t(
          "点「使用」，切到「优化」，核对要改的 Agent，再点「开始」。",
          "Select Use, then Optimize. Check which Agent it will edit, and start.",
        ),
        t(
          "一段新对话改写这个 Agent 的要求，再把每道题重做一遍。",
          "A new conversation edits the Agent's instructions and runs every case again.",
        ),
      ),
      step(
        "capabilities/chat",
        t("任务完成后，点「打开对话」。", "When the task is done, select Open chat."),
        t(
          "它写明猜想、改了什么、每道题前后的得分。",
          "It states its guess, what it changed, and each case's score before and after.",
        ),
      ),
      step(
        "capabilities/agent/snapshots",
        t(
          "回到列表，重新打开这个 Benchmark。",
          "Go back to the list and open the Benchmark again.",
        ),
        t(
          "第 2 版得 71 分，留下。实测约 2 分钟，$0.06。",
          "Version 2 scored 71 and was kept. It took about 2 minutes and $0.06.",
        ),
      ),
    ],
    test: "packages/web/e2e/journey-rsi.spec.mjs",
  },
  {
    id: "app-from-a-sentence",
    title: t("一句话做出一个应用", "An app from one sentence"),
    line: t(
      "从一句话到能用的应用，再边用边改。",
      "From a sentence to a working app, changed as you use it.",
    ),
    steps: [
      step(
        "capabilities/chat",
        t(
          "在新对话页点「构建新应用」，写一句：记账，自动分类。",
          "On a new chat, select Build New App and write: log expenses and sort them.",
        ),
        t(
          "你的话填进提示里留空的那一行。",
          "Your line takes the place of the blank in the prompt.",
        ),
      ),
      step(
        "capabilities/chat",
        t("发送，然后去做别的。", "Send it, then do something else."),
        t(
          "Agent 写代码并安装。实测约 7 分钟，$0.09。",
          "The Agent writes, installs and checks it. It took about 7 minutes and $0.09.",
        ),
      ),
      step(
        "capabilities/plugins/app-center",
        t("打开应用中心，点新应用。", "Open the App Center and select the new app."),
        t(
          "一个能用的页面：输入一句，它记下并归类。",
          "A working page: type a line, and it is logged and sorted.",
        ),
      ),
      step(
        "capabilities/plugins/workbench",
        t(
          "让应用开着，在对话里说：加一个月度预算。",
          "Leave the app open and say in the chat: add a monthly budget.",
        ),
        t(
          "约一分钟后，打开着的应用自己更新，记过的账都在。",
          "A minute later the open app updates itself. What you logged is still there.",
        ),
      ),
      step(
        "extensions/delivery/index",
        t(
          "回到新对话页，点「发布应用」。需要 GitHub 账号。",
          "On a new chat, select Publish App and pick it. You need a GitHub account.",
        ),
        t(
          "一段提示：开两个 Pull Request，审核后别人就能安装。",
          "A prompt to open two pull requests. Once reviewed, others can install the app.",
        ),
      ),
    ],
    test: "packages/web/e2e/journey-one-sentence-app.spec.mjs",
  },
];
