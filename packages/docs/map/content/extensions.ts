import type { CodeRef, MapNodeInput, Text } from "../src/types";
import { skillPlaces } from "./skills";

/** Extensions: how an ability gets in without a change to the core. */

const t = (zh: string, en: string): Text => ({ zh, en });

const at = (path: string, zh: string, en: string, symbol?: string): CodeRef => ({
  path,
  role: t(zh, en),
  ...(symbol ? { symbol } : {}),
});

type Rest = Partial<Extract<MapNodeInput, { source?: undefined }>>;

const group = (id: string, title: Text, line: Text, rest: Rest = {}): MapNodeInput => ({
  id: `extensions/${id}`,
  parent: "extensions",
  kind: "group",
  title,
  line,
  status: "shipped",
  weight: 1,
  ...rest,
});

/** `id` is `<group>/<part>`; the group is its parent. */
const part = (id: string, title: Text, line: Text, rest: Rest = {}): MapNodeInput => ({
  id: `extensions/${id}`,
  parent: `extensions/${id.slice(0, id.indexOf("/"))}`,
  kind: "part",
  title,
  line,
  status: "shipped",
  weight: 2,
  ...rest,
});

/** What the tree writes behind each name. */
const NOTES: Record<string, Text> = {
  goal: t("做到目标达成为止", "goes on until it is met"),
  plan: t("先谈方案再动手", "agrees on a plan first"),
  a2ui: t("回答里画表单和图表", "forms, charts in answers"),
  "trace-lookup": t("找回压缩掉的细节", "finds compacted details"),
  "agent-development": t("开发 Agent 和应用", "builds Agents and apps"),
  "skill-porting": t("搬来别家的插件", "ports from other tools"),
  "rsi-workbench": t("给 Agent 出题打分", "tests and scores Agents"),
  "default-rsi-toolkit": t("照分数改进 Agent", "improves an Agent"),
  "continual-learning": t("做完总结进 Skill", "turns work into Skills"),
  "agent-company": t("公司里各岗位的做法", "each role in a company"),
  "multimodal-tools": t("图片、语音、搜索", "images, speech, search"),
  "browser-automation": t("操作网页", "operates web pages"),
  "computer-use": t("操作桌面应用", "operates desktop apps"),
  "sandbox-bwrap": t("Linux 沙箱", "the Linux sandbox"),
  "sandbox-seatbelt": t("macOS 沙箱", "the macOS sandbox"),
  "sandbox-wsl": t("Windows 沙箱", "the Windows sandbox"),
  "sandbox-dsh": t("各系统通用的沙箱", "a sandbox for any system"),
  "agent-state-gix": t("应用的版本，内置", "app versions, built in"),
  "agent-state-gitcl": t("应用的版本，用 Git", "app versions, your Git"),
  "task-manager": t("正在运行什么", "what is running"),
  storage: t("磁盘用在哪里", "where the disk went"),
  backup: t("备份与搬家", "backup and move"),
  "software-development": t("工程与网页设计", "engineering, web design"),
  "data-analysis": t("分析数据", "analyses data"),
  "model-development": t("微调和部署模型", "tunes and serves models"),
  "use-bento-slides": t("做幻灯片", "makes slides"),
  "use-firecrawl": t("用 Firecrawl 读网页", "reads the web, Firecrawl"),
  "penguin-support": t("回答产品问题", "answers about Penguin"),
  onboarding: t("首次安装引导", "first-launch setup"),
  "penguin-testing-electron": t("在桌面端里测插件", "tests on the desktop"),
};

/** A plugin of this repository. Every id is under `plugins/`, whichever group shows it. */
const plugin = (name: string, title: Text, line: Text, rest: Rest = {}): MapNodeInput => ({
  id: `extensions/plugins/${name}`,
  parent: "extensions/plugins",
  source: `plugin:${name}`,
  title,
  line,
  note: NOTES[name],
  weight: 2,
  ...rest,
});

const more = (name: string, title: Text, line: Text): MapNodeInput =>
  plugin(name, title, line, { parent: "extensions/more-plugins", weight: 3 });

const doc = (page: string, zh: string, en: string) => ({
  label: t(zh, en),
  href: `/docs/${page}/`,
});

export const nodes: MapNodeInput[] = [
  {
    id: "extensions",
    parent: null,
    kind: "region",
    title: t("扩展", "Extensions"),
    line: t("不改核心代码，也能加上新能力。", "New abilities, without touching the core."),
    status: "shipped",
    weight: 1,
    stat: { label: t("个插件", "plugins"), from: "count:plugins" },
  },

  group(
    "anatomy",
    t("插件里有什么", "What is in a plugin"),
    t("一个 npm 包，装着下面的一样或几样。", "One npm package that carries one or more of these."),
    {
      more: t(
        "插件在入口文件里写明自己带了什么，构建时生成一张表。服务器读这张表就知道里面有什么，不用先运行插件的代码。",
        "A plugin declares what it carries in its entry file, and the build turns that into a table. The server learns what is inside from the table, without running the plugin's code.",
      ),
      code: [
        at(
          "packages/core/src/plugin/contributions.ts",
          "能装进 Agent 的几类内容",
          "What a plugin can put into an Agent",
          "LIBRARY_SLOTS",
        ),
        at(
          "library/toolchain/src/penguin-kit.ts",
          "构建并生成这张表",
          "Builds the package and its table",
        ),
      ],
      links: [
        doc("plugins", "插件格式", "The plugin format"),
        doc("skills", "Skill 与插件", "Skills and plugins"),
      ],
    },
  ),
  part(
    "anatomy/skills",
    t("Skill", "Skills"),
    t(
      "一份写给 Agent 的做事方法，用到时才读。",
      "Know-how written for an Agent, read only when it is needed.",
    ),
    {
      more: t(
        "Skill 是一个带 SKILL.md 的文件夹。平时提示词里只有名字和一句说明，需要时 Agent 再打开全文。",
        "A Skill is a folder with a SKILL.md. The prompt carries its name and one sentence; the Agent opens the rest when a task calls for it.",
      ),
      code: [
        at(
          "packages/core/src/plugin/skill-frontmatter.ts",
          "读取 SKILL.md 的开头",
          "Reads the head of a SKILL.md",
        ),
      ],
    },
  ),
  part(
    "anatomy/hooks",
    t("钩子", "Hooks"),
    t(
      "在提交、调用工具和 Task 结束时运行脚本。",
      "Scripts that run on a prompt, before a tool, and at a Task's end.",
    ),
    {
      more: t(
        "提交时可以补充要求，调用工具前可以否决，Task 结束时可以要求继续。目标模式就是一个结束时的钩子。",
        "On a prompt it can add instructions, before a tool it can say no, and at the end it can ask for another round. Goal mode is a hook of the last kind.",
      ),
      code: [
        at(
          "packages/core/src/hooks/script-hook.ts",
          "运行脚本并读取答复",
          "Runs the script and reads its answer",
        ),
      ],
      links: [doc("agent-loop", "钩子的时机", "When hooks run")],
    },
  ),
  part(
    "anatomy/mcp-servers",
    t("MCP 服务", "MCP servers"),
    t("把外部工具接进 Agent。", "Brings tools from outside into an Agent."),
    {
      code: [at("packages/core/src/environment/mcp", "连接它们", "Connects them")],
    },
  ),
  part(
    "anatomy/workbenches",
    t("工作台", "Workbenches"),
    t(
      "带界面和数据的小应用，与 Agent 共用文件。",
      "A small app with a page and data the Agent can work on too.",
    ),
    {
      code: [
        at(
          "library/workbench/src/service.ts",
          "加载和更新",
          "Loads and updates them",
          "WorkbenchService",
        ),
      ],
      links: [doc("skills", "工作台插件", "Workbench plugins")],
    },
  ),
  part(
    "anatomy/server-modules",
    t("服务器模块", "Server modules"),
    t(
      "给服务器加接口、设置项或沙箱后端。",
      "Adds routes, settings or a sandbox backend to the server.",
    ),
    {
      more: t(
        "插件和服务器自己的模块接在同一棵树上，用同样的方式声明需要什么。插件也能带来自己的页面和命令。随产品一起构建的插件，还能把界面直接编进 Web App。",
        "A plugin joins the same tree as the server's own modules and names what it needs in the same way. It can bring a page and a command of its own. A plugin that is built with the product can also put its interface straight into the Web App.",
      ),
      code: [at("packages/server/src/platform.ts", "插件接入的模块树", "The tree a plugin joins")],
      links: [doc("plugins", "服务器模块能用什么", "What a server module reaches")],
    },
  ),

  group(
    "delivery",
    t("怎样装上", "How it gets installed"),
    t(
      "从公开索引，到服务器，再到某个 Agent。",
      "From the public index, to the server, to one Agent.",
    ),
  ),
  part(
    "delivery/index",
    t("插件索引", "The index"),
    t(
      "每条都锁定版本和校验值，由人提交审核。",
      "Every entry pins a version and a checksum, added by review.",
    ),
    {
      more: t(
        "索引只负责让人找到插件，安装包仍从 npm 或 GitHub 下载。没有收录的插件也能装：填 npm 名字、上传压缩包，或链接一个本地文件夹。",
        "The index helps people find a plugin; the package itself still comes from npm or GitHub. An unlisted one installs as well, by npm name, from a zip, or linked from a local folder.",
      ),
      code: [
        at(
          "packages/core/src/plugin/index-document.ts",
          "索引的格式和地址",
          "The index's format and address",
          "NIGHTLY_INDEX_URL",
        ),
        at(
          "library/plugin/src/registry.ts",
          "合并内置与公开的索引",
          "Merges the built-in and the public index",
        ),
      ],
      links: [
        {
          label: t("索引仓库", "Index repository"),
          href: "https://github.com/Prism-Shadow/penguin-harness-plugins",
        },
      ],
    },
  ),
  part(
    "delivery/mirrors",
    t("镜像", "Mirrors"),
    t(
      "原站慢就换镜像，内容必须对得上校验值。",
      "A slow source gets a mirror; the bytes must match the checksum.",
    ),
    {
      code: [
        at(
          "library/plugin/src/mirror-settings.ts",
          "内置的镜像规则",
          "The built-in mirrors",
          "MIRROR_RULES",
        ),
        at(
          "library/plugin/src/install.ts",
          "比对下载内容的校验值",
          "Compares the checksum of what was downloaded",
          "sameDigest",
        ),
      ],
    },
  ),
  part(
    "delivery/offline",
    t("离线安装", "Without a network"),
    t("内置插件都在本机，断网也能装。", "Built-in plugins are already on your machine."),
    {
      code: [
        at(
          "library/plugin/src/offline-archives.ts",
          "随产品带来的安装包",
          "Packages carried with the product",
        ),
      ],
    },
  ),
  part(
    "delivery/on-the-server",
    t("服务器上的一份", "The server's copy"),
    t(
      "插件包先放到服务器，管理员装的都在这里。",
      "The package first lands on the server, where an admin puts it.",
    ),
    {
      code: [
        at(
          "library/plugin/src/install.ts",
          "下载并放好",
          "Downloads it and puts it in place",
          "pluginsPrefix",
        ),
        at("library/plugin/src/loader.ts", "找到并检查插件", "Finds and checks plugins"),
      ],
    },
  ),
  part(
    "delivery/on-the-agent",
    t("Agent 里的一份", "The Agent's copy"),
    t(
      "Skill 和钩子复制进 Agent，各改各的。",
      "Skills and hooks are copied in, so each Agent has its own.",
    ),
    {
      more: t(
        "复制的好处是：Agent 可以改自己的那一份，自我改进也只影响它自己。代价是插件更新后，要在每个 Agent 上点一次更新。",
        "Because it is a copy, an Agent can change its own, and self-improvement touches nobody else. The price is that a plugin's new version is applied Agent by Agent.",
      ),
      code: [
        at("packages/core/src/state/paths.ts", "Skill 放在哪里", "Where Skills go", "skillsDir"),
        at("packages/core/src/state/paths.ts", "钩子放在哪里", "Where hooks go", "hooksDir"),
      ],
    },
  ),

  group(
    "plugins",
    t("核心插件", "Core plugins"),
    t(
      "你每天用到的功能，有不少本身就是插件。",
      "Many of the features you use every day are plugins.",
    ),
    {
      note: t("见「Skill」", "see Skill"),
      links: [doc("plugins", "随产品附带的插件", "Plugins that come with it")],
    },
  ),
  plugin(
    "goal",
    t("目标模式", "Goal mode"),
    t(
      "没做完就再来一轮，直到达成或用完预算。",
      "Another round until the goal is met or the budget is spent.",
    ),
  ),
  plugin(
    "plan",
    t("计划模式", "Plan mode"),
    t(
      "先问清楚，再把方案写成文件，然后动手。",
      "Asks first, writes the plan to a file, then starts.",
    ),
  ),
  plugin(
    "browser-automation",
    t("浏览器操作", "Browser Automation"),
    t(
      "内置浏览器和你自己的 Chrome，都由它驱动。",
      "Drives the built-in browser and your own Chrome.",
    ),
  ),
  plugin(
    "computer-use",
    t("电脑操作", "Computer Use"),
    t("读取界面结构来操作桌面应用。", "Operates desktop apps by reading their structure."),
  ),
  plugin(
    "multimodal-tools",
    t("多模态工具", "Multimodal tools"),
    t(
      "看图、画图、语音、视频和联网搜索。",
      "Reads images; makes images, speech and video; searches the web.",
    ),
  ),
  plugin(
    "agent-development",
    t("Agent 开发", "Agent Development"),
    t("教 Agent 创建和配置别的 Agent 和应用。", "Teaches an Agent to build other Agents and apps."),
  ),
  plugin(
    "software-development",
    t("软件开发", "Software Development"),
    t("工程实践和网页设计的做法。", "Working methods for engineering and for web design."),
  ),
  plugin(
    "rsi-workbench",
    t("自进化工作台", "Self-Evolution Workbench"),
    t(
      "出题、打分、优化，看分数怎样变化。",
      "Write the tasks, score an Agent, improve it, watch the score.",
    ),
    {
      more: t(
        "代码在单独的仓库里，随产品预装。优化方法也是插件，可以换：默认的一种之外，市场上还有几种来自论文的算法。",
        "Its code is in a repository of its own and it comes preinstalled. The method that does the improving is a plugin too: besides the default there are several taken from published papers.",
      ),
      links: [doc("self-evolution-workbench", "自进化工作台", "Self-Evolution Workbench")],
    },
  ),
  plugin(
    "default-rsi-toolkit",
    t("默认优化方法", "Default RSI Toolkit"),
    t(
      "根据分数和记录修改 Agent，变好才留下。",
      "Changes an Agent from its scores and Traces, and keeps what helps.",
    ),
  ),
  plugin(
    "task-manager",
    t("任务管理器", "Task Manager"),
    t("正在运行的对话和进程。", "The Sessions and processes running now."),
  ),
  plugin(
    "storage",
    t("存储", "Storage"),
    t("空间用在哪里，哪些能清理。", "Where the disk space went and what can go."),
  ),
  plugin(
    "backup",
    t("备份", "Backup"),
    t("保存一份，或搬到另一台服务器。", "Keeps a copy, or moves it to another server."),
  ),

  group(
    "more-plugins",
    t("其他内置插件", "More built-in plugins"),
    t(
      "按需要用，多数时候不会注意到。",
      "There when you need them, unnoticed the rest of the time.",
    ),
  ),
  more(
    "a2ui",
    t("A2UI", "A2UI"),
    t("教 Agent 什么时候画、画什么。", "Teaches an Agent when to draw, and what."),
  ),
  more(
    "skill-porting",
    t("外部插件移植", "External Plugin Porting"),
    t(
      "把别的编程工具的插件和 Agent 搬过来。",
      "Brings plugins and Agents over from other coding tools.",
    ),
  ),
  more(
    "continual-learning",
    t("持续学习", "Continual Learning"),
    t(
      "长任务结束后，把经验写进自己的 Skill。",
      "After a long Task, writes what it learned into its Skills.",
    ),
  ),
  more(
    "use-firecrawl",
    t("Firecrawl", "Firecrawl"),
    t("用 Firecrawl 搜索和抓取网页。", "Searches and reads the web through Firecrawl."),
  ),
  more(
    "agent-company",
    t("Agent 公司", "Agent Company"),
    t("公司模式里各个岗位的工作方法。", "How each role in Company mode does its work."),
  ),
  more(
    "data-analysis",
    t("数据分析", "Data Analysis"),
    t("先核对数据含义，再交付结果。", "Checks what the data means before handing over a result."),
  ),
  more(
    "model-development",
    t("模型开发", "Model Development"),
    t("在本地微调、运行和部署模型。", "Fine-tunes, runs and serves models on your own machine."),
  ),
  more(
    "trace-lookup",
    t("Trace 查找", "Trace Lookup"),
    t("让 Agent 找回被压缩掉的细节。", "Lets an Agent find a detail that was compacted away."),
  ),
  more(
    "use-bento-slides",
    t("Bento 幻灯片", "Bento Slides"),
    t("和 Agent 一起改同一份幻灯片。", "You and an Agent edit the same slides."),
  ),
  more(
    "penguin-support",
    t("产品问答", "PenguinHarness Q&A"),
    t("回答产品问题，并给出处。", "Answers questions about the product and names its sources."),
  ),
  more(
    "onboarding",
    t("首次安装引导", "Onboarding"),
    t(
      "在精简核心首次启动时拉取发行清单并安装完整包。",
      "Fetches the release manifest and installs full packages on minimal-core launch.",
    ),
  ),
  more(
    "sandbox-bwrap",
    t("Linux 沙箱", "Linux sandbox"),
    t("限制写入、断网、隐藏路径。", "Limits writes, cuts the network, hides paths."),
  ),
  more(
    "sandbox-seatbelt",
    t("macOS 沙箱", "macOS sandbox"),
    t("限制写入、断网、隐藏路径。", "Limits writes, cuts the network, hides paths."),
  ),
  more(
    "sandbox-wsl",
    t("Windows 沙箱", "Windows sandbox"),
    t("命令在受限的 Linux 子系统里运行。", "Runs commands inside a confined WSL2 system."),
  ),
  more(
    "sandbox-dsh",
    t("通用沙箱", "Portable sandbox"),
    t("各个系统都能用，只限制写入。", "Works on every system and limits writes only."),
  ),
  more(
    "agent-state-gix",
    t("版本记录（内置）", "Version history, built in"),
    t("给工作台记录版本，不需要安装 Git。", "Records workbench versions with no Git installed."),
  ),
  more(
    "agent-state-gitcl",
    t("版本记录（本机 Git）", "Version history, your Git"),
    t("做同一件事，改用本机的 git 命令。", "The same job, done by the git command on the machine."),
  ),
  more(
    "penguin-testing-electron",
    t("桌面端测试", "Desktop testing"),
    t(
      "开发者用来在真实桌面端里测试插件。",
      "For developers: tests a plugin inside a real desktop app.",
    ),
  ),

  ...skillPlaces,
];
