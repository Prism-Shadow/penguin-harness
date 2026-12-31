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
    // The headline changes only on the product owner's explicit words.
    positioning: "开放的 RSI\u00a0自部署平台",
    /** One short line under the positioning, in plain text. */
    tagline: "一句话研发 AI 智能体，数据自主可控，部署成本更低",
    downloadCta: "下载桌面版",
    productHuntBadge: "PenguinHarness Product Hunt 徽章",
    watcha: "观猹",
    watchaBadge: "PenguinHarness 观猹徽章",
    cliInstall: "命令行安装",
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
  },

  copy: {
    copy: "复制",
    copied: "已复制",
  },

  /** RSI Loop: its heading; the words in its figure are in sections/trace-loop/strings.ts. */
  rsiLoop: {
    /** The heading in two tones: the point, then the rest of the sentence. */
    title: "RSI\u00a0Loop：让你的\u00a0Agent\u00a0越用越强",
    lead: "RSI 即递归自我改进：多个评估 Agent 同时读 Trace 打分，优化 Agent 找出失分原因，分数提高才升级。",
  },

  /** What the same tasks cost (sections/results); the figures are lib/benchmark-data.ts. */
  results: {
    title: (least: number, most: number) =>
      `效果对比：成本为同类产品的\u00a01/${most}\u00a0至\u00a01/${least}`,
    lead: "相同任务，各用常用模型，按官方价格计费。",
    product: "产品与模型",
    cost: "成本",
    accuracy: "准确率",
    tokens: "Token 用量",
    data: {
      name: "复杂数据分析",
      tasks: "15 项任务，单次运行",
      finding: "PenguinHarness 准确率为三者最高。",
    },
    code: {
      name: "代码任务",
      tasks: "40 项任务，各运行 2 次",
      finding: "准确率与 OpenAI Codex 持平，低于 Claude Code。",
    },
    method: "成本与 Token 用量为全套任务合计，按官方价格估算；准确率取全部运行结果。",
    all: "完整测试结果",
  },

  scenarios: {
    title: "行业应用：已在企业生产环境中运行",
    lead: "体检报告质控，产线设备巡检。",
    items: [
      {
        title: "体检报告质控",
        alt: "体检中心的 CT 检查室",
        body: "一家体检机构的报告质控 Agent 运行在本地 Qwen3 14B 上，数据不出机房。",
        measures: [
          { value: "30 份", label: "每分钟完成的报告质控" },
          { value: "30 分钟", label: "此前人工审核一轮" },
        ],
      },
      {
        title: "产线设备巡检",
        alt: "自动化半导体生产线",
        body: "一家制造商的巡检 Agent 同时运行于多条产线，全天候监测设备，出现异常时优先自动恢复。",
        measures: [
          { value: "65%", label: "停机时间下降" },
          { value: "约 2 倍", label: "产出提升" },
        ],
      },
    ],
  },

  quickstart: {
    title: "安装方式",
    lead: "桌面版开箱即用，服务器一行命令。",
    chooseInstall: "选择安装方式",
    tabs: { desktop: "桌面版", install: "命令行" },
    desktop: {
      title: "桌面版",
      desc: "内置本地服务与完整界面，无需配置运行环境。支持 macOS、Windows 与 Linux。",
      cta: "下载桌面版",
      steps: ["下载对应系统的安装包", "打开应用，按引导配置模型", "描述需求，生成第一个 AI 应用"],
    },
  },

  /** The arrows under a row of cards (components/slider). */
  slider: { back: "上一项", on: "下一项" },

  /** User voices (sections/voices); the posts themselves are in posts.ts. */
  voices: {
    title: "用户评价",
    lead: "来自公开平台的真实反馈。",
    original: "查看原文",
    translated: "译文：",
  },

  /** Every answer is taken from the page of the docs it links to: change them together. */
  faq: {
    title: "常见问题",
    lead: "部署、模型、数据与费用。",
    items: [
      {
        question: "PenguinHarness 是什么？",
        answer:
          "PenguinHarness 是开源的 Agent 平台，可部署在自己的电脑或服务器上。Agent 应用的开发、运行、评分与优化在同一套系统中完成。",
        page: { name: "产品介绍", path: "introduction/" },
      },
      {
        question: "是否需要编程基础？",
        answer:
          "不需要。桌面版提供完整界面，以对话描述需求即可生成应用，全程无需终端；开发者另有命令行、SDK 与 API 可用。",
        page: { name: "快速开始", path: "quickstart/" },
      },
      {
        question: "RSI Loop 做什么，需要准备什么？",
        answer:
          "RSI Loop 以一组测试题为 Agent 评分，据此修改 AGENTS.md 或 Skill，仅在评分提升时保留新版本，模型保持不变。所需的是一个可用的模型和一组测试题，测试题可由 AI 生成。",
        page: { name: "自我进化", path: "self-improvement/" },
      },
      {
        question: "支持哪些模型？",
        answer:
          "支持 1,000 多个在线与本地模型，使用自己的 API Key 接入。本地模型可通过 vLLM 等兼容 OpenAI 协议的服务连接。",
        page: { name: "模型与 Provider", path: "models/" },
      },
      {
        question: "数据存放在哪里？",
        answer:
          "对话、配置与密钥存放在运行 PenguinHarness 的设备上，默认目录为 ~/.penguin/data。对话内容会发送至所选的模型服务；使用本地模型时，无需发送给外部模型厂商。",
        page: { name: "安全模型", path: "security/" },
      },
      {
        question: "支持哪些系统？",
        answer:
          "桌面版支持 macOS 11 及以上、Windows 10 及以上（x64）和 Linux（x64）。服务器可通过一行命令或 Docker 部署。",
        page: { name: "安装说明", path: "quickstart/" },
      },
      {
        question: "如何收费？",
        answer:
          "PenguinHarness 采用 Apache 2.0 协议开源，免费使用。模型费用由模型厂商收取，用量与估算费用可在成本中心查看。",
        page: { name: "成本中心", path: "usage/" },
      },
      {
        question: "与 Claude Code、Codex 有何不同？",
        answer:
          "Claude Code 与 Codex 是编程 Agent；PenguinHarness 是开发、运行并持续优化多个 Agent 应用的平台，模型可自由选择。在两者中配置好的 Agent 可以迁移过来。",
        page: { name: "迁移 Agent", path: "agents/" },
      },
      {
        question: "是否适合部署在企业服务器上？",
        answer:
          "适合。系统支持多用户登录，并按 Project 划分成员权限。服务默认仅监听本机，对外开放时应置于 HTTPS 反向代理之后。",
        page: { name: "Web App 部署", path: "web-app/" },
      },
      {
        question: "如何添加插件？",
        answer: "在「插件市场」中选择插件并安装到 Agent。内置插件无需下载，断网时也能安装。",
        page: { name: "技能与插件", path: "skills/" },
      },
    ],
  },

  updates: {
    title: "最新动态",
    lead: "产品发布与实践文章。",
    all: "全部文章",
  },

  community: {
    title: "加入社区",
    lead: "交流使用经验，参与项目开发。",
    items: {
      discord: { name: "Discord", desc: "与团队及其他开发者交流" },
      x: { name: "X（Twitter）", desc: "产品更新与发布消息" },
      wechat: { name: "微信群", desc: "中文交流群" },
      github: { name: "GitHub", desc: "源码、Issue 与 PR" },
    },
  },

  /** The command line's part of the download page (sections/command-line.tsx). */
  commandLine: {
    title: "命令行安装",
    lead: "适用于开发机、服务器与私有化环境。",
    chooseLaunch: "选择启动方式",
    tabs: {
      web: "Web 界面",
      cli: "终端",
    },
    install: {
      title: "一行命令安装",
      desc: "安装包自带运行时，不依赖系统中的 Node.js。",
      osLabel: "选择操作系统",
      onlineTitle: "在线安装",
      offlineTitle: "离线安装包",
      offlineDesc: "在联网设备下载安装包，复制到离线设备后安装。",
      offlineCommand: "展开离线安装命令",
    },
    web: {
      title: "启动 Web 界面",
      desc: "启动本地服务并自动打开 Web 界面，适合服务器部署与远程访问。",
      command: "penguin web   # 打开 http://127.0.0.1:7364",
      steps: ["完成命令行安装", "运行 penguin web", "按终端提示登录并配置模型"],
    },
    cli: {
      title: "在终端运行 Agent",
      desc: "进入交互式对话，或将单次任务接入脚本与自动化流程。",
      command: `penguin chat

# 或执行单次任务
penguin run --message "分析 data.csv，输出季度销售额"`,
    },
    localNote: "桌面端、Web UI 与 CLI 共用 ~/.penguin/data；切换入口不会迁移或复制数据。",
  },

  footer: {
    tagline: "开放的 RSI 自部署平台",
    product: "产品",
    resources: "资源",
    community: "社区",
    wechat: "微信群",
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
      "PenguinHarness 的技术全览图：各模块及其对应的代码、数据、命令和 Skill，以及各仓库收录的内容。让你的 Agent 快速了解项目全貌。",
    lead: "PenguinHarness 的技术全览图，让你的 Agent 快速了解项目全貌",
    /** What an Agent is handed to read the whole map and explain how to look after it. */
    prompt: {
      title: "让 Agent 讲解如何维护这个项目",
      copy: "复制给 Agent",
      text: (url: string) =>
        `请读完 ${url} 。这是 PenguinHarness 的技术全览：有哪些模块，每个模块对应的项目代码、数据文件、CLI 命令和 Skill，应遵守的原则，以及各仓库收录的内容。然后告诉我：\n1. 各仓库的职责，以及一处改动应落在哪个仓库、哪个文件夹。\n2. 修改一个模块前应读哪份 Skill、遵守哪条原则，修改后用哪个场景检验质量、成本与速度。\n3. 目前哪些内容占用 Agent 上下文最多，应优先精简哪一处。\n最后询问我想修改什么。开始开发时，按文中「搭建开发环境」一节操作。`,
    },
    /** The buttons of a canvas. */
    canvas: {
      label: "PenguinHarness 架构画布",
      in: "放大（+）",
      out: "缩小（-）",
      /** On the button that shows the percentage. */
      actual: "缩放到 100%",
      fit: "显示全图（0）",
      fitShort: "全图",
      full: "全屏（F）",
      leave: "退出全屏（F）",
    },
    /** All on the canvas: the modules, the trees, the official plugins and the repositories. */
    board: {
      title: "PenguinHarness 架构",
      how: "指向或点击模块、插件，查看对应的代码、数据、命令与 Skill",
      engine: {
        title: "Agent 引擎",
        /** What it does over and over. */
        loop: ["模型推理", "调用工具", "返回结果"],
      },
      /** On the line between a layer and the engine. */
      links: { talk: "任务", extensions: "扩展", manage: "读写", tools: "调用" },
      /** The official plugins, by where each takes effect. */
      shipped: {
        title: "官方插件",
        from: "随安装包提供",
        others: "其余从插件市场下载",
        groups: {
          "default-agent": "默认 Agent 自动安装",
          "system-agent": "系统 Agent",
          "on-demand": "按需启用",
        },
      },
      /** The trees, each with its one number: what it is of stands before it. */
      trees: {
        files: { title: "项目代码", of: "", unit: "行" },
        data: { title: "数据文件", of: "新装", unit: "" },
        cli: { title: "CLI", of: "输出", unit: "字符" },
        skills: { title: "Skill", of: "", unit: "字符" },
      },
      /** The last row of a level, for its smallest entries. */
      rest: (count: number) => `其余 ${count} 项`,
      inside: (name: string) => `展开 ${name}`,
      /** Of an entry of a tree: the modules that have something in it. */
      usedBy: (modules: string) => `相关模块：${modules}`,
      usedByMany: (count: number) => `相关模块 ${count} 个`,
      and: "、",
      unowned: "不属于单一模块",
      /** Of a plugin. */
      noModule: "没有对应的模块",
      outside: "代码在其他仓库",
      /** In place of a module's share of a tree. */
      shared: "与其他模块共用",
      later: "使用后产生",
      none: "无",
      repositories: "代码仓库",
      /** A relation of two repositories as text, where there is no room for an arrow. */
      to: (label: string, name: string) => `${label} → ${name}`,
      from: (label: string, name: string) => `${name} → ${label}`,
    },
    /** Whether each module has its three documents. */
    checklist: {
      title: "文档与镜像检查",
      /** Beside the title, of all the ticks below. */
      covered: (done: number, of: number) => `已覆盖 ${done}/${of}`,
      documents: "文档",
      module: "模块",
      readers: { person: "用户文档", developer: "Agent 开发文档", agent: "Agent 使用文档" },
      none: "缺",
      downloads: "外部下载",
      download: "下载内容",
      mirror: "默认带国内镜像",
      fallback: "失败自动切换",
      proof: (download: string, check: string) => `${download}：${check}，查看代码`,
    },
    scenarios: {
      title: "场景目标",
      /** Beside the title. */
      goal: "质量更高，成本更低，速度更快",
      needs: "准备",
      see: "预期结果",
      cleanUp: "清理",
      and: "、",
      /** The newest version against the one before it, or against the one named. */
      change: (by: string, version?: string) => `较${version ? ` ${version} ` : "上一版"} ${by}`,
      points: (n: string) => `${n} 个百分点`,
      same: "持平",
      /** What the colour of a change says. */
      clear: { better: "更好", worse: "更差", unclear: "变化在单次运行的波动范围内" },
      copy: "复制给 Agent",
      metrics: {
        quality: { title: "质量", means: "通过的步骤占全部步骤的比例，越高越好" },
        cost: { title: "成本", means: "单次运行的费用，越低越好" },
        speed: { title: "速度", means: "单次运行的耗时，越短越好" },
      },
      seconds: (n: string) => `${n} 秒`,
      unmeasured: "未测",
      /** The version that the next release will be. */
      next: "下一版",
      /** A sparkline read out: every version and its value. */
      history: (metric: string, points: string) => `${metric}：${points}`,
      open: (what: string) => `${what}，查看各版本数据`,
      metric: "指标",
      close: "关闭",
      runs: { version: "版本", date: "日期", steps: "通过的步骤", cost: "成本", time: "耗时" },
      how: (model: string) =>
        `由脚本在真实浏览器中执行上述步骤，Agent 使用的模型为 ${model}。成本按标价计算。图中各版本的质量按全部运行计算，成本与耗时取中位数。`,
    },
    copied: "已复制",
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
