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
    ".agents/design-principles",
    t("取舍时依据什么", "what decides"),
    t("拿不准怎么取舍时，按它做决定。", "Says what decides when there is more than one way."),
  ),
  skill(
    ".agents/project-goals",
    t("怎样算做好了", "what success is"),
    t("项目、场景和每个组件怎样算成功。", "What success is: overall, by scenario, by component."),
  ),
  skill(
    ".agents/empirical-research",
    t("新想法先试再定", "tries ideas first"),
    t("用小实验判断一个想法要不要留。", "A small experiment decides whether an idea stays."),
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

const file = (repository: string, path: string) =>
  `https://github.com/Prism-Shadow/${repository}/blob/main/${path}/SKILL.md`;

type Row = GuideInput["skills"][number];
type Unlike = NonNullable<Row["unlike"]>[number];

/** What tells a Skill from `name`, in one short sentence. */
const unlike = (name: string, zh: string, en: string): Unlike => ({ name, how: t(zh, en) });

const row = (skill: Pick<Row, "id" | "name" | "href">, use: Text, others: Unlike[]): Row => ({
  ...skill,
  use,
  ...(others.length > 0 && { unlike: others }),
});

/** A Skill in this repository's `.agents/skills`. */
const here = (name: string, use: Text, ...others: Unlike[]): Row =>
  row({ id: `libraries/folders/agents/${name}` }, use, others);

/** A Skill of a plugin that ships with the product, `<plugin>/<name>`. */
const ships = (path: string, use: Text, ...others: Unlike[]): Row =>
  row({ id: `extensions/skills/${path}` }, use, others);

/** A Skill that lives in another repository and does not ship. */
const elsewhere = (repository: string, path: string, use: Text, ...others: Unlike[]): Row =>
  row({ name: path.slice(path.lastIndexOf("/") + 1), href: file(repository, path) }, use, others);

/**
 * Every Skill once, as the task a person would name: `use` goes on from 「我想……」 and "I want to …",
 * so it has no full stop.
 */
export const guide: GuideInput[] = [
  {
    reader: t("改进 PenguinHarness", "Improve PenguinHarness"),
    skills: [
      elsewhere(
        "penguin-harness",
        ".agents/skills/penguin-harness-setup",
        t("第一次下载代码，在自己电脑上跑起来", "get the code and run it on my computer"),
        unlike(
          "penguin-harness-manual-test",
          "这个只用一次；之后想亲手试改动，用 manual-test。",
          "This one is for once. After that, manual-test starts it to try a change.",
        ),
      ),
      here(
        "penguin-harness-dev",
        t("改代码：修问题或加功能", "change the code: fix a bug or add something"),
        unlike(
          "software-engineering",
          "这个讲本仓库的规则；那个适合任何别的代码。",
          "This one holds the rules of this repository. That one is for any other code.",
        ),
      ),
      here(
        "design-principles",
        t("几种做法里选一种", "choose between several ways of doing it"),
        unlike(
          "project-goals",
          "这个说怎么取舍；那个说做成什么样算好。",
          "This one says what decides. That one says what a good result is.",
        ),
      ),
      here("project-goals", t("知道做成什么样算好", "know what counts as a good result")),
      here(
        "empirical-research",
        t("判断一个新想法值不值得做", "find out whether an idea is worth it"),
      ),
      here(
        "penguin-harness-frontend",
        t("改界面：页面、按钮和官网", "change the interface: pages, buttons, the website"),
        unlike(
          "penguin-harness-dev",
          "改界面时两个都读：dev 讲流程，这个讲外观。",
          "Read both for the interface: dev for the process, this one for the looks.",
        ),
        unlike(
          "web-design",
          "那个用来做你自己的网页，这个只管产品的界面。",
          "That one is for pages of your own. This one is for the product.",
        ),
      ),
      here(
        "penguin-harness-manual-test",
        t("打开改过的版本，亲手点一点", "open my version and click through it"),
        unlike(
          "penguin-harness-dev",
          "自动测试的做法在 dev 里，这个用来亲手试和截图。",
          "Automated tests are in dev. This one is for trying it by hand and taking pictures.",
        ),
      ),
      here(
        "penguin-harness-writing",
        t("写文档、博客和改动介绍", "write docs, blog posts and pull requests"),
        unlike(
          "artspec-changelog",
          "这个讲怎样写得好懂；changelog 有自己的格式，看那个。",
          "This one is about clear writing. A change note has a form of its own, in that one.",
        ),
      ),
      here(
        "artspec-changelog",
        t("记下这次改了什么（changelog）", "note what changed, in the changelog"),
      ),
      here(
        "artspec-rfcs",
        t("先写一份设计，再动手做大的改动", "write a design before a large change"),
      ),
      elsewhere(
        APPS,
        ".agents/skills/penguin-harness-apps-dev",
        t(
          "给官方应用仓库加一个应用，或改进一个",
          "add or improve an app in the official collection",
        ),
        unlike(
          "penguin-plugin",
          "应用怎么写看那个；放进官方仓库要守的规则看这个。",
          "That one says how to write an app, this one what the collection asks of it.",
        ),
      ),
      elsewhere(
        "penguin-harness-plugins",
        "skills/penguin-plugin-index",
        t(
          "把做好的插件上架，让别人能安装",
          "list my finished plugin so that others can install it",
        ),
        unlike(
          "penguin-plugin",
          "先用那个做好插件，再用这个上架。",
          "Make the plugin with that one first, then list it with this one.",
        ),
      ),
      elsewhere(
        RSI,
        ".agents/skills/penguin-harness-rsi-dev",
        t(
          "改进「自进化工作台」，或加一种改进方法",
          "work on the Self-Evolution Workbench or its methods",
        ),
        unlike(
          "agent-optimization",
          "那个用现成的方法改进 Agent，这个改方法本身。",
          "That one improves an Agent with a method. This one works on the methods.",
        ),
      ),
      elsewhere(
        "model-message-stream-protocol",
        ".agents/skills/mmsp-dev",
        t("让 PenguinHarness 能接上一个新模型", "make a new model work with PenguinHarness"),
        unlike(
          "unified-llm-api",
          "这个开发连接模型的库 MMSP，那个在你的代码里使用它。",
          "This one works on MMSP, the library that reaches models. That one uses it in your code.",
        ),
      ),
    ],
  },
  {
    reader: t("让 Agent 替我做事", "Get things done"),
    skills: [
      ships(
        "multimodal-tools/multimodal-tools",
        t(
          "搜索网页，画图，处理语音和视频",
          "search the web, make images, work with speech and video",
        ),
        unlike(
          "deep-research",
          "搜一两次就有答案的用这个，要写成报告的用那个。",
          "This one answers with a search or two. That one writes a report.",
        ),
      ),
      ships(
        "multimodal-tools/deep-research",
        t("查很多资料，写一份带出处的报告", "get a report that reads many sources and cites them"),
      ),
      ships(
        "browser-automation/browser-automation",
        t("让 AI 替我操作网站", "have the AI work on a website for me"),
        unlike(
          "multimodal-tools",
          "只查资料用那个；要登录、点击和填表用这个。",
          "To look something up, take that one. To sign in, click and fill in forms, this one.",
        ),
        unlike(
          "computer-use",
          "网站用这个，电脑上的程序用那个。",
          "This one for websites, that one for programs on the computer.",
        ),
      ),
      ships(
        "computer-use/computer-use",
        t("让 AI 替我操作电脑上的程序", "have the AI work a program on my computer"),
      ),
      ships(
        "use-bento-slides/bento-slides",
        t("做一份幻灯片，和 AI 一起改", "make slides and edit them together with the AI"),
      ),
      ships(
        "data-analysis/data-analysis",
        t("分析一份数据，得出结论", "analyse data and get the findings"),
      ),
      ships(
        "software-development/software-engineering",
        t("在我的代码里修问题、加功能", "fix or extend code of my own"),
      ),
      ships(
        "software-development/web-design",
        t("设计并做出一个网页", "design and build a web page"),
        unlike(
          "penguin-plugin",
          "这个管好不好看；要在 PenguinHarness 里打开的应用，用那个来做。",
          "This one is about looks. An app that opens inside PenguinHarness is built with that one.",
        ),
      ),
      ships(
        "a2ui/a2ui",
        t("让回答里有选项、表单和图表", "get choices, forms and charts in the answers"),
      ),
      ships(
        "use-firecrawl/firecrawl",
        t("用我的 Firecrawl 账号抓取网页", "read web pages with my Firecrawl account"),
        unlike(
          "multimodal-tools",
          "没有 Firecrawl 账号就用那个，它用已接入的模型搜索。",
          "Without a Firecrawl account take that one. It searches with the models you connected.",
        ),
      ),
      ships(
        "trace-lookup/trace-lookup",
        t("找回很长的对话里前面的细节", "find a detail from early in a very long chat"),
      ),
      ships(
        "penguin-support/penguin-support",
        t("问 PenguinHarness 怎么用", "ask how something in PenguinHarness works"),
      ),
      ships(
        "agent-development/penguin-config",
        t(
          "让 AI 帮我接入模型、换默认模型",
          "have the AI connect a model or change the default one",
        ),
      ),
      ships(
        "agent-development/penguin-orchestration",
        t("让一个 Agent 去指挥别的 Agent", "let one Agent direct others"),
        unlike(
          "penguin-config",
          "派活和查费用用这个，设置模型和密钥用那个。",
          "This one hands out work and reads costs. That one sets models and keys.",
        ),
      ),
      ships(
        "task-manager/task-manager",
        t("看看是什么让电脑变慢", "see what is slowing the computer down"),
        unlike(
          "storage",
          "这个看正在运行的程序，那个看硬盘空间。",
          "This one is about programs that are running, that one about disk space.",
        ),
      ),
      ships(
        "storage/storage",
        t("看看硬盘被什么占用，清出空间", "see what fills the disk and free some space"),
      ),
      ships(
        "agent-company/company-setup",
        t("建一个由 AI 员工组成的公司", "set up a company of AI employees"),
        unlike(
          "company-ceo",
          "这个只负责建立；建好以后由 CEO 招人和派活。",
          "This one founds the company. After that the CEO hires and hands out work.",
        ),
      ),
      ships(
        "agent-company/company-ceo",
        t("让 AI 当 CEO：定计划、招人、验收", "have an AI as CEO: plan, hire and accept work"),
      ),
      ships(
        "agent-company/company-hr",
        t("让 AI 管人事：招聘、考核、改进员工", "have an AI hire, review and improve employees"),
      ),
      ships(
        "agent-company/company-finance",
        t("让 AI 管财务：分预算、看花费", "have an AI set budgets and watch the spending"),
      ),
      ships(
        "agent-company/company-research",
        t("让 AI 员工做实验、写论文", "have AI employees run experiments and write papers"),
        unlike(
          "deep-research",
          "这个自己做实验，那个只汇总已有的资料。",
          "This one runs experiments. That one sums up what others have written.",
        ),
      ),
      ships(
        "agent-company/company-mirror",
        t("给每位真实同事配一个 AI 分身", "give each real colleague an AI twin"),
        unlike(
          "company-employee",
          "分身替真人收发消息，不排日程，也不开工单。",
          "A twin passes messages for its person, with no calendar and no tickets.",
        ),
      ),
      ships(
        "agent-company/company-employee",
        t("让所有 AI 员工按同一套规则工作", "have every AI employee follow the same rules"),
        unlike(
          "company-ceo",
          "人人都有这个；CEO、人事和财务再加各自的那一个。",
          "Everybody has this one. The CEO, HR and finance each get one more.",
        ),
      ),
    ],
  },
  {
    reader: t("让 Agent 做出新东西", "Build something new"),
    skills: [
      ships(
        "agent-development/agent-initialization",
        t("用一段描述做一个新的 AI 助手", "make a new AI assistant from a description"),
        unlike(
          "agent-optimization",
          "这个写出第一版，那个照着分数继续改进。",
          "This one writes the first version. That one improves it by its scores.",
        ),
        unlike(
          "penguin-orchestration",
          "这个做出新的 Agent，那个指挥已有的。",
          "This one makes a new Agent. That one directs the ones you have.",
        ),
      ),
      ships(
        "agent-development/penguin-plugin",
        t("做一个应用或插件", "make an app or a plugin"),
        unlike(
          "plugin-porting",
          "从头做用这个；别的工具里已有的插件用那个改写。",
          "This one starts from nothing, that one from a plugin of another tool.",
        ),
        unlike(
          "penguin-sdk",
          "在 PenguinHarness 里打开的用这个，独立的程序用那个。",
          "This one for apps inside PenguinHarness, that one for programs of their own.",
        ),
      ),
      ships(
        "rsi-workbench/benchmark-design",
        t("出一套题，看看我的助手有多好", "write test tasks and see how good my assistant is"),
        unlike(
          "agent-optimization",
          "先用这个出题，再用那个改进；这个从不改 Agent。",
          "Tasks first with this one, then improve with that one. This one never edits the Agent.",
        ),
      ),
      ships(
        "default-rsi-toolkit/agent-optimization",
        t("让我的助手照着分数越改越好", "improve my assistant by its scores"),
      ),
      ships(
        "rsi-workbench/agent-evaluation",
        t("让助手做一道题，打一次分", "have an assistant do one task and score it"),
        unlike(
          "benchmark-design",
          "一般不用自己叫它：出题和改进时，会自动用到。",
          "You rarely call it yourself. Writing tasks and improving both use it.",
        ),
      ),
      ships(
        "skill-porting/agent-porting",
        t(
          "把 Claude Code 等工具里的助手搬过来",
          "move an assistant over from Claude Code or another tool",
        ),
        unlike(
          "skill-porting",
          "这个搬来整个助手，连同要求和记忆；那个只搬几个 Skill。",
          "This one moves the whole assistant with its memory, that one only some Skills.",
        ),
      ),
      ships(
        "skill-porting/skill-porting",
        t("把网上找到的 Skill 装给我的 Agent", "install a Skill I found elsewhere"),
        unlike(
          "plugin-porting",
          "这个给一个 Agent 装几个 Skill；那个把整个插件装到服务器。",
          "This one gives Skills to one Agent. That one puts a whole plugin on the server.",
        ),
      ),
      ships(
        "skill-porting/plugin-porting",
        t("把给别的工具写的插件拿来用", "use a plugin written for another tool"),
      ),
      ships(
        "agent-development/penguin-sdk",
        t("在我自己的程序里用上 Agent", "use an Agent in a program of my own"),
        unlike(
          "unified-llm-api",
          "这个带工具、文件和多步工作；只要模型的回答，用那个。",
          "This one brings tools, files and longer work. That one brings only a model's answer.",
        ),
      ),
      ships(
        "agent-development/unified-llm-api",
        t("在我自己的程序里调用各家模型", "call models of many companies from my own program"),
      ),
      ships(
        "model-development/llamafactory",
        t("用自己的数据训练一个模型", "train a model on my own data"),
      ),
      ships(
        "model-development/ollama",
        t("在自己的电脑上跑一个模型", "run a model on my own computer"),
        unlike(
          "vllm",
          "自己用选这个；在服务器上给很多人用，选那个。",
          "This one for yourself, that one for a server many people use.",
        ),
      ),
      ships(
        "model-development/vllm",
        t("在服务器上部署模型，给很多人用", "serve a model to many people from a server"),
      ),
      ships(
        "penguin-testing-electron/penguin-testing-electron",
        t("在真实的桌面应用里测试插件", "test a plugin inside the real desktop app"),
        unlike(
          "penguin-plugin",
          "平时的检查那个里就有；要看桌面应用里的表现才用这个。",
          "The usual checks are in that one. This one shows how it behaves in the desktop app.",
        ),
      ),
    ],
  },
];
