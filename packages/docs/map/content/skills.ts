import type { GuideInput, MapNodeInput, Text } from "../src/types";

/**
 * The Skills: a place for each one the repository holds or the product ships, and which one to use
 * for what. `SKILL.md` files say what a Skill does to the Agent that reads it; these lines say it to
 * a person who has to choose.
 */

const t = (zh: string, en: string): Text => ({ zh, en });

/** A Skill of this repository, `<plugin>/<name>` or `.agents/<name>`. */
const skill = (path: string, note: Text, line: Text): MapNodeInput => {
  const [owner, name] = path.split("/") as [string, string];
  const own = owner === ".agents";
  return {
    id: own ? `libraries/folders/agents/${name}` : `extensions/skills/${path}`,
    parent: own ? "libraries/folders/agents" : `extensions/plugins/${owner}`,
    source: `skill:${path}`,
    note,
    line,
    weight: 3,
  };
};

/** A Skill of a plugin that ships with the product and lives in another repository. */
const shipped = (
  path: string,
  repository: string,
  folder: string,
  note: Text,
  line: Text,
): MapNodeInput => {
  const [owner, name] = path.split("/") as [string, string];
  return {
    id: `extensions/skills/${path}`,
    parent: `extensions/plugins/${owner}`,
    kind: "skill",
    title: t(name, name),
    note,
    line,
    status: "shipped",
    weight: 3,
    links: [
      {
        label: t("SKILL.md", "SKILL.md"),
        href: `https://github.com/Prism-Shadow/${repository}/blob/main/${folder}/SKILL.md`,
      },
    ],
  };
};

const APPS = "penguin-harness-apps";
const RSI = "penguin-harness-rsi-platform";
const PORTING = "plugins/skill-porting/skills";

export const skillPlaces: MapNodeInput[] = [
  skill(
    ".agents/penguin-harness-dev",
    t("改代码的总规则", "rules for any change"),
    t("改这个仓库的任何代码前先读。", "Read it before you change any code here."),
  ),
  skill(
    ".agents/penguin-harness-frontend",
    t("改界面", "changes to the interface"),
    t("改页面、组件和官网时用。", "For pages, components and the website."),
  ),
  skill(
    ".agents/penguin-harness-manual-test",
    t("启动起来亲手试", "run it and try it"),
    t("启动开发实例，亲手试一个改动。", "Starts a development copy to try a change by hand."),
  ),
  skill(
    ".agents/penguin-harness-writing",
    t("写给人看的文字", "texts for people"),
    t("写 PR、文档和博客时用。", "For pull requests, docs and blog posts."),
  ),
  skill(
    ".agents/artspec-rfcs",
    t("写设计文档", "design documents"),
    t("起草和修订 rfcs/ 里的设计。", "Drafts and revises the designs in rfcs/."),
  ),
  skill(
    ".agents/artspec-changelog",
    t("写改动说明", "change notes"),
    t("写 changelog/ 里的改动说明。", "Writes the change notes in changelog/."),
  ),

  skill(
    "agent-development/agent-initialization",
    t("新建或扩充 Agent", "makes or extends Agents"),
    t(
      "照你的要求建一个 Agent，或给它加 Skill。",
      "Sets up an Agent to your wish, or adds Skills to it.",
    ),
  ),
  skill(
    "agent-development/penguin-plugin",
    t("做应用和插件", "makes apps and plugins"),
    t("做带界面的应用和插件，测试并分享。", "Builds apps and plugins, tests and shares them."),
  ),
  skill(
    "agent-development/penguin-sdk",
    t("把 Agent 接进程序", "an Agent in a program"),
    t("让外部程序用上 Agent：SDK 或接口。", "Puts an Agent into another program: SDK or API."),
  ),
  skill(
    "agent-development/penguin-orchestration",
    t("用命令指挥对话", "runs chats by command"),
    t(
      "用 penguin 命令开对话、发消息、查费用。",
      "Starts chats, sends messages and reads costs by command.",
    ),
  ),
  skill(
    "agent-development/penguin-config",
    t("配置模型与密钥", "models and their keys"),
    t("用命令设置模型、密钥和默认模型。", "Sets models, keys and the default model by command."),
  ),
  skill(
    "agent-development/unified-llm-api",
    t("写代码调用模型", "calls models in code"),
    t(
      "在代码里用一个客户端调用各家模型。",
      "Calls many providers' models from code, with one client.",
    ),
  ),
  shipped(
    "skill-porting/skill-porting",
    APPS,
    `${PORTING}/skill-porting`,
    t("装进别处的 Skill", "installs outside Skills"),
    t("把别处的几个 Skill 装进当前 Agent。", "Installs Skills from elsewhere on this Agent."),
  ),
  shipped(
    "skill-porting/plugin-porting",
    APPS,
    `${PORTING}/plugin-porting`,
    t("改写别家的插件", "ports a whole plugin"),
    t(
      "把别家的插件改写成服务器上的插件。",
      "Turns another tool's plugin into one for this server.",
    ),
  ),
  shipped(
    "skill-porting/agent-porting",
    APPS,
    `${PORTING}/agent-porting`,
    t("搬来别家的 Agent", "moves an Agent in"),
    t(
      "把 Claude Code 等工具里的 Agent 搬过来。",
      "Moves an Agent over from Claude Code or another tool.",
    ),
  ),
  shipped(
    "rsi-workbench/benchmark-design",
    RSI,
    "skills/benchmark-design",
    t("出题", "writes the tasks"),
    t(
      "为一个 Agent 出一套题，并测出起点分数。",
      "Writes tasks for an Agent and measures where it starts.",
    ),
  ),
  shipped(
    "rsi-workbench/agent-evaluation",
    RSI,
    "skills/agent-evaluation",
    t("做一题，打一次分", "runs and scores one task"),
    t("让 Agent 做一道题，然后打分。", "Has the Agent do one task, and scores it."),
  ),
  shipped(
    "default-rsi-toolkit/agent-optimization",
    RSI,
    "plugins/default-rsi-toolkit/skills/agent-optimization",
    t("照分数改进 Agent", "improves an Agent"),
    t("照分数改 Agent，分数变好才留下。", "Changes an Agent and keeps what raises the score."),
  ),

  skill(
    "browser-automation/browser-automation",
    t("操作网页", "operates web pages"),
    t("用你登录好的账号操作网站。", "Works on websites in the accounts you signed in to."),
  ),
  skill(
    "computer-use/computer-use",
    t("操作桌面应用", "operates desktop apps"),
    t("读窗口结构，点击和输入。", "Reads a window's structure, clicks and types."),
  ),
  skill(
    "multimodal-tools/multimodal-tools",
    t("图片、语音、搜索", "images, speech, search"),
    t("搜索网页，看图、画图、语音和视频。", "Searches the web; images, speech and video."),
  ),
  skill(
    "multimodal-tools/deep-research",
    t("写带出处的报告", "reports with sources"),
    t(
      "查很多来源，写一份带出处的报告。",
      "Reads many sources and writes a report that cites them.",
    ),
  ),
  shipped(
    "use-firecrawl/firecrawl",
    APPS,
    "plugins/use-firecrawl/skills/firecrawl",
    t("用 Firecrawl 读网页", "reads the web, Firecrawl"),
    t("用你的 Firecrawl 密钥搜索和抓取网页。", "Searches and reads pages with your Firecrawl key."),
  ),
  shipped(
    "a2ui/a2ui",
    APPS,
    "plugins/a2ui/skills/a2ui",
    t("回答里画表单和图表", "forms, charts in answers"),
    t("什么时候画表单和图表，怎么写对。", "When to use forms and charts, and how to write them."),
  ),
  skill(
    "trace-lookup/trace-lookup",
    t("找回压缩掉的细节", "finds compacted details"),
    t("从 Trace 里找回之前的细节。", "Finds an earlier detail in the Trace."),
  ),
  skill(
    "storage/storage",
    t("磁盘用在哪里", "where the disk went"),
    t("查清空间用在哪里，建议清理什么。", "Finds what fills the disk and what could go."),
  ),
  skill(
    "task-manager/task-manager",
    t("正在运行什么", "what is running"),
    t("查看正在运行的对话和进程。", "Looks up the chats and processes running now."),
  ),
  skill(
    "penguin-support/penguin-support",
    t("回答产品问题", "answers about Penguin"),
    t("查文档和源码，回答产品问题。", "Answers product questions from the docs and the code."),
  ),
  skill(
    "data-analysis/data-analysis",
    t("分析数据", "analyses data"),
    t("先弄清数据含义，再算和交付。", "Learns what the data means before it computes."),
  ),
  skill(
    "use-bento-slides/bento-slides",
    t("做幻灯片", "makes slides"),
    t("做幻灯片，你和 Agent 改同一份。", "Makes slides that you and the Agent edit together."),
  ),
  skill(
    "software-development/software-engineering",
    t("改代码的做法", "how to change code"),
    t("在任何代码仓库里修复和加功能。", "Fixes and features in any code repository."),
  ),
  skill(
    "software-development/web-design",
    t("设计网页", "designs web pages"),
    t("设计并做出网页和界面。", "Designs and builds web pages and interfaces."),
  ),
  skill(
    "model-development/llamafactory",
    t("微调模型", "tunes a model"),
    t("用 LlamaFactory 微调一个模型。", "Tunes a model with LlamaFactory."),
  ),
  skill(
    "model-development/ollama",
    t("在本机跑模型", "runs a model locally"),
    t("用 Ollama 在自己的电脑上跑模型。", "Runs a model on your own computer with Ollama."),
  ),
  skill(
    "model-development/vllm",
    t("部署模型给很多人用", "serves a model to many"),
    t("用 vLLM 在 GPU 服务器上部署模型。", "Serves a model from a GPU server with vLLM."),
  ),
  skill(
    "penguin-testing-electron/penguin-testing-electron",
    t("在桌面端里测插件", "tests on the desktop"),
    t("在真实的桌面端里测试插件。", "Tests a plugin inside a real desktop app."),
  ),

  skill(
    "agent-company/company-setup",
    t("和你一起建公司", "sets a company up"),
    t("一次问一件事，和你一起建好组织。", "Asks one thing at a time and sets a company up."),
  ),
  skill(
    "agent-company/company-employee",
    t("每个员工都遵守", "every employee's rules"),
    t("每个员工都遵守的工作规则。", "The working rules of every employee."),
  ),
  skill(
    "agent-company/company-ceo",
    t("CEO 的做法", "the CEO"),
    t("拆分目标、招人、验收工单。", "Splits the goal, hires, and accepts tickets."),
  ),
  skill(
    "agent-company/company-hr",
    t("人事的做法", "human resources"),
    t("招聘、考核，并改进员工。", "Hires, reviews and improves employees."),
  ),
  skill(
    "agent-company/company-finance",
    t("财务的做法", "finance"),
    t("分配预算，每天查看花费。", "Sets budgets and checks the spending every day."),
  ),
  skill(
    "agent-company/company-research",
    t("做实验和论文", "experiments and papers"),
    t("做实验、写论文，由别人复核。", "Runs experiments and papers, checked by a reviewer."),
  ),
  skill(
    "agent-company/company-mirror",
    t("真实同事的分身", "twins of real people"),
    t("每个员工代表一位真实同事。", "Each employee stands for a real colleague."),
  ),
];

const SKILLS = "extensions/skills";
const HERE = "libraries/folders/agents";
const file = (repository: string, path: string) =>
  `https://github.com/Prism-Shadow/${repository}/blob/main/${path}/SKILL.md`;

/** Every Skill once. Its sentence is its place's; what is here tells it from its neighbours. */
export const guide: GuideInput[] = [
  {
    reader: t(
      "你的编程 Agent，开发 PenguinHarness",
      "Your coding agent, working on PenguinHarness",
    ),
    line: t(
      "放在各个仓库里。Claude Code 等工具打开仓库就能读到。",
      "They are in the repositories. Claude Code and others find them once the repository is open.",
    ),
    skills: [
      {
        name: "penguin-harness-setup",
        href: file("penguin-harness", ".agents/skills/penguin-harness-setup"),
        use: t(
          "第一次克隆下来，装好依赖并跑起来。",
          "The first time: from a fresh clone to a running copy.",
        ),
        unlike: [
          {
            name: "penguin-harness-manual-test",
            how: t(
              "setup 只用一次；以后每次要亲手试改动，用 manual-test。",
              "Setup is for once. After that, manual-test is how you try each change.",
            ),
          },
        ],
      },
      {
        id: `${HERE}/penguin-harness-dev`,
        unlike: [
          {
            name: "software-engineering",
            how: t(
              "那个教 Penguin Agent 改任何代码；这个只讲本仓库的规则。",
              "That one teaches a Penguin Agent to change any code. This one holds the rules of this repository.",
            ),
          },
        ],
      },
      {
        id: `${HERE}/penguin-harness-frontend`,
        unlike: [
          {
            name: "penguin-harness-dev",
            how: t(
              "改界面时两个都读：dev 管流程，这个管外观和交互。",
              "Read both for interface work: dev is about the process, this one about looks and behaviour.",
            ),
          },
          {
            name: "web-design",
            how: t(
              "那个教 Penguin Agent 做你的网页，这个只管产品自己的界面。",
              "That one teaches a Penguin Agent to make your pages. This one is about the product's own.",
            ),
          },
        ],
      },
      {
        id: `${HERE}/penguin-harness-manual-test`,
        unlike: [
          {
            name: "penguin-harness-dev",
            how: t(
              "自动测试看 dev；想自己点一点、截个图看这个。",
              "Automated tests are in dev. Take this one to click through a change or take a picture.",
            ),
          },
        ],
      },
      { id: `${HERE}/penguin-harness-writing` },
      {
        id: `${HERE}/artspec-changelog`,
        unlike: [
          {
            name: "penguin-harness-writing",
            how: t(
              "这个管 changelog 的格式和存放，writing 管怎样写得好懂。",
              "This one sets the form of a change note and where it goes. Writing is about making it clear.",
            ),
          },
        ],
      },
      { id: `${HERE}/artspec-rfcs` },
      {
        name: "penguin-plugin-index",
        href: file("penguin-harness-plugins", "skills/penguin-plugin-index"),
        use: t(
          "插件做好后，提交到公开索引，让别人装得到。",
          "Submits a finished plugin to the public index, so that others can install it.",
        ),
        unlike: [
          {
            name: "penguin-plugin",
            how: t(
              "先用 penguin-plugin 做好插件，再用这个上架。",
              "Make the plugin with penguin-plugin first, then list it with this one.",
            ),
          },
        ],
      },
      {
        name: "penguin-harness-apps-dev",
        href: file(APPS, ".agents/skills/penguin-harness-apps-dev"),
        use: t(
          "在应用仓库里新做或改进一个应用。",
          "Makes or improves an app in the repository of apps.",
        ),
        unlike: [
          {
            name: "penguin-plugin",
            how: t(
              "应用怎么写看 penguin-plugin，放进这个仓库的规则看这个。",
              "Penguin-plugin says how an app is written, this one what the repository asks of it.",
            ),
          },
        ],
      },
      {
        name: "penguin-harness-rsi-dev",
        href: file(RSI, ".agents/skills/penguin-harness-rsi-dev"),
        use: t(
          "改自进化工作台，或加一种改进方法。",
          "Changes the Self-Evolution Workbench, or adds a method to it.",
        ),
        unlike: [
          {
            name: "agent-optimization",
            how: t(
              "那个用现成的方法改进 Agent，这个改方法本身。",
              "That one improves an Agent with a method. This one works on the methods.",
            ),
          },
        ],
      },
      {
        name: "mmsp-dev",
        href: file("model-message-stream-protocol", ".agents/skills/mmsp-dev"),
        use: t(
          "给 MMSP 加一个模型，或修改它的客户端。",
          "Adds a model to MMSP, or changes one of its clients.",
        ),
        unlike: [
          {
            name: "unified-llm-api",
            how: t(
              "那个是使用 MMSP，这个是开发 MMSP 本身。",
              "That one is for using MMSP. This one is for working on it.",
            ),
          },
        ],
      },
    ],
  },
  {
    reader: t("Penguin Agent，使用自己的能力", "A Penguin Agent, using what it can do"),
    line: t(
      "随插件装进 Agent，任务需要时它自己打开。你只要说出想做的事。",
      "They come with a plugin, and the Agent opens one when a task calls for it. You only say what you want.",
    ),
    skills: [
      {
        id: `${SKILLS}/browser-automation/browser-automation`,
        unlike: [
          {
            name: "multimodal-tools",
            how: t(
              "只是查资料用搜索就够；要登录、点击、填表才用浏览器。",
              "Searching is enough to look something up. The browser is for signing in, clicking and filling in forms.",
            ),
          },
          {
            name: "computer-use",
            how: t(
              "网站用浏览器，电脑上的应用用 computer-use。",
              "The browser for websites, computer-use for programs on the computer.",
            ),
          },
        ],
      },
      { id: `${SKILLS}/computer-use/computer-use` },
      {
        id: `${SKILLS}/multimodal-tools/multimodal-tools`,
        unlike: [
          {
            name: "deep-research",
            how: t(
              "一两次搜索能答的用这个，要写报告的用 deep-research。",
              "For what one or two searches answer. A question that needs a report goes to deep-research.",
            ),
          },
        ],
      },
      { id: `${SKILLS}/multimodal-tools/deep-research` },
      {
        id: `${SKILLS}/use-firecrawl/firecrawl`,
        unlike: [
          {
            name: "multimodal-tools",
            how: t(
              "那个用 Project 里配好的模型搜索，这个用你自己的 Firecrawl 账号。",
              "That one searches with the models of the Project. This one uses your own Firecrawl account.",
            ),
          },
        ],
      },
      { id: `${SKILLS}/a2ui/a2ui` },
      { id: `${SKILLS}/trace-lookup/trace-lookup` },
      {
        id: `${SKILLS}/agent-development/penguin-orchestration`,
        unlike: [
          {
            name: "penguin-config",
            how: t(
              "指挥对话和查费用用这个，改模型和密钥用 penguin-config。",
              "This one runs chats and reads costs. Models and keys are set with penguin-config.",
            ),
          },
        ],
      },
      { id: `${SKILLS}/agent-development/penguin-config` },
      {
        id: `${SKILLS}/task-manager/task-manager`,
        unlike: [
          {
            name: "storage",
            how: t(
              "这个看正在占用 CPU 和内存的，storage 看磁盘。",
              "This one is about what takes CPU and memory now, storage about the disk.",
            ),
          },
        ],
      },
      { id: `${SKILLS}/storage/storage` },
      { id: `${SKILLS}/penguin-support/penguin-support` },
      { id: `${SKILLS}/data-analysis/data-analysis` },
      { id: `${SKILLS}/use-bento-slides/bento-slides` },
      { id: `${SKILLS}/software-development/software-engineering` },
      {
        id: `${SKILLS}/software-development/web-design`,
        unlike: [
          {
            name: "penguin-plugin",
            how: t(
              "web-design 决定页面长什么样；要在 PenguinHarness 里打开的应用，还要 penguin-plugin 来做。",
              "Web-design decides how a page looks. An app that opens inside PenguinHarness is built with penguin-plugin as well.",
            ),
          },
        ],
      },
      {
        id: `${SKILLS}/agent-company/company-setup`,
        unlike: [
          {
            name: "company-ceo",
            how: t(
              "company-setup 只负责建立；建好以后由 CEO 招人和派活。",
              "Company-setup only founds the company. After that the CEO hires and hands out work.",
            ),
          },
        ],
      },
      {
        id: `${SKILLS}/agent-company/company-employee`,
        unlike: [
          {
            name: "company-ceo",
            how: t(
              "人人都有 employee；CEO、人事和财务再加上自己的那一个。",
              "Everybody has employee. The CEO, HR and finance each get one more for their role.",
            ),
          },
        ],
      },
      { id: `${SKILLS}/agent-company/company-ceo` },
      { id: `${SKILLS}/agent-company/company-hr` },
      { id: `${SKILLS}/agent-company/company-finance` },
      { id: `${SKILLS}/agent-company/company-research` },
      {
        id: `${SKILLS}/agent-company/company-mirror`,
        unlike: [
          {
            name: "company-employee",
            how: t(
              "分身替真人收发消息，不排日程，也不开工单。",
              "A twin passes messages for its person. It has no calendar and files no tickets.",
            ),
          },
        ],
      },
    ],
  },
  {
    reader: t("Penguin Agent，开发新东西", "A Penguin Agent, building something"),
    line: t(
      "Agent、应用、插件、评测题，都可以让 Agent 来做。",
      "Agents, apps, plugins and Benchmarks are all things an Agent can make.",
    ),
    skills: [
      {
        id: `${SKILLS}/agent-development/agent-initialization`,
        unlike: [
          {
            name: "agent-optimization",
            how: t(
              "这个照你的描述写出第一版，agent-optimization 照分数继续改。",
              "This one writes the first version from your description. Agent-optimization goes on from the scores.",
            ),
          },
          {
            name: "penguin-orchestration",
            how: t(
              "这个写 Agent 的内容，那个指挥已有的 Agent 干活。",
              "This one writes what an Agent is. That one puts existing Agents to work.",
            ),
          },
        ],
      },
      {
        id: `${SKILLS}/agent-development/penguin-plugin`,
        unlike: [
          {
            name: "plugin-porting",
            how: t(
              "从头做用 penguin-plugin，已有别家的插件用 plugin-porting。",
              "Penguin-plugin starts from nothing. Plugin-porting starts from another tool's plugin.",
            ),
          },
          {
            name: "penguin-sdk",
            how: t(
              "在 PenguinHarness 里打开的应用用这个，独立的程序用 penguin-sdk。",
              "This one is for apps that open inside PenguinHarness, penguin-sdk for programs of their own.",
            ),
          },
        ],
      },
      { id: `${SKILLS}/agent-development/penguin-sdk` },
      {
        id: `${SKILLS}/agent-development/unified-llm-api`,
        unlike: [
          {
            name: "penguin-sdk",
            how: t(
              "只要模型回答用这个；还要工具、文件和多轮工作用 penguin-sdk。",
              "This one when a model's answer is all you need. Penguin-sdk brings tools, files and longer work.",
            ),
          },
        ],
      },
      {
        id: `${SKILLS}/skill-porting/skill-porting`,
        unlike: [
          {
            name: "plugin-porting",
            how: t(
              "这个只给当前 Agent 装几个 Skill；整个插件给所有人用，选 plugin-porting。",
              "This one gives a few Skills to one Agent. Plugin-porting puts a whole plugin on the server for everyone.",
            ),
          },
        ],
      },
      { id: `${SKILLS}/skill-porting/plugin-porting` },
      {
        id: `${SKILLS}/skill-porting/agent-porting`,
        unlike: [
          {
            name: "skill-porting",
            how: t(
              "这个连同要求、记忆和钩子搬来整个 Agent，并新建一个。",
              "This one brings a whole Agent, with its instructions, memory and hooks, and makes a new one.",
            ),
          },
        ],
      },
      {
        id: `${SKILLS}/rsi-workbench/benchmark-design`,
        unlike: [
          {
            name: "agent-optimization",
            how: t(
              "先出题，再改进：这个只动题目，从不改 Agent。",
              "Tasks first, then improvement: this one changes the tasks and never the Agent.",
            ),
          },
        ],
      },
      {
        id: `${SKILLS}/rsi-workbench/agent-evaluation`,
        unlike: [
          {
            name: "benchmark-design",
            how: t(
              "一般不用你来叫：出题和优化时，由它们分派去做一题、打一次分。",
              "You rarely call it yourself. The other two hand it one task at a time to run and score.",
            ),
          },
        ],
      },
      { id: `${SKILLS}/default-rsi-toolkit/agent-optimization` },
      { id: `${SKILLS}/model-development/llamafactory` },
      {
        id: `${SKILLS}/model-development/ollama`,
        unlike: [
          {
            name: "vllm",
            how: t(
              "自己电脑上用选 Ollama，GPU 服务器上给很多人用选 vLLM。",
              "Ollama for your own computer, vLLM for a GPU server that many people use.",
            ),
          },
        ],
      },
      { id: `${SKILLS}/model-development/vllm` },
      {
        id: `${SKILLS}/penguin-testing-electron/penguin-testing-electron`,
        unlike: [
          {
            name: "penguin-plugin",
            how: t(
              "平时的检查在 penguin-plugin 里；只有要确认桌面端里的表现时才用这个。",
              "The usual checks are in penguin-plugin. This one is for how a plugin behaves in the desktop app.",
            ),
          },
        ],
      },
    ],
  },
];
