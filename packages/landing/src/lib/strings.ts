/**
 * Landing copy (bilingual): this file holds the Chinese dictionary `zh` and the runtime
 * active dictionary `S`; the English dictionary lives in strings-en.ts (constrained to
 * the same shape by the `Strings` type). Locale switching is handled by the shared
 * SiteLocaleProvider (app.tsx), which calls `setActiveStrings`, and SiteLocaleScope remounts
 * the tree keyed by locale — keep `S.x` reads inside components. English marketing copy uses lowercase `agent`; preserve the
 * established casing of Workspace, Token, Task, Skill, Trace, and other product terms.
 */
export const zh = {
  siteName: "PenguinHarness",
  backToTop: "回到顶部",

  announcement: {
    label: "公告",
    prev: "上一条公告",
    next: "下一条公告",
    release0223: "PenguinHarness 0.2.23 已发布：接管 Agent 的浏览器、统一的下载面板，查看更新日志",
    penguinGo: "Penguin Go 官方 Token 包上线，Gemini 全系列模型 5 折",
  },

  nav: {
    home: "主页",
    blog: "博客",
    download: "下载",
    plugins: "插件",
    benchmarks: "评估集",
    leaderboards: "榜单",
    rfcs: "RFCs",
    map: "Harness Map",
    amsp: "AMSP",
    docs: "文档",
    gallery: "主题包",
    more: "更多",
    github: "GitHub",
    openMenu: "打开菜单",
    closeMenu: "关闭菜单",
  },

  theme: {
    label: "主题",
    light: "浅色",
    dark: "深色",
    system: "跟随系统",
  },

  lang: {
    label: "语言",
    zh: "中文",
    en: "English",
    system: "跟随系统",
  },

  hero: {
    /** Two clauses keep the emphasized phrases and punctuation in each locale's reading order. */
    positioning: {
      growthLead: "从 ",
      growth: "许愿式编程",
      separator: " ",
      reachLead: "到 ",
      reach: "许愿式调优",
    },
    /** One short line under the positioning, in plain text. */
    tagline: "Agent 应用的统一自进化底座，成本降低几十倍",
    downloadCta: "下载桌面版",
    productHuntBadge: "PenguinHarness Product Hunt 徽章",
    watcha: "观猹",
    watchaBadge: "PenguinHarness 观猹徽章",
    cliInstall: "命令行安装",
    stats: [
      { value: "跨平台部署", label: "Linux、Windows、macOS" },
      { value: "100% 开源", label: "Apache 2.0 协议" },
      { value: "首个自进化 Harness", label: "原生 Agent 自进化引擎" },
    ],
    supportedModelsLabel: "支持模型",
    supportedModelsMore: "以及更多",
    algorithmsLabel: "自进化算法",
    benchmarksLabel: "评估集",
    /** The kind each BENCHMARKS entry is shown by, keyed by its `kind`. */
    benchmarkKinds: {
      dataAnalysis: "数据分析",
      softwareEngineering: "软件工程",
      businessAutomation: "业务自动化",
      scientificResearch: "科学研究",
      terminalTasks: "终端任务",
      agentSelfEvolution: "Agent 自进化",
    },
    /** The confirmation an outside link in the catalogue rows asks before it opens. */
    externalLink: {
      title: "即将打开外部链接",
      body: "这个链接指向 PenguinHarness 之外的网站，会在新标签页中打开：",
      cancel: "取消",
      open: "继续打开",
    },
  },

  /** The quick start's OS tabs. */
  install: {
    linux: "Linux",
    macos: "macOS",
    windows: "Windows",
  },

  download: {
    title: "下载桌面端",
    recommended: "当前系统",
    platforms: {
      mac: { name: "macOS", require: "macOS 11 及以上，dmg 安装镜像（按芯片选择）" },
      windows: { name: "Windows", require: "Windows 10 及以上（x64），NSIS 安装程序" },
      linux: { name: "Linux", require: "x64，AppImage 免安装运行，或 deb 交给包管理器" },
    },
    speed: {
      title: "智能选择最快下载源",
      subtitle: "页面会先确认连通性，再在后台测速；下载按钮无需等待完整测速即可使用。",
      github: "GitHub Releases",
      githubHint: "全球源",
      oss: "OSS 国内镜像",
      ossHint: "中国大陆优化",
      testing: "测速中",
      skipped: "未测速",
      unreachable: "暂不可达",
      belowFloor: "速度过低",
      selected: "当前下载线路",
      automatic: "自动选择",
      manual: "手动选择",
    },
    statusProbing: "正在为你确认可用的下载源……",
    statusRefining: "仍在比较两个源的速度，更快的一个会自动生效。",
    statusOss: (version: string) => `已连接 OSS 国内镜像（${version}），点击即从镜像高速下载。`,
    statusGithub: "下载指向 GitHub Releases 的最新版本。",
    altGithub: "改从 GitHub 下载",
    altOss: "改用 OSS 镜像下载",
    checksums: "校验和（SHA256SUMS.desktop）",
    allReleases: "打开 GitHub 发布页",
    cliHint: "只需要命令行或浏览器里的 Web 界面？",
    cliHintLink: "参见快速开始",
  },

  copy: {
    copy: "复制",
    copied: "已复制",
  },

  /** A live frame's window bar and its stand-in (components/live-app-frame.tsx). */
  live: {
    /** The link to the same screen in the component gallery (Theme Packs), full size. */
    open: "在主题包中打开",
    loading: "正在载入实时演示…",
    playDemo: "播放演示",
    stopDemo: "停止演示",
    evolutionFrame: "一轮自进化的对话（实时演示）",
  },

  /** The self-evolution loop and its three recorded numbers (sections/self-improve.tsx). */
  selfImprove: {
    workbench: {
      title: "自进化工作台",
      agents: "Agent",
      stages: ["评估", "改进", "复测", "下一轮"],
      activeStages: ["评估中", "改进中", "复测中", "下一轮"],
      tasks: [
        { name: "医保审核", task: "对照医保条款与申报材料" },
        { name: "服务工单处理", task: "核实并处理待办工单" },
        { name: "财务管控", task: "核对账目与结账数据" },
        { name: "法院书记员业务", task: "核对立案材料，整理归档信息" },
      ],
    },
    toolkit:
      "RSI 工具包改的是 Agent 的 Harness，也就是它的提示词和 Skill，模型保持不动，每一处改动都在 Benchmark 上度量效果。",
    evaluate: "评估",
    optimize: "优化",
    title: "内置多 Agent 自进化工作台",
    subtitle:
      "Optimizer 并行派发多个 Evaluator 逐题打分，再改写被测 Agent 的提示词与 Skill，分数更高才保留。",
    nodeOptimizer: "Optimizer",
    nodeEvaluator: "Evaluator × N",
    nodeTarget: "被测 Agent",
    edgeSpawn: "并行派发",
    edgeFeedback: "分数与 Trace",
    edgeBench: "逐题运行并打分",
    edgeImprove: "修改 AGENTS.md、Skill 或配置",
    noteOld: "修改前先保存快照",
    noteNew: "只有分数更高才保留",
    /** Index-aligned with TRENDS in sections/self-improve.tsx. */
    sampleTrends: "进化趋势",
    trends: [
      { label: "准确率", hint: "满分 100" },
      { label: "成本", hint: "每次运行" },
      { label: "耗时", hint: "每次运行" },
    ],
    diagramLabel:
      "一轮自进化：Optimizer 运行 agent-optimization，并派发运行 agent-evaluation 的 Evaluator 子 Agent。它们在每个 Benchmark 题目上运行被测 Agent 并打分。Optimizer 根据分数和 Trace 把版本 N 修改为版本 N+1。只有分数更高，版本 N+1 才会保留。版本 N 在修改前会先保存为快照。",
  },

  /**
   * The home page's second question, tuning an Agent (sections/rsi-interface.tsx): the apps on
   * one side, the toolkits on the other, PenguinHarness the hub both connect to.
   */
  rsi: {
    eyebrow: "Agent 效果不够好？",
    title: "让 Agent 自我进化，越用越好",
    subtitle: [
      "内置数十种开箱即用的 RSI 算法，一句话启动，不到 2 美元。",
      "延续 LlamaFactory 的思路，所有应用接入同一个底座，一起进化。",
    ],
    iface: "统一 RSI 接口",
    pairs: "N 个应用 × N 种算法",
    toolkit: "RSI 工具包",
  },

  quickstart: {
    title: "一键安装桌面版客户端",
    subtitle:
      "桌面版内置本地服务与完整界面，装好即用；服务器上也可以一行命令安装，再用 Web 界面或终端。",
    stepOne: "第一步",
    chooseInstall: "选择安装方式",
    stepTwo: "第二步",
    chooseLaunch: "选择启动方式",
    tabs: {
      desktop: "桌面端",
      install: "命令行安装",
      web: "启动 Web UI",
      cli: "启动 CLI",
    },
    desktop: {
      title: "桌面版：打开就能用",
      desc: "内置本地服务与完整 Web 界面，无需先配置运行环境，也无需在终端里保持进程。",
      cta: "选择系统并下载",
      steps: [
        "下载适合当前系统的安装包",
        "打开 PenguinHarness，按引导配置模型",
        "输入一句话，生成第一个 AI 应用",
      ],
    },
    install: {
      title: "一行命令安装 PenguinHarness",
      desc: "适合开发机、服务器和私有化环境。安装包自带运行时，不依赖系统里的 Node.js。",
      osLabel: "选择操作系统",
      onlineTitle: "在线安装",
      offlineTitle: "离线安装包",
      offlineDesc: "在有网机器下载目标系统的安装包，再拷贝到离线机器完成安装。",
      offlineCommand: "展开离线安装命令",
    },
    web: {
      title: "在浏览器里使用完整界面",
      desc: "命令会启动本地服务并自动打开 Web UI，适合服务器部署和远程访问。",
      command: "penguin web   # 打开 http://127.0.0.1:7364",
      steps: ["先完成命令行安装", "运行 penguin web", "按终端提示登录并配置模型"],
    },
    cli: {
      title: "直接从终端运行 Agent",
      desc: "进入交互式对话，或把单次任务接入脚本和自动化工作流。",
      command: `penguin chat

# 或执行单次任务
penguin run --message "分析 data.csv，输出季度销售额"`,
    },
    localNote: "桌面端、Web UI 与 CLI 共用 ~/.penguin/data；切换入口不会迁移或复制数据。",
  },

  /** The home page's third question, an Agent app of your own (sections/cases.tsx). */
  cases: {
    eyebrow: "想要一个自己的 Agent 应用？",
    os: "一句话生成 Agent 应用，支持热更新",
    subtitle: [
      "描述需求，应用直接装进应用中心；想改哪里接着说，热更新无需重启。",
      "做好的应用还能分享到应用市场。",
    ],
    workspace: {
      title: "应用中心",
      project: "Harness OS",
      builderLabel: "A2APP 一句话生成",
      generating: "生成应用中…",
      installing: "已装入 Harness OS",
      newFolder: "新建分组",
      createWithAi: "用 AI 创建",
      prompts: {
        competitor: "创建竞品监测应用：每天抓取对手官网的更新并汇总成简报",
        inventory: "做一个库存管理应用：扫码出入库，低于安全库存时提醒",
        weekly: "生成周报应用：读取本周的提交与工单，写成一页周报",
        monitor: "创建舆情监控应用：跟踪品牌关键词，出现负面内容立刻提醒",
        quotes: "做一个报价单应用：选择产品和数量，生成报价单 PDF",
        audit: "构建安全巡检应用：定期扫描依赖漏洞并生成修复清单",
        alerts: "生成运维告警应用：聚合监控告警，并给出可能的原因",
        tutor: "创建错题本应用：根据错题出同类练习，并讲解解题思路",
        contracts: "做一个合同台账应用：登记每份合同的金额与到期日，到期前提醒续签",
      },
      apps: {
        docs: "文档问答",
        investment: "投资分析",
        legal: "法务助手",
        slides: "AI PPT",
        images: "图像工作室",
        support: "客服工作台",
        expenses: "报销登记",
        terminal: "命令行终端",
        browser: "浏览器",
        meetings: "会议纪要",
        data: "数据分析",
        board: "项目看板",
        review: "代码审查",
        mail: "邮件助手",
        sales: "销售看板",
        hiring: "简历筛选",
        translate: "文档翻译",
        planner: "日程规划",
        competitor: "竞品监测",
        inventory: "库存管理",
        weekly: "周报生成",
        monitor: "舆情监控",
        quotes: "报价单",
        audit: "安全巡检",
        alerts: "运维告警",
        tutor: "错题本",
        models: "模型库",
        plugins: "插件市场",
        machines: "机器管理",
        usage: "成本中心",
        contracts: "合同台账",
      },
    },
  },

  /**
   * The home page's first question, managing many Agent apps (sections/harness-os.tsx):
   * standalone Harnesses failing on their own, against the scheduler that runs coding and
   * operations agents in one framework. `kinds` names each queued app's kind.
   */
  harnessOs: {
    eyebrow: "Agent 应用越装越多，管不过来？",
    title: "一个 Harness OS，共享 Token 与记忆",
    subtitle: [
      "传统 OS 调度 CPU 和内存，Harness OS 调度模型 Token 和 Agent Memory。",
      "编码 Agent 和运营 Agent 跑在同一套框架里，共享上下文，复用彼此的经验。",
    ],
    before: "散装 Harness",
    beforeNote: "各自为战，互相抢占算力，还白白浪费 Token",
    rateDetail: "请稍后重试",
    quota: "Token 额度已耗尽",
    quotaDetail: "本月模型 Token 余额 0",
    env: "环境冲突",
    envDetail: "端口 3000 已被占用，依赖版本不一致",
    card: "Harness OS 调度器",
    cardNote: "统一调度模型 Token 与 Agent Memory",
    classic: "传统 OS 调度",
    harness: "Harness OS 调度",
    memory: "内存",
    tokens: "模型 Token",
    queue: "任务队列，按优先级",
    kinds: { coding: "编码 Agent", operations: "运营 Agent" },
    queued: "排队中",
    running: "运行中",
    done: "已完成",
    dailyCap: "每日限额",
    shared: "所有应用共享上下文，复用彼此的经验",
    noFights: "不抢资源",
    withinBudget: "不爆额度",
  },

  /**
   * The radiating diagram and its cards (sections/pillars.tsx): each item's `concept` labels one
   * branch of the diagram and the card under it. Concept names are product names, the same in
   * both languages.
   */
  pillars: {
    title: "极其轻量的 Agent 架构设计",
    subtitle: "一个 Agent 就是一组文件，自进化只改文件，不动模型。",
    root: "PenguinHarness",
    diagramLabel: "PenguinHarness 分出 AMSP、Penguin SDK 和 Agent State 三支，各指向下方一张卡片",
    items: [
      {
        concept: "AMSP",
        title: "Simplest Is the Best",
        desc: "引擎流式推送 AMSP 记录，Trace 负责存储，Web App 负责渲染，Agent API 对外提供服务。只有一种格式。",
        link: "AMSP 记录",
      },
      {
        concept: "Penguin SDK",
        title: "Harness for Building Agents",
        desc: "Task 运行在 @prismshadow/penguin-core 上，npm 上也能直接安装。有了 penguin-sdk Skill，Agent 就能构建独立应用，例如 RAG 应用。",
        link: "SDK 快速上手",
      },
      {
        concept: "Agent State",
        title: "Harness for Recursive Self-Improvement",
        desc: "提示词、Skill 和设置都是 Agent State 里的文件。自进化会修改这些文件，每个版本都先保存快照。",
        link: "配置参考",
      },
    ],
  },

  /** Building on an agent library against PenguinHarness (sections/compare.tsx). */
  compare: {
    title: "Agent 各个组件快速集成",
    subtitle: "Agent 开发库只提供调用模型和工具的循环，其余组件 PenguinHarness 已经集成好。",
    library: {
      name: "Agent 开发库",
      mode: "每一块都自己搭",
      note: "界面、运行记录、评分和 API 都要自己搭建。",
    },
    penguin: {
      name: "PenguinHarness",
      mode: "已经搭好",
      note: "Web App、Trace、内置 Benchmark 的自进化工作台、自进化工具包、Agent API、沙箱。",
    },
  },

  scenarios: {
    title: "在真实企业场景已经落地",
    subtitle: "两家企业用 PenguinHarness 构建的 Agent 已在生产环境中运行。",
    items: [
      {
        title: "体检报告质控",
        alt: "体检中心的 CT 检查室",
        body: "一家体检机构的报告质控 Agent 跑在本地 Qwen3 14B 上，数据不出机房。人工审核一轮要 30 分钟，现在每分钟能过 30 份报告。",
      },
      {
        title: "产线设备巡检",
        alt: "自动化半导体生产线",
        body: "一家制造商的产线巡检 Agent 同时跑在多条产线上，全天候盯着设备。出了问题先尝试自动恢复。停机时间下降 65%，产出提升约 2 倍。",
      },
    ],
  },

  benchmark: {
    title: "成本只要几十分之一",
    subtitle:
      "准确率比肩 Claude Code 与 OpenAI Codex。每个产品都跑在自己常用的模型上，我们对比准确率、Token 用量和成本。",
    higherBetter: "越高越好",
    lowerBetter: "越低越好",
    dimScore: "准确率",
    dimTokens: "Token 用量",
    dimCost: "成本",
    dataTitle: "复杂数据分析",
    dataDesc:
      "PenguinHarness 准确率三者最高，达 66.67%，两款竞品均为 53.33%，成本是 OpenAI Codex 的 1/35、Claude Code 的 1/70。",
    dataFootnote: "15 道复杂数据分析任务，单次运行；Token 与成本为全套题目合计，按官方计价估算。",
    codeTitle: "代码任务",
    codeDesc:
      "准确率与 OpenAI Codex 持平（71.25%），低于 Claude Code（86.25%），成本分别是 OpenAI Codex 的 1/58、Claude Code 的 1/39。",
    codeFootnote:
      "40 道代码任务，每道运行 2 次，准确率取全部 80 次结果；Token 与成本为全套题目合计，按官方计价估算。",
    colFramework: "实验框架",
    colModel: "模型名称",
    colAccuracy: "准确率（%）",
    colTokens: "Token 用量（M）",
    colCost: "成本（$）",
  },

  /** The latest posts on the home page (sections/updates.tsx). */
  updates: {
    title: "最新动态",
    all: "全部文章",
  },

  community: {
    title: "加入社区，一起探索自进化的未来",
    subtitle: "有问题欢迎提问，或提交 Issue 与 PR。",
    items: {
      discord: { name: "Discord", desc: "和团队及其他开发者交流。" },
      x: { name: "X（Twitter）", desc: "产品更新与发布消息。" },
      wechat: { name: "微信群", desc: "中文交流群。" },
      github: { name: "GitHub", desc: "源码、Issue 和 PR。" },
    },
  },

  cta: {
    title: "跑通第一轮自进化",
    subtitle: "每个版本都有评分和快照；变差的版本一步回滚。",
    download: "下载桌面版",
    quickstart: "快速开始",
    docs: "阅读文档",
  },

  footer: {
    tagline: "开箱即用的 Agent 自进化框架",
    product: "产品",
    resources: "资源",
    quickstart: "快速开始",
    cases: "案例",
    blog: "博客",
    repo: "GitHub 仓库",
    docs: "文档",
    releases: "Releases",
    license: "Apache-2.0 License",
    copyright: "© 2026 Prism Shadow，基于 Apache-2.0 协议开源",
  },

  hub: {
    source: "来源",
    searchPlaceholder: "按名称、简介或作者搜索",
    clearSearch: "清空搜索",
    all: "全部",
    sortLabel: "排序",
    sortLatest: "最近更新",
    sortName: "名称",
    empty: "没有符合条件的条目。清空搜索或取消筛选后再看。",
    clearFilters: "清除筛选",
    count: (n: number) => `${n} 个`,
    listSeparator: "、",
    viewSource: "在 GitHub 查看",
    details: "详情",
    pageTitle: (name: string) => `${name} | PenguinHarness`,
    notFound: "找不到这个条目，它可能已改名或移除。",
    backToList: "回到列表",
    /** The detail page's back control, for assistive technology: its visible text is the list's name. */
    backTo: (list: string) => `返回${list}`,
    meta: {
      author: "作者",
      version: "版本",
      license: "许可证",
      category: "分类",
      package: "npm 包",
      preinstall: "新建 Agent 时预装",
      yes: "是",
      no: "否",
      status: "状态",
      updated: "更新时间",
      tasks: "题目数",
    },
    status: { published: "已发布", draft: "草稿" } as Record<string, string>,
    references: "参考文献",
    plugins: {
      title: "插件",
      description: "PenguinHarness 的插件库：自进化工具包、Skills、Hooks 与工作台。",
      directoryUnavailable: "插件目录未能载入。",
      retryDirectory: "重试",
      /** The directory's first category tab. */
      allCategories: "全部",
      facetCategory: "分类",
      categories: {
        rsi: "Agent 自进化",
        "office-productivity": "办公效率",
        "software-development": "软件开发",
        "ai-app-development": "AI 应用开发",
        "learning-life": "学习与生活",
        utilities: "实用工具",
        entertainment: "娱乐",
        sandbox: "Agent 运行沙箱",
        other: "其他",
      } as Record<string, string>,
      about: "简介",
      quickStart: "快速开始",
      quickStartSkills: "选用的 Skills",
      skills: "Skills",
      hooks: "Hooks",
      workbenches: "工作台",
      extensions: "Hooks 与工作台",
      skillCount: (n: number) => `${n} 个 Skill`,
      preinstalled: "默认预装",
      /** The market's curation: the carousel's eyebrow and a card's tag. */
      selected: "精选",
      /** The selected carousel's accessible name. */
      selectedPlugins: "精选插件",
      viewDetails: "查看详情",
      sortSelected: "精选优先",
      screenshots: "截图",
      whatItInstalls: "包含内容",
      downloadPlugin: "下载插件",
      getPenguin: "获取 PenguinHarness",
      source: "源码",
      carousel: {
        previous: "上一个",
        next: "下一个",
        pause: "暂停轮播",
        play: "继续轮播",
        position: (index: number, count: number) => `第 ${index} 个，共 ${count} 个`,
      },
      /** The leaderboards whose entries ran a plugin (an RSI toolkit's algorithm). */
      measuredBy: "测评过它的榜单",
      /** A part's kind on a plugin's page, under "What it installs". */
      partKinds: { skill: "Skill", hook: "Hook", workbench: "工作台" },
    },
    benchmarks: {
      title: "评估集",
      description: "PenguinHarness 评估集：用来测 Agent 的题目与评分标准。",
      facetTimeout: "单题时限",
      timeout: {
        short: "15 分钟以内",
        hour: "1 小时以内",
        long: "1 小时以上",
        none: "不限时",
      } as Record<string, string>,
      facetLeaderboard: "榜单",
      onLeaderboard: "已收录",
      facetStatus: "状态",
      facetAuthor: "作者",
      taskCount: (n: number) => `${n} 道题`,
      about: "简介",
      tasks: "题目",
      budget: { timeout: "时限", cpus: "CPU", ram: "内存", disk: "磁盘", gpus: "GPU" },
      minutes: (n: number) => `${n} 分钟`,
      hours: (n: number) => `${n} 小时`,
      cores: (n: number) => `${n} 核`,
      gigabytes: (n: number) => `${n} GB`,
      cards: (n: number) => `${n} 卡`,
      unlimited: "不限",
      leaderboards: "收录它的榜单",
      taskParts: "题目内容",
      statement: "题干",
      rubric: "评分标准",
      data: "数据",
      instruction: "Agent 收到的指令",
      files: (n: number) => `文件（共 ${n} 个）`,
      allFiles: (n: number) => `在 GitHub 查看全部 ${n} 个文件`,
      dataFolder: "在 GitHub 查看数据目录",
      showAll: "展开全部",
      showLess: "收起",
      fileCount: (n: number) => `${n} 个文件`,
      upTo: (time: string) => `单题最长 ${time}`,
      withData: "附带数据",
    },
    leaderboards: {
      title: "榜单",
      description: "PenguinHarness 榜单：在评估集上比较 Agent 的得分与开销。",
      facetAuthor: "作者",
      entryCount: (n: number) => `${n} 个条目`,
      benchmarkCount: (n: number) => `${n} 个评估集`,
      charts: { table: "表格", pareto: "帕累托", waffle: "华夫饼" },
      chartsLabel: "视图",
      results: "结果",
      entries: "条目",
      baseline: "基线",
      rank: "排名",
      model: "模型",
      score: "得分",
      modelThinking: (model: string, level: string) => `${model}（${level}）`,
      columnNames: {
        harness: "Harness",
        algorithm: "算法",
        released: "发布时间",
        cost: "成本",
      } as Record<"harness" | "algorithm" | "released" | "cost", string>,
      columns: "列",
      /** The columns button's hint in the views that have no table. */
      columnsTableOnly: "列只用于表格",
      /** Under the table: what the ± and the score bar's whiskers are. */
      tableNote: "± 与误差棒均为 1 个标准差。",
      /** A thinking level after the model's name, in the muted ink. */
      thinkingNote: (level: string) => `（${level}）`,
      filter: "筛选",
      sortBy: (name: string) => `按${name}排序`,
      filters: {
        model: "模型",
        harness: "Harness",
        algorithm: "算法",
        thinking: "思考等级",
      } as Record<"model" | "harness" | "algorithm" | "thinking", string>,
      filterLabel: (name: string) => `按${name}筛选`,
      noMatch: "没有符合筛选条件的条目。",
      rawData: "查看原始数据",
      raw: {
        harness: "Harness",
        provider: "模型提供商",
        thinking: "思考等级",
        phase: "阶段",
        std: "标准差",
        stdAttempts: (n: number) => `跨 ${n} 次尝试`,
        stdExperiments: "由各实验的 score_std 合成",
        experiments: "实验",
        benchmark: "评估集与实验",
        value: "得分",
        attempts: "尝试次数",
        tokens: "Token 输入／缓存／输出",
        finished: "完成时间",
        harnessSetting: "Harness 配置",
        notRecorded: "未记录",
      },
      cost: "成本",
      duration: "耗时",
      tokens: "Token",
      axisLabel: "横轴",
      frontier: "帕累托前沿",
      hoursShort: (value: string) => `${value} 小时`,
      minutesShort: (value: string) => `${value} 分钟`,
      scale: "得分",
      noScore: "未评分",
      task: "题目",
      attemptsPerCell: (n: number) => (n === 1 ? "每格一个方块" : `每格 ${n} 个方块，每次尝试一个`),
      cellScores: (scores: string[]) => `各次得分：${scores.join("、")}`,
      methodOnModel: (method: string, model: string) => `${method}（${model}）`,
      paretoPoint: (method: string, score: string, axis: string, value: string) =>
        `${method}：得分 ${score}，${axis} ${value}`,
      paretoSummary: (axis: string, points: string[], frontier: string[]) =>
        `横轴：${axis}。${points.join("；")}。帕累托前沿：${frontier.join("、")}。`,
      benchmarks: "评估集",
      method: {
        title: "计算方式与来源",
        matrixLead: (metric: string, phase: string) =>
          `每一格是一个实验在 \`${phase}\` 阶段 summary 中的 \`${metric}\`；横线下方各行是每一列合成后的结果。`,
        listLead: "逐个条目列出表达式的各个参数：所读的实验、阶段与指标，以及取到的值。",
        stdAttempts: (n: number | null) =>
          `± 为跨${n === null ? "" : ` ${n} 次`}尝试的样本标准差，每次尝试的各题得分按与总分相同的方式合成。`,
        stdExperiments: "± 由各实验自身的 `score_std` 按相互独立合成。",
        stdExperimentsSome:
          "± 取跨尝试的样本标准差；若某条目的各实验尝试次数不一致，改由各实验的 `score_std` 合成。",
        benchmark: "评估集",
        experiment: "实验",
        phase: "阶段",
        metric: "指标",
        value: "值",
        opName: (op: string | null) => (op === null ? "取值" : op),
        opRow: (op: string | null) => (op === null ? "得分" : `得分（${op}）`),
        stdRow: "± 标准差",
        costRow: "成本（单次运行之和）",
        timeRow: "耗时（单次运行之和）",
        config: "配置",
        experiments: "实验数据",
      },
    },
  },

  blog: {
    title: "博客",
    subtitle: "产品动态、技术实践、观点与更新日志",
    all: "全部",
    news: "产品动态",
    practice: "技术实践",
    perspectives: "观点",
    changelog: "更新日志",
    pinned: "置顶",
    copyLink: "复制页面链接",
    linkCopied: "已复制",
    back: "返回博客",
    empty: "该分类下暂无文章",
    notFound: "文章不存在",
    backHome: "返回首页",
    toc: "目录",
    /** The heading over a post's numbered citations. */
    references: "参考资料",
    /** A citation's back-link, for screen readers: the k-th place in the text that cites source n. */
    backToRef: (n: number, k: number) =>
      k > 1 ? `返回正文中引用 ${n} 的第 ${k} 处` : `返回正文中的引用 ${n}`,
  },

  /**
   * The RFC pages (pages/rfcs.tsx, pages/rfc-doc.tsx): the repository's design RFCs (PRFCs) as a
   * docs-style section, following the MMSP RFC site's layout and information structure.
   */
  rfcs: {
    /** The tab title and description while the index page is open. */
    title: "RFC 索引",
    sidebarTitle: "RFCs",
    description: "PenguinHarness 的每个设计决定都记录为一篇 RFC：这里是索引，以及本面的约定。",
    indexLabel: "RFC 索引",
    notFound: "找不到这篇 RFC。",
    backToIndex: "返回 RFC 索引",
    editOnGithub: "在 GitHub 上编辑本页",
    copyMarkdown: "复制 Markdown",
    copied: "已复制",
    toc: "本页目录",
    prev: "上一页",
    next: "下一页",
    sectionAll: "全部 RFC",
    colRfc: "RFC",
    colTitle: "标题",
    colStatus: "Pull Request",
    statusMerged: "Merged",
    statusOpen: "Open",
    statusDraft: "Draft",
    statusClosed: "Closed",
    /** The row's link to the open design PR carrying a revision newer than the merged version. */
    openRevision: "未合并修订",
    expandAll: "全部展开",
    collapseAll: "全部折叠",
    expandNode: (name: string) => `展开 ${name}`,
    collapseNode: (name: string) => `折叠 ${name}`,
    filterMerged: "已合并",
    filterOpen: "进行中 / 草稿",
    filterAll: "全部",
    openRevisions: (count: number) => `${count} 个修订 PR`,
    draftBadge: "草稿",
    /** An RFC page's computed header (RfcDocMeta). */
    metaVersion: "当前版本",
    metaUpdated: "更新时间",
    metaPrs: "最新 PR",
    metaNoPrs: "暂无",
    notes: [
      "**Pull Request**：每篇 RFC 后附承载它的 `request-for-comments` PR（图标对应 GitHub PR 的 `Merged`、`Open`、`Draft` 状态，后接 `#PR-number`）；已合入主仓 `rfcs/` 的文档点击标题进入站内正文。",
      "**唯一索引**：上方树图由 `rfcs/` 目录与 `request-for-comments` PR 状态在构建期自动生成。",
      "**页头**：RFC 页面列出所有修改该文档的 `request-for-comments` PR，更新时间取其中最近一次开启或合并的日期。",
    ],
    colFile: "文件",
    colContent: "内容",
    files: [
      {
        file: "rfcs/",
        path: "tree/main/rfcs",
        content: "一个文件记录一个决定（`PRFC-NNNN-<slug>.md`）及其中文对照 `.zh.md`",
      },
      {
        file: "TEMPLATE.md",
        path: "blob/main/rfcs/TEMPLATE.md",
        content: "新 RFC 的英文模板起点",
      },
    ],
    bilingualNote:
      "**双语对齐**：除 `TEMPLATE.md` 外，每个文件都有逐节对应的 `<name>.zh.md`，由网站直接渲染于 `/rfcs/`。",
    search: {
      open: "搜索",
      label: "搜索 RFC",
      placeholder: "搜索 RFC 标题、章节和正文",
      start: "输入关键词搜索当前语言的全部 RFC",
      noResults: "没有找到匹配的 RFC",
      noResultsHint: "请尝试更短或不同的关键词",
      results: "搜索结果",
      close: "关闭搜索",
      keyboardHint: "使用上下方向键选择，按回车打开",
    },
  },

  /**
   * The AMSP page (pages/amsp.tsx, sections/amsp/*): AMSP, the Session stream, on one page, with
   * scripted runs replayed. Protocol names (record kinds, fields, routes) stay as the protocol
   * spells them; the Web App's labels are quoted verbatim from its dictionary.
   */
  /** The Harness Map (/map). Its name is the same in every language. */
  map: {
    title: "Harness Map",
    /** Between items on one line. */
    comma: "，",
    description:
      "PenguinHarness 的技术全览图：它会做什么、怎样运行、由什么组成，以及怎样参与开发。让你的 Agent 快速了解项目全貌。",
    /** Beneath the title: what it is, then how it is used. */
    lead: "PenguinHarness 的技术全览图，让你的 Agent 快速了解项目全貌",
    about: "由代码自动生成，和当前版本一致。点任何一处看它做什么、代码在哪里。",
    /** Part 2: three pictures, one at a time. */
    world: {
      title: "世界地图",
      views: "选一张图",
      tabs: { features: "产品", architecture: "代码", repositories: "仓库" },
    },
    /** The head's button: a prompt that has an Agent read the whole map as text. */
    forAgent: {
      copy: "复制给 Agent",
      prompt: (url: string) =>
        `请先读完 ${url} ，这是 PenguinHarness 的技术全览图：功能、代码、命令、插件和仓库都在里面。\n\n读完后用几句话告诉我它由哪些部分组成，再问我想做什么。`,
    },
    /** Part 1: PenguinHarness in one picture, the loop with the features around it. */
    features: {
      title: "全貌",
      loop: {
        engine: "Agent 引擎",
        where: "在你的电脑，或一台远程机器上",
        model: "模型",
        modelNote: "由你选，各家都能接",
        call: "调用工具",
        again: "直到做完",
        result: "看到结果",
        tools: "工具",
        hands: { shell: "命令行", files: "读写文件", subagents: "子 Agent" },
        trace: "Trace",
        traceNote: "每一步都记下，重启后接着做",
      },
      /** How each group meets the loop, on its arrow. */
      ways: {
        manage: "谁来做，在哪做",
        ask: "交代任务",
        answer: "回答",
        work: "和你共用",
        wake: "叫它开工",
        core: "提供模型和插件，记下花费",
      },
    },
    /** Part 3: the code in bands, and the component whose code is lit. */
    architecture: {
      choose: "选一个组件，看它的代码在哪里",
      component: "组件",
      /** On a phone: no component chosen. */
      all: "全部代码",
      bands: {
        entrances: "入口",
        server: "服务端",
        libraries: "领域库",
        engine: "引擎与协议",
        data: "数据文件夹",
      },
      /** The rows of the libraries, by their layers. */
      rows: ["上层", "中层", "底层"],
      /** What the atlas has no few words for: these have no folder of their own. */
      notes: {
        messaging: "飞书、Telegram、微信等",
        api: "接进你自己的程序",
        mmsp: "对接各家模型的格式",
      },
      plugins: "插件",
      texts: (n: number) => `另外 ${n} 个以文字为主`,
      /** What a plugin brings to a band. */
      plugs: {
        entrances: "页面、命令",
        server: "服务器模块",
        engine: "Skill、钩子、MCP",
      },
      into: (band: string) => `接入${band}`,
      aside: "网站与工具",
      /** Behind a number, for who hears it. */
      lines: " 行",
      /** Behind the lines of the chosen component, for the same reader. */
      linesOf: (all: string) => ` 行，共 ${all} 行`,
      legend: "数字是代码行数，不含测试。上面的用下面的，不会反过来。",
      uses: (name: string, uses: number, by: number) => `${name} 用到 ${uses} 个，被 ${by} 个用到`,
      made: (title: string, lines: string, boxes: number) =>
        `${title}：${lines} 行，分在 ${boxes} 处`,
    },
    /** The components, a row to each, and the three guides written for it. */
    components: {
      title: "组件和说明",
      table: "每个组件的代码、命令、数据和三份说明",
      component: "组件",
      code: "代码",
      cli: "CLI",
      data: "数据",
      guides: "三份说明，点开就能读",
      readers: { person: "给人看", developer: "开发 Skill", agent: "使用 Skill" },
      /** Under the head of a column, and behind a number that stands outside the columns. */
      unit: {
        code: "行",
        cli: "条命令",
        data: "项",
        person: "字",
        developer: "字符",
        agent: "字符",
      },
      count: { cli: (n: number) => `${n} 条命令`, data: (n: number) => `${n} 项数据` },
      guideOf: (component: string, reader: string) => `${component}：${reader}`,
      /** In the open row. */
      made: "由什么组成",
      skills: "Skill",
      goal: "怎样算好",
      usedBy: { person: "人怎么用", agent: "Agent 怎么用" },
      moreFor: {
        person: "更多文档",
        developer: "开发时还可以读",
        agent: "Agent 还可以读",
      },
      cannot: "不能用",
      nothing: "没有",
      lines: (n: string) => `${n} 行`,
      skill: (always: string, used: string, further: string | null) =>
        `始终占 ${always}，用到时读 ${used}${further ? `，附加文件 ${further}` : ""} 字符`,
      shared: "所有组件共用",
      /** A component whose code is counted in the next row. */
      counted: "见下行",
    },
    /** The scenarios that are the long-term goals. */
    scenarios: {
      title: "场景",
      done: (done: number, all: number) =>
        done === all ? "全程走通" : `${all} 步走通了 ${done} 步`,
      tested: (steps: number) => `其中 ${steps} 步每晚自动测试`,
      untested: "还没有自动检查",
      missing: "还缺",
    },
    /** What was learned. A number is one that was published, or there is none. */
    lessons: {
      title: "经验",
      principles: "设计原则",
      goals: "怎样算好",
      research: "先试再定",
      of: {
        quality: {
          title: "质量",
          aim: "做得对，而且越做越好",
          measured: { value: "56 → 70 分", of: "自进化后，30 道没见过的题" },
        },
        cost: {
          title: "成本",
          aim: "只为用到的内容付费",
          measured: { value: "省 80%", of: "有缓存时的输入费用（估算）" },
        },
        speed: { title: "速度", aim: "能同时做的，不排队", measured: null },
      },
      steps: [
        { title: "一个新想法", note: "写成可以被推翻的猜测" },
        { title: "对照原则和目标", note: "说得清的，直接做决定" },
        { title: "最小的实验", note: "同样的任务，新旧各跑几遍" },
        { title: "留下，或放弃", note: "学到的写回原则和目标" },
      ],
      /** The Skills themselves, tried as they ask: changelog 2026-12-28-decision-skills. */
      tried: {
        title: "这三个 Skill 自己也试过",
        value: "14 → 18",
        of: "24 个过去的决定里，Agent 选对的个数。样本小，还不是定论",
      },
    },
    /** The last part: everything that is a list, one at a time. */
    lists: {
      title: "统计",
      /** Over the switch: how big it all is. */
      numbers: {
        features: "个组件",
        lines: "行代码",
        packages: "个包和库",
        commands: "条 CLI 命令",
        skills: "个 Skill",
      },
      views: "选一张清单",
      tabs: {
        features: "组件",
        code: "代码",
        cli: "CLI 命令",
        data: "数据文件夹",
        skills: "Skill",
        defaults: "默认设置",
        versions: "版本号",
      },
      /** In a job of a release that a person does. */
      byHand: "人来做",
      /** How big the tree is, in words. */
      amount: {
        code: (n: number) => `${n} 个包和库`,
        cli: (n: number) => `${n} 条命令`,
        data: (n: number) => `${n} 项文件和文件夹`,
        skills: (n: number) => `${n} 个 Skill`,
      },
      limit: (n: number) => `，上限 ${n}`,
      full: (n: number) => `，已到上限 ${n}`,
      lines: (n: string) => `，共 ${n} 行代码`,
      unserved: {
        code: (n: number) => `${n} 个还没有对应的功能`,
        cli: (n: number) => `${n} 条还没有对应的功能`,
        data: (n: number) => `${n} 项还没有对应的功能`,
        skills: (n: number) => `${n} 个插件没有对应的功能`,
      },
      /** What is made for the chosen feature. */
      made: {
        code: (n: number, feature: string) => `${n} 个包和库为${feature}而做`,
        cli: (n: number, feature: string) => `${n} 条命令为${feature}而做`,
        data: (n: number, feature: string) => `${n} 项为${feature}而存`,
        skills: (n: number, feature: string) => `${n} 个插件或 Skill 为${feature}而做`,
      },
      madeNone: (feature: string) => `这棵树里没有专为${feature}而做的部分`,
      read: (feature: string) => `${feature}是什么`,
      all: "显示全部",
      features: "功能",
      /** Over the numbers beside the features. */
      parts: { code: "包和库", cli: "命令", data: "文件", skills: "插件" },
      /** Over the sizes of the entries. */
      unit: { code: "代码行数", cli: "子命令", data: "", skills: "代码行数" },
      pick: "看哪个功能",
      pickAll: "全部功能",
      shared: (n: number) => `所有功能共用 ${n} 项`,
      base: "所有功能共用",
      none: "没有对应的功能",
      inside: (n: number) => `${n} 个`,
      insideOf: (n: number, limit: number) => `${n} 个，上限 ${limit}`,
      open: (name: string, n: number) => `展开 ${name}，${n} 项`,
      shut: (name: string) => `收起 ${name}`,
    },
    /** The repositories' own part: names and arrows of the diagram, heads of the panel. */
    repositories: {
      title: "仓库与参与开发",
      /** The way to a first change: a button, and what to do with what it copied. */
      begin: {
        copy: "复制开发安装 Prompt",
        steps: ["粘贴给编程 Agent", "说说你想改什么"],
        preview: "看看写了什么",
      },
      blocks: {
        extensions: "插件和应用",
        evaluation: "评测和自进化",
        protocols: "协议",
        community: "社区",
      },
      /** What each is, in a word or two; its name on GitHub is in the panel. */
      names: {
        "penguin-harness": "PenguinHarness",
        "penguin-remote-client": "远程访问客户端",
        "penguin-harness-plugins": "插件索引",
        "penguin-harness-apps": "可选应用",
        "penguin-harness-languages": "代码高亮",
        "penguin-harness-pet": "桌宠",
        "penguin-harness-llm-dev": "模型微调",
        "penguin-harness-im-connector": "聊天软件连接",
        "travel-agent": "旅行 Agent",
        "model-message-stream-protocol": "MMSP 模型协议",
        "universal-evolution-protocol": "UEP 进化协议",
        "penguin-harness-rsi-platform": "自进化工作台和算法",
        "penguin-harness-benchmark": "评测题库",
        GDPevo: "业务任务题库",
        "penguin-harness-autobench": "自动出题",
        "penguin-harness-leaderboard": "成绩展示",
        "awesome-rsi": "论文索引",
        "penguin-harness-community": "社区网站",
        artspec: "RFC 写作工具",
      } as Record<string, string>,
      arrows: {
        list: "登记",
        install: "安装",
        pick: "选题",
        import: "导入",
        methods: "登记算法",
        builtIn: "内置",
        library: "用于",
        check: "检查",
        reach: "连接",
      },
      /** What in the product takes it in. */
      ports: {
        install: "插件市场",
        builtIn: "自进化工作台",
        library: "模型请求",
      },
      accepts: "收什么",
      reaches: "怎样到用户手里",
      skills: "开发用的 Skill",
      similar: (name: string) => `${name} 容易和谁弄混`,
      unlike: "容易弄混的",
      folders: "从哪里看起",
      copy: "复制贡献 Prompt",
      github: "在 GitHub 上打开",
      elsewhere: (repository: string) => `在 ${repository}`,
    },
    copied: "已复制",
    item: "发布中的一步",
    status: { shipped: "已发布", experimental: "实验性", planned: "规划中" },
    kind: {
      region: "区域",
      group: "分组",
      scenario: "场景",
      entrance: "入口",
      capability: "功能",
      part: "组成部分",
      library: "库",
      package: "包",
      plugin: "插件",
      command: "CLI 命令",
      skill: "Skill",
      folder: "文件夹",
      file: "数据文件",
      default: "默认值",
      standard: "规范",
      principle: "设计原则",
      stage: "步骤",
      doc: "文档",
      repository: "仓库",
    },
    panel: {
      label: "详情",
      close: "关闭",
      can: "你可以用它做",
      begin: "怎样开始",
      developers: "给开发者看",
      /** Leads from a feature to its row in part 3. */
      consists: "给开发者看：它由什么组成",
      reference: "代码参考",
      facts: "数字",
      made: "为它做的",
      serves: "为哪些功能做的",
      servesAll: "所有功能共用。",
      servesNone: "还没有对应的功能。",
      connected: "和谁相连",
      code: "代码位置",
      commands: "CLI 命令",
      parts: "里面有什么",
      links: "接着看",
      within: "属于",
      readMore: "继续读",
      more: (n: number) => `还有 ${n} 项`,
      less: "收起",
    },
    search: {
      button: "查找功能、命令、文件……",
      label: "在地图上查找",
      placeholder: "功能、库、命令、文件、Skill……",
      start: "输入名字，直接打开它",
      noResults: "地图上没有找到",
      noResultsHint: "换一个更短的词试试",
      results: "查找结果",
      close: "关闭查找",
      keyboardHint: "上下方向键选择，回车前往",
    },
  },

  amsp: {
    /** The tab title and description while the page is open; the static shell carries the English pair (scripts/site-routes.mjs). */
    title: "AMSP：Agent Message Stream Protocol",
    description:
      "用同一种协议流式传输、解析和存储 Agent 消息：AMSP，PenguinHarness Agent 的 Session 流。",
    /** A no-break space keeps 「Agent 通信」 together where the headline wraps. */
    headline: "Agent\u00a0通信统一协议",
    /** No full stop, like MMSP's subtitle. */
    subline: "用同一种协议流式传输、解析和存储 Agent 消息",
    /** The sentence after the "MMSP" link, which opens it. */
    lineage: " 传输一次模型调用；AMSP 传输 Agent 的一个 Session。",
    reference: "协议参考",
    copyPrompt: "复制给编码 Agent 的提示词",
    copied: "已复制",
    /** The Web App's API-tab prompt (apiAgentPrompt), with the per-Agent lines pointing at that tab. */
    agentPrompt: (docsUrl: string) =>
      `请先阅读 PenguinHarness Agent API 使用文档：${docsUrl}，然后帮我编写调用 Agent 的代码。\n\nBase URL 与 Agent ID：在 PenguinHarness 中该 Agent 的 API 标签页查看。\n\n使用 @prismshadow/amsp SDK：stream() 逐条读取记录，await run() 获取完整结果。需要密钥时，从 PENGUIN_AGENT_KEY 环境变量读取，不要硬编码。用 sessionId 继续已有会话。按文档处理审批请求和 HTTP 429；收到 429 时遵循 Retry-After。`,

    player: {
      label: "示例运行",
      scenarios: { first: "首次请求", continue: "继续对话", interrupt: "打断" },
      pause: "暂停",
      play: "播放",
      input: "只需要一份代码",
      events: "流式事件传输",
      /** The legend of the faint ground under the records the Trace stores. */
      stored: "写入 Trace",
      /** A request the caller sends beside the stream (the interrupt). */
      besideStream: "流之外的请求",
      assembled: "消息解析结果",
      request: (n: number) => `Request ${n}`,
      thinking: (level: string) => `思考等级 ${level}`,
      streaming: "传输中",
      result: "结果",
      requests: (n: number) => `${n} 次 Request`,
      tokens: (n: string) => `${n} Token`,
    },

    /** A run's three levels as one bar chart (sections/amsp/structure.tsx). */
    structure: {
      title: "消息结构",
      subtitle:
        "一次运行嵌套三层，从长到短依次是：Task、每次向模型发出的 Request，以及填满每个 Request 的各条消息，每条止于它的完整记录。",
      figureLabel:
        "一次包含两轮工具调用的运行画在同一条时间轴上，按时长从长到短分三行。Task 从 task_begin 到 task_end。其下是三个 Request，各自从 request_begin 到 request_end。再下面是填满各个 Request 的消息，每条止于它的完整记录：第一个 Request 里是思考和一次工具调用，第二个里是第二次工具调用，第三个里是回答。相邻两个 Request 之间工具在运行，它的 tool_call_output 在下一个 Request 开始处完成。",
      /** The chart's row names, top to bottom. */
      levels: { task: "Task", request: "Request", message: "消息" },
      /** The figure in words: read out with it, and shown under it on a phone. */
      steps: [
        "task_begin 打开一个 Task，task_end 关闭它；[DONE] 时仍未闭合的 task_begin 说明运行没有走到终点。",
        "每个 Request 以带思考等级的 request_begin 开始，以 request_end 结束。",
        "消息先以 partial_* 片段流出（start、delta、stop），随后是它的完整记录，被打断的消息也一样。",
        "工具在调用完整后开始运行；它的 tool_call_output 在 request_end 之后才完成，下一个 Request 从它开始。",
      ],
      boundaries: "event_msg：Task 或 Request，从开始记录到结束记录",
      /** The Web App Trace view's names for the same colours, verbatim from packages/web's zh dictionary. */
      kinds: {
        thinking: "thinking：思考",
        text: "text：模型回复",
        tool_call: "tool_call：工具调用生成",
        tool_call_output: "tool_call_output：工具调用执行",
      },
      complete: "model_msg：消息先以 partial_* 片段流出（仅实时），止于它的完整记录，写入 Trace",
    },

    /** Every record field by field (sections/amsp/records.tsx), keyed by lib/amsp-vocabulary.ts and lib/amsp-records.ts. */
    records: {
      title: "每种记录，逐个字段",
      subtitle:
        "每条记录都是 Trace 里的一行，逐字节相同；partial_* 片段例外，只在实时流中出现。选一种记录，查看示例和它的全部字段。客户端忽略不认识的类型与字段。",
      choose: "选择一种记录",
      families: {
        envelope: "外壳",
        session: "Session",
        complete: "完整消息",
        partial: "片段",
        boundaries: "Task 与 Request",
        interventions: "中止、审批与 Hook",
        context: "上下文与工具",
        control: "控制帧",
      },
      stored: "写入 Trace",
      live: "仅实时",
      firstMessage: "随 Session 的首条消息送出",
      frame: "控制帧，不是记录",
      example: "示例",
      wire: "线上的样子",
      envelopeFields: "外壳字段",
      payloadFields: "payload 字段",
      head: { field: "字段", type: "类型", required: "必填", meaning: "含义", example: "示例值" },
      required: "必填",
      optional: "可选",
      frameNote: "控制帧不带 id：它不推进续传位置，也不会被重放。",
      frames: {
        ping: "流一打开即发送，因此是运行流的第一行；此后每 20 秒一次。",
        done: "运行流的最后一行。",
      },
      /** What a field means wherever it appears, unless the record has its own words for it. */
      common: {
        type: "payload 的种类。",
        role: "消息出自谁。",
        event_type: "片段所处的阶段：start、delta 或 stop。",
        tool_call_id: "所属工具调用的 id，用来把调用和它的输出配对。",
        fidelity: "提供方在回放时需要原样拿回的数据，按原样保存。",
        error_code: "机器可读的失败原因，跨版本稳定，客户端据此本地化。",
        error_message: "失败的原始文字，按原样展示。",
      },
      items: {
        envelope: {
          summary: "每条记录都套着同一个外壳，变化的只有 payload。",
          fields: {
            timestamp: "记录产生的时间，ISO 8601，UTC。",
            type: "session_meta、model_msg 或 event_msg。",
            payload: "记录本身，以它自己的 type 区分。",
            origin:
              "Subagent 的记录经过的子 Session 链，由外到内；主 Session 自己的记录没有这个字段。",
          },
        },
        session_meta: {
          summary:
            "一个模型上下文开启：模型、系统提示词、路径和来源。它是 Session 首条消息的流中第一条记录，也是每个 Trace 文件的第一行。",
          fields: {
            session_id: "Session 的 id；之后的请求带上它即可延续。",
            provider: "模型所属的提供方分组。",
            model_id: "发给提供方的模型 id。",
            model_context_window: '模型的上下文窗口，单位 Token；未配置时为 "unknown"。',
            system_prompt: "这个上下文使用的完整系统提示词。",
            agent_state: "Agent State 的绝对路径。",
            workspace: "Workspace 的绝对路径。",
            source:
              "谁开启了这个 Session：user、api、schedule、subagent、cli、company 或 workbench。",
          },
        },
        session_update: {
          summary:
            "Session 的一项设置发生变更，记下变更后的取值。目前只有一项：下一个上下文所用的模型，在会话内切换模型完成时写下，位于被离开的 Trace 文件末尾。",
          fields: {
            provider: "下一个上下文所用模型的提供方分组；与 model_id 成对出现。",
            model_id: "下一个上下文发给提供方的模型 id；与 provider 成对出现。",
          },
        },
        text: {
          summary: "一段完整文本：用户的输入，或模型的回复。",
          fields: {
            text: "文本内容。",
            sender: "用户侧文本的来源：用户、父 Agent、Harness 或服务器；缺省即用户。",
          },
        },
        thinking: {
          summary: "模型完整的一段思考。",
          fields: { thinking: "思考的文本。" },
        },
        tool_call: {
          summary:
            "模型发出的一次完整工具调用。若它所在的 Request 被提前截断，记录里是原样的参数，可能无法解析，这次调用也不会执行。",
          fields: { name: "工具名。", arguments: "参数，JSON 字符串。" },
        },
        tool_call_output: {
          summary: "工具的结果，会回传给模型。",
          fields: {
            output: "工具返回的文本。",
            images: "工具返回的图片，data URL 形式。",
            status:
              "结果的性质：completed（工具执行完毕）、fatal（调用失败）或 aborted（没有执行：被用户、策略或 Hook 拒绝；或在运行中被打断）。",
          },
        },
        image_url: {
          summary: "用户以 URL 发送的一张图片。",
          fields: { image_url: "网址，或 base64 的 data URL。" },
        },
        inline_data: {
          summary: "内联的字节，例如用户或模型给出的图片、音频。",
          fields: { data: "base64 编码的字节。", mime_type: "字节的媒体类型。" },
        },
        inline_thinking: {
          summary: "以内联字节表示的思考，例如图像模型用来思考的图片。",
          fields: { data: "base64 编码的字节。", mime_type: "字节的媒体类型。" },
        },
        partial_text: {
          summary: "回复在流式传输中的一段。",
          fields: { text: "这个片段新增的文本。" },
        },
        partial_thinking: {
          summary: "思考在流式传输中的一段。",
          fields: { thinking: "这个片段新增的思考。" },
        },
        partial_tool_call: {
          summary: "工具调用在流式传输中的一段。",
          fields: {
            name: "工具名，在 start 片段上出现。",
            arguments: "这个片段新增的那段参数 JSON。",
          },
        },
        partial_tool_call_output: {
          summary: "工具输出在流式传输中的一段。",
          fields: {
            output: "这个片段新增的输出。",
            images: "工具返回的图片，由一个片段整体带上。",
          },
        },
        task_begin: {
          summary: "开启一个 Task，即一次输入的整个运行；Task 的每条记录都在它之后。",
          fields: {},
        },
        task_end: {
          summary: "关闭这个 Task。只有 task_begin 没有 task_end，说明运行没有走到终点。",
          fields: {},
        },
        request_begin: {
          summary: "开启对模型的一次请求。",
          fields: { thinking_level: "这次请求实际使用的思考等级；没有传思考等级时缺省。" },
        },
        request_end: {
          summary: "关闭这次请求，并说明它如何结束。",
          fields: {
            status:
              "completed、aborted（这一轮没有提交）、retryable（在重试次数内会重试；输出达到上限被截断时 error_code 为 output_truncated）或 fatal；这是请求结束原因的唯一记录。",
            attempt: "这次尝试在重试中的序号；一次就成功时缺省。",
            retry_in_ms: "距下一次尝试的等待时间，只在引擎会重试时出现。",
          },
        },
        token_usage: {
          summary: "最近一次请求和整个 Session 到目前为止计入的 Token。",
          fields: {
            session: "Session 的累计数。",
            "session.cache_read": "从提供方缓存读取的输入 Token。",
            "session.cache_write": "写入缓存的输入 Token。",
            "session.output": "输出 Token，含思考。",
            "session.total": "计入的全部 Token。",
            "session.modalities":
              "按模态细分三项（text、image、video、audio，以及只在输出里的按次调用 tool），只在有非文本时出现。",
            request: "这次请求的计数。",
            "request.cache_read": "这次请求从缓存读取的输入 Token。",
            "request.cache_write": "这次请求写入缓存的输入 Token。",
            "request.output": "这次请求的输出 Token，含思考。",
            "request.total": "这次请求计入的全部 Token。",
            "request.modalities": "这次请求的按模态细分，规则同上。",
          },
        },
        abort: {
          summary: "运行被中止：调用方打断，或 Task 到达轮数上限。",
          fields: {
            error_code: "user_abort 表示被打断，max_turns 表示到达轮数上限。",
            error_message: "细节，例如到达的上限。",
            reason: "旧 Trace 里的文字原因；没有 error_code 时才读它。",
          },
        },
        approval_decision: {
          summary: "对一次需要审批的工具调用的答复。",
          fields: { decision: "allow、deny，或 forbidden（被项目的命令策略拒绝）。" },
        },
        hook: {
          summary: "Hook 在某个挂载点给出的答复。",
          fields: {
            hook: "挂载点：stop、pre_tool_use 或 user_prompt。",
            name: "Hook 注册的名字。",
            decision: "stop 点上为 continue 或 stop，工具调用前为 allow 或 deny。",
            reason: "Hook 写给人看的一行说明。",
            output: "Hook 自己的记录，只含标量。",
          },
        },
        compaction_begin: {
          summary: "上下文开始压缩。",
          fields: {
            reason: "原因：context、turns 或 manual。",
            mode: "summarize 或 discard。",
            context: "开始时上下文的 Token 数。",
            turns: "开始时 Session 累计的轮数。",
          },
        },
        compaction_end: {
          summary: "压缩结束。",
          fields: {
            reason: "原因：context、turns 或 manual。",
            mode: "summarize 或 discard。",
            status: "completed，或放弃的方式：aborted、retryable、fatal；未完成时保留原上下文。",
            attempt: "最后一次尝试的序号。",
          },
        },
        tool_list_ready: {
          summary: "Session 的工具定义，与发给模型的一致；在 MCP 服务器连接完成后送出。",
          fields: {
            tools: "全部工具定义。",
            "tools[].name": "工具名。",
            "tools[].description": "工具的用途。",
            "tools[].parameters": "参数，JSON Schema 形式。",
          },
        },
        mcp_connect_begin: {
          summary: "开始连接 MCP 服务器。",
          fields: { servers: "正在连接的服务器。" },
        },
        mcp_connect_end: {
          summary: "MCP 服务器连接结束，可能有部分失败。",
          fields: {
            status: "completed、fatal（有服务器失败并被跳过）或 aborted。",
            results: "每个服务器一条结果。",
            "results[].server": "服务器名。",
            "results[].transport": "stdio、http 或 sse。",
            "results[].status": "completed、fatal 或 aborted。",
            "results[].duration_ms": "连接与发现工具所用的时间。",
            "results[].tools": "发现的工具数，在 completed 时出现。",
            "results[].error_code":
              "失败原因：connect_failed、mcp_needs_setup 或 mcp_sign_in_required。",
            "results[].error_message": "失败的原始文字。",
          },
        },
        subagent: {
          summary: "在父 Session 的 Trace 里指向它启动的子 Session；只写入 Trace，不在流中发送。",
          fields: { session_id: "子 Session 的 id。" },
        },
      },
    },

    /** Two steps to a first run (sections/amsp/quickstart.tsx); the code is lib/amsp-quickstart.ts. */
    quickstart: {
      title: "从零到第一次运行",
      enable: {
        title: "打开 Agent 的 API",
        /** The Web App's labels, verbatim from packages/web's zh dictionary. */
        text: "在 PenguinHarness 中打开「智能体」，选中一个 Agent，进入「API」标签页，打开「开启 API 访问」，再点「新建密钥」。",
        link: "Agent API 使用指南",
      },
      run: {
        title: "运行它",
        label: "运行方式",
        typescript: "TypeScript",
        curl: "curl",
      },
      curl: {
        response: "响应",
        elided: "每条记录一个事件",
      },
    },

    links: {
      title: "继续阅读",
      items: {
        reference: { name: "AMSP 协议参考", text: "逐条说明每种记录与控制帧" },
        records: { name: "AMSP 记录", text: "每种记录的 payload 字段" },
        guide: { name: "Agent API 使用指南", text: "密钥、审批模式、路由与错误" },
        npm: { name: "@prismshadow/amsp", text: "npm 上的 SDK，适用于 Node 24 与浏览器" },
        source: { name: "源码", text: "packages/amsp，Apache-2.0" },
      },
    },
  },
};

/** Dictionary shape (constrains the English dictionary so keys line up). */
export type Strings = typeof zh;

/**
 * Runtime active dictionary (live binding): the locale Provider calls setActiveStrings
 * to switch before render, and remounts the whole tree keyed by locale so every `S.x`
 * read reflects the current language.
 */
export let S: Strings = zh;

export function setActiveStrings(next: Strings): void {
  S = next;
}
