import type { MapNodeInput, Text } from "../src/types";

/**
 * The Skills: a place for each one the repository holds or the product ships. A `SKILL.md` says what
 * a Skill does to the Agent that reads it; these lines say it to a person who has to choose.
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
    ".agents/penguin-harness-setup",
    t("搭建开发环境", "set up for development"),
    t(
      "从克隆仓库到能运行、能测试，再走通第一次改动。",
      "From a clone to a copy that runs and passes its tests, then a first change.",
    ),
  ),
  skill(
    ".agents/penguin-harness-dev",
    t("改代码的总规则", "rules for any change"),
    t(
      "改代码前先读，拿不准怎么取舍也看它。",
      "Read it before you change code, or to choose between ways.",
    ),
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
