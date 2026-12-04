/**
 * English dictionary (constrained by the `Strings` type to the same shape as zh):
 * locale switching goes through the shared SiteLocaleProvider (app.tsx). Marketing copy uses
 * lowercase `agent`; preserve the established casing of Workspace, Token, Task, Skill, Trace,
 * and other terms.
 */
import type { Strings } from "./strings";

export const en: Strings = {
  siteName: "PenguinHarness",
  backToTop: "Back to top",

  announcement: {
    label: "Announcements",
    prev: "Previous announcement",
    next: "Next announcement",
    release0221:
      "PenguinHarness 0.2.21: your own browser on remote machines, the Self-Evolution Workbench as a plugin — see release notes",
    penguinGo: "Penguin Go official Token packs are live: 50% off every Gemini model",
  },

  nav: {
    home: "Home",
    blog: "Blog",
    download: "Download",
    plugins: "Plugins",
    benchmarks: "Benchmarks",
    leaderboards: "Leaderboards",
    rfcs: "RFCs",
    amsp: "AMSP",
    rsiApi: "RSI API",
    docs: "Docs",
    gallery: "Theme Packs",
    more: "More",
    github: "GitHub",
    openMenu: "Open menu",
    closeMenu: "Close menu",
  },

  theme: {
    label: "Theme",
    light: "Light",
    dark: "Dark",
    system: "System",
  },

  lang: {
    label: "Language",
    zh: "中文",
    en: "English",
    system: "System",
  },

  hero: {
    positioning: {
      growthLead: "From ",
      growth: "Vibe-Coding",
      separator: " ",
      reachLead: "to ",
      reach: "Vibe-Finetuning",
    },
    subtitle: "Unified Self-Evolving Foundation for Millions of AI Apps.",
    downloadCta: "Download desktop",
    productHuntBadge: "PenguinHarness on Product Hunt",
    watcha: "Watcha",
    watchaBadge: "PenguinHarness Watcha badge",
    cliInstall: "Command-line install",
    stats: [
      { value: "Cross-platform", label: "Linux, Windows, macOS" },
      { value: "100% open source", label: "Apache 2.0 licensed" },
      {
        value: "First self-improving harness",
        label: "A native agent self-evolution engine",
      },
    ],
    supportedModelsLabel: "Supported Models",
    supportedModelsMore: "and more",
    algorithmsLabel: "RSI Algorithms",
    benchmarksLabel: "Benchmarks",
    benchmarkKinds: {
      dataAnalysis: "Data analysis",
      softwareEngineering: "Software engineering",
      businessAutomation: "Business automation",
      scientificResearch: "Scientific research",
      terminalTasks: "Terminal tasks",
      agentSelfEvolution: "Agent self-evolution",
    },
    externalLink: {
      title: "You're about to open an external link",
      body: "This link goes to a site outside PenguinHarness and opens in a new tab:",
      cancel: "Cancel",
      open: "Open link",
    },
  },

  install: {
    linux: "Linux",
    macos: "macOS",
    windows: "Windows",
    online: "Online install",
    offline: "Offline package",
    offlineNote:
      "Every GitHub Release attaches one package per target (Linux / macOS in x64 and arm64, Windows in x64) and the same file serves online and offline installation. Each package seals the program payload, its SHA256 checksum and the installer: download that one file on a networked machine, copy it to the target, extract once and install with no network at all.",
    offlineHints: {
      linux: "On arm64 machines, use penguin-linux-arm64.tar.gz.",
      macos: "Apple silicon uses the arm64 package; on Intel, use penguin-darwin-x64.tar.gz.",
      windows: "After unzipping you can also just double-click install.cmd.",
    },
    offlineRelease: "Download offline packages from GitHub Releases",
    desktopNote:
      "Already on the desktop app? A CLI install shares the same local data with it, and the two can be used side by side.",
    desktopPage: "Go to the desktop download page",
  },

  download: {
    title: "Download the desktop app",
    recommended: "Your system",
    platforms: {
      mac: { name: "macOS", require: "macOS 11 or later, dmg disk image (pick your chip)" },
      windows: { name: "Windows", require: "Windows 10 or later (x64), NSIS installer" },
      linux: {
        name: "Linux",
        require: "x64 — AppImage runs in place, deb goes to your package manager",
      },
    },
    speed: {
      title: "Automatically pick the fastest source",
      subtitle:
        "The page checks reachability first, then measures speed in the background. Download buttons do not wait for the full test.",
      github: "GitHub Releases",
      githubHint: "Global source",
      oss: "OSS mirror",
      ossHint: "Optimized for mainland China",
      testing: "Testing",
      skipped: "Not tested",
      unreachable: "Unavailable",
      belowFloor: "Too slow to measure",
      selected: "Current download route",
      automatic: "Automatic",
      manual: "Manual",
    },
    statusProbing: "Finding a download source that answers …",
    statusRefining: "Still comparing the two sources — the faster one takes over on its own.",
    statusOss: (version: string) =>
      `Connected to the OSS mirror (${version}) — downloads are served from the mirror.`,
    statusGithub: "Downloads point at the latest GitHub Release.",
    altGithub: "Download from GitHub instead",
    altOss: "Use the OSS mirror instead",
    checksums: "Checksums (SHA256SUMS.desktop)",
    allReleases: "Open GitHub Releases",
    /**
     * First-launch FAQ. The macOS builds are Developer ID signed and notarized and the
     * Windows installers are Authenticode signed, so those two platforms have nothing to
     * unblock; the Linux AppImage's execute bit is the one item left, pre-expanded for a
     * Linux visitor.
     */
    faq: {
      title: "First-launch FAQ",
      intro:
        "The macOS builds are Developer ID signed and notarized, and the Windows installers are Authenticode signed, so neither platform needs a first-launch unblock. Linux is the one exception.",
      linux: {
        question: "Nothing happens when double-clicking the AppImage on Linux?",
        answer:
          "Browsers download AppImages without the execute permission. Grant it once and the app starts normally from then on (the deb package installs through the package manager and is not affected):",
      },
    },
    cliHint: "Just need the CLI, or the Web UI in a browser?",
    cliHintLink: "See the quick start",
  },

  copy: {
    copy: "Copy",
    copied: "Copied",
  },

  live: {
    open: "Open in Theme Packs",
    loading: "Loading the live demo…",
    playDemo: "Play demo",
    stopDemo: "Stop demo",
    evolutionFrame: "A self-evolution round in a conversation (live demo)",
  },

  selfImprove: {
    workbench: {
      title: "Self-Evolution Workbench",
      agents: "Agent",
      stages: ["Evaluate", "Improve", "Retest", "Next round"],
      activeStages: ["Evaluating", "Improving", "Retesting", "Next round"],
      tasks: [
        { name: "Coverage Review", task: "Cross-check claims against policy terms" },
        { name: "Service Ticket Resolution", task: "Verify and resolve pending tickets" },
        { name: "Financial Control", task: "Reconcile accounts at close" },
        { name: "Court Clerk Operations", task: "Verify case filings and organize records" },
      ],
    },
    toolkit:
      "An RSI toolkit changes your agent’s harness (its prompts and Skills) while the model stays fixed, and measures every change on a Benchmark.",
    evaluate: "Evaluate",
    optimize: "Optimize",
    title: "Self-evolution for any agent",
    subtitle:
      "One sentence starts the loop: a Teacher Agent automatically evaluates and tunes other agents' prompts and Skills.",
    nodeOptimizer: "Optimizer",
    nodeEvaluator: "Evaluator × N",
    nodeTarget: "Tested agent",
    edgeSpawn: "dispatch in parallel",
    edgeFeedback: "scores & Traces",
    edgeBench: "run & score each case",
    edgeImprove: "edit AGENTS.md, a Skill or config",
    noteOld: "snapshot before editing",
    noteNew: "kept only if the score is higher",
    sampleTrends: "Evolution trends",
    trends: [
      { label: "Accuracy", hint: "out of 100" },
      { label: "Cost", hint: "per run" },
      { label: "Duration", hint: "per run" },
    ],
    diagramLabel:
      "One round of self-evolution: the Optimizer runs agent-optimization and dispatches Evaluator subagents running agent-evaluation. They run the tested agent on each Benchmark case and score it. From the scores and Traces, the Optimizer edits version N into version N+1. Version N+1 is kept only if its score is higher. Version N is saved as a snapshot before it is edited.",
  },

  quickstart: {
    title: "Install PenguinHarness",
    subtitle:
      "The desktop app works as soon as it's installed; the command line gives the Web UI or terminal.",
    stepOne: "Step one",
    chooseInstall: "Choose an installation method",
    stepTwo: "Step two",
    chooseLaunch: "Choose how to start",
    tabs: {
      desktop: "Desktop app",
      install: "CLI install",
      web: "Start Web UI",
      cli: "Start CLI",
    },
    desktop: {
      title: "Desktop app: ready when it opens",
      desc: "The local server and full Web UI are built in, with no runtime setup and no terminal process to keep alive.",
      cta: "Choose your system and download",
      steps: [
        "Download the installer for your system",
        "Open PenguinHarness and follow the model setup",
        "Describe your first AI app in one sentence",
      ],
    },
    install: {
      title: "Install PenguinHarness with one command",
      desc: "Made for developer machines, servers, and private environments. The bundle includes its runtime and does not depend on system Node.js.",
      osLabel: "Choose an operating system",
      onlineTitle: "Online install",
      offlineTitle: "Offline packages",
      offlineDesc:
        "Download the package for the target system on a connected machine, then copy it to the offline machine to install.",
      offlineCommand: "Show offline install commands",
    },
    web: {
      title: "Use the full interface in your browser",
      desc: "This starts the local service and opens the Web UI, a good fit for servers and remote access.",
      command: "penguin web   # opens http://127.0.0.1:7364",
      steps: [
        "Complete the command-line install",
        "Run penguin web",
        "Follow the terminal prompt to sign in and configure a model",
      ],
    },
    cli: {
      title: "Run an agent directly from the terminal",
      desc: "Start an interactive conversation or connect a one-off task to scripts and automated workflows.",
      command: `penguin chat

# Or run one task
penguin run --message "Analyze data.csv and summarize quarterly sales"`,
    },
    localNote:
      "Desktop, Web UI, and CLI share ~/.penguin/data; switching entry points never moves or copies your data.",
  },

  cases: {
    os: "Build a self-evolving Harness OS",
    subtitle:
      "One sentence turns an idea into an app that keeps iterating, and can be shared through the app market.",
    workspace: {
      title: "App Center",
      project: "Harness OS",
      builderLabel: "A2APP Builder",
      generating: "Generating app…",
      installing: "Installed in Harness OS",
      newFolder: "New folder",
      createWithAi: "Create with AI",
      prompts: {
        competitor:
          "Build a competitor watch app: check rival sites daily and summarize what changed",
        inventory: "Create an inventory app: scan items in and out and warn when stock runs low",
        weekly:
          "Build a weekly report app: read this week’s commits and tickets into a one-page report",
        monitor: "Create a brand monitor app: follow brand keywords and alert on negative mentions",
        quotes:
          "Build a quote builder app: pick products and quantities and export the quote as a PDF",
        audit: "Create a security audit app: scan dependencies on a schedule and list the fixes",
        alerts: "Build an ops alerts app: group monitoring alerts and suggest likely causes",
        tutor:
          "Create a study coach app: turn missed questions into similar exercises with worked answers",
        contracts:
          "Build a contract ledger app: record each contract’s amount and end date and remind before renewal",
      },
      apps: {
        docs: "Document Q&A",
        investment: "Investment Analyst",
        legal: "Legal Assistant",
        slides: "AI Slides",
        images: "Image Studio",
        support: "Support",
        expenses: "Expense log",
        terminal: "Terminal",
        browser: "Browser",
        meetings: "Meeting Notes",
        data: "Data Analyst",
        board: "Project Board",
        review: "Code Review",
        mail: "Mail Assistant",
        sales: "Sales Dashboard",
        hiring: "Resume Screening",
        translate: "Translator",
        planner: "Planner",
        competitor: "Competitor Watch",
        inventory: "Inventory",
        weekly: "Weekly Report",
        monitor: "Brand Monitor",
        quotes: "Quote Builder",
        audit: "Security Audit",
        alerts: "Ops Alerts",
        tutor: "Study Coach",
        models: "Models",
        plugins: "Plugins",
        machines: "Machines",
        usage: "Cost Center",
        contracts: "Contract Ledger",
      },
    },
  },

  pillars: {
    title: "Lean agent architecture",
    subtitle: "When an agent improves, its files change, not the model.",
    root: "PenguinHarness",
    diagramLabel:
      "PenguinHarness branches into AMSP, the Penguin SDK and Agent State, each leading to one card below",
    items: [
      {
        concept: "AMSP",
        title: "Simplest is the best",
        desc: "The engine streams AMSP records, the Trace stores them, the Web App renders them, the Agent API serves them. No second format.",
        link: "AMSP records",
      },
      {
        concept: "Penguin SDK",
        title: "Harness for building agents",
        desc: "Tasks run on @prismshadow/penguin-core, also on npm. With the penguin-sdk Skill an agent builds a standalone app, such as a RAG app.",
        link: "SDK quick start",
      },
      {
        concept: "Agent State",
        title: "Harness for recursive self-improvement",
        desc: "Its prompt, Skills and settings are files in its Agent State. Self-evolution edits them and snapshots each version first.",
        link: "Configuration reference",
      },
    ],
  },

  compare: {
    title: "Every piece included",
    subtitle: "An agent library runs only the loop that calls the model and its tools.",
    library: {
      name: "Agent library",
      mode: "You build each piece",
      note: "You build the interface, run records, scoring and API.",
    },
    penguin: {
      name: "PenguinHarness",
      mode: "Already built",
      note: "Web App, Traces, the Self-Evolution Workbench with built-in Benchmarks, self-evolution toolkits, Agent API, sandbox.",
    },
  },

  scenarios: {
    title: "Two agents in production",
    subtitle: "Two companies had PenguinHarness build agents that now run in production.",
    items: [
      {
        title: "Screening-report QC",
        alt: "A CT scanner room at a health screening center",
        body: "A health-screening group's report-QC agent runs on a local Qwen3 14B, so data never leaves the facility. A review round that took 30 minutes by hand now clears 30 reports a minute.",
      },
      {
        title: "Production-line inspection",
        alt: "An automated semiconductor production line",
        body: "A manufacturer's inspection agent runs across multiple live lines, watching equipment around the clock. It tries automated recovery first when something goes wrong. Downtime fell 65% and output roughly doubled.",
      },
    ],
  },

  benchmark: {
    title: "Accuracy on par with Claude Code, OpenAI Codex, at a fraction of the cost",
    subtitle:
      "Each product runs on the model it is usually paired with; we compare accuracy, Tokens used and cost.",
    higherBetter: "higher is better",
    lowerBetter: "lower is better",
    dimScore: "Accuracy",
    dimTokens: "Tokens",
    dimCost: "Cost",
    dataTitle: "Complex data analysis",
    dataDesc:
      "Best accuracy: 66.67% against 53.33% for both rivals, at 1/35 of OpenAI Codex's cost and 1/70 of Claude Code's.",
    dataFootnote:
      "15 complex data-analysis tasks, one run each. Tokens and cost are suite totals, estimated at official pricing.",
    codeTitle: "Coding tasks",
    codeDesc:
      "Ties OpenAI Codex on accuracy (71.25%), trails Claude Code (86.25%), at 1/58 and 1/39 of their cost.",
    codeFootnote:
      "40 coding tasks, two runs each, with accuracy over all 80 outcomes. Tokens and cost are suite totals, estimated at official pricing.",
    colFramework: "Framework",
    colModel: "Model",
    colAccuracy: "Accuracy (%)",
    colTokens: "Tokens (M)",
    colCost: "Cost ($)",
  },

  updates: {
    title: "Latest updates",
    all: "All posts",
  },

  community: {
    title: "Join the community",
    subtitle: "Ask a question, or open an Issue or a PR.",
    items: {
      discord: { name: "Discord", desc: "Talk with the team and other developers." },
      x: { name: "X (Twitter)", desc: "Product updates and releases." },
      wechat: { name: "WeChat group", desc: "The Chinese-language group." },
      github: { name: "GitHub", desc: "Source code, Issues and PRs." },
    },
  },

  cta: {
    title: "Run your first self-evolution round",
    subtitle: "Every version is scored and snapshotted; a worse one rolls back in one step.",
    download: "Download the desktop app",
    quickstart: "Get started",
    docs: "Read the docs",
  },

  footer: {
    tagline: "Out-of-the-Box RSI Framework.",
    product: "Product",
    resources: "Resources",
    quickstart: "Quick start",
    cases: "Cases",
    blog: "Blog",
    repo: "GitHub repository",
    docs: "Documentation",
    releases: "Releases",
    license: "Apache-2.0 License",
    copyright: "© 2026 Prism Shadow. Open source under Apache-2.0.",
  },

  hub: {
    source: "Source",
    searchPlaceholder: "Search by name, summary or author",
    clearSearch: "Clear search",
    all: "All",
    sortLabel: "Sort",
    sortLatest: "Recently updated",
    sortName: "Name",
    empty: "Nothing matches. Clear the search or the filters to see more.",
    clearFilters: "Clear filters",
    count: (n: number) => `${n}`,
    listSeparator: ", ",
    viewSource: "View on GitHub",
    details: "Details",
    pageTitle: (name: string) => `${name} | PenguinHarness`,
    notFound: "Nothing here. It may have been renamed or removed.",
    backToList: "Back to the list",
    /** The detail page's back control, for assistive technology: its visible text is the list's name. */
    backTo: (list: string) => `Back to ${list}`,
    meta: {
      author: "Author",
      version: "Version",
      license: "License",
      category: "Category",
      package: "npm package",
      preinstall: "Preinstalled on new agents",
      yes: "Yes",
      no: "No",
      status: "Status",
      updated: "Updated",
      tasks: "Tasks",
    },
    status: { published: "Published", draft: "Draft" } as Record<string, string>,
    references: "References",
    plugins: {
      title: "Plugins",
      description:
        "The PenguinHarness plugin library: self-evolution toolkits, Skills, Hooks and workbenches.",
      directoryUnavailable: "The plugin directory could not be loaded.",
      retryDirectory: "Retry",
      facetCategory: "Category",
      facetContents: "Contents",
      facetAuthor: "Author",
      categories: {
        rsi: "Agent Self-Evolution",
        "office-productivity": "Office Productivity",
        "software-development": "Software Development",
        "ai-app-development": "AI App Development",
        "learning-life": "Learning & Life",
        utilities: "Utilities",
        entertainment: "Entertainment",
        sandbox: "Agent Sandbox",
        other: "Other",
      } as Record<string, string>,
      contents: { skills: "Skills", hooks: "Hooks", workbenches: "Workbenches" },
      about: "About",
      quickStart: "Quick start",
      quickStartSkills: "Skills it selects",
      skills: "Skills",
      hooks: "Hooks",
      workbenches: "Workbenches",
      extensions: "Hooks and workbenches",
      skillCount: (n: number) => (n === 1 ? "1 Skill" : `${n} Skills`),
      preinstalled: "Preinstalled",
      /** The market's curation: the carousel's eyebrow and a card's tag. */
      selected: "Selected",
      /** The selected carousel's accessible name. */
      selectedPlugins: "Selected plugins",
      viewDetails: "View details",
      layoutLabel: "Plugin layout",
      cardsLayout: "Card view",
      listLayout: "List view",
      sortSelected: "Selected first",
      screenshots: "Screenshots",
      whatItInstalls: "What it installs",
      downloadPlugin: "Download plugin",
      getPenguin: "Get PenguinHarness",
      source: "Source",
      carousel: {
        previous: "Previous",
        next: "Next",
        pause: "Pause rotation",
        play: "Resume rotation",
        position: (index: number, count: number) => `${index} of ${count}`,
      },
      /** The leaderboards whose entries ran a plugin (an RSI toolkit's algorithm). */
      measuredBy: "Leaderboards that measured it",
      /** A part's kind on a plugin's page, under "What it installs". */
      partKinds: { skill: "Skill", hook: "Hook", workbench: "Workbench" },
    },
    benchmarks: {
      title: "Benchmarks",
      description: "PenguinHarness benchmarks: the tasks and rubrics agents are measured on.",
      facetTimeout: "Time limit per task",
      timeout: {
        short: "Up to 15 minutes",
        hour: "Up to 1 hour",
        long: "Over 1 hour",
        none: "No limit",
      } as Record<string, string>,
      facetLeaderboard: "Leaderboards",
      onLeaderboard: "On a leaderboard",
      facetStatus: "Status",
      facetAuthor: "Author",
      taskCount: (n: number) => (n === 1 ? "1 task" : `${n} tasks`),
      about: "About",
      tasks: "Tasks",
      budget: { timeout: "Time", cpus: "CPU", ram: "Memory", disk: "Disk", gpus: "GPU" },
      minutes: (n: number) => `${n} min`,
      hours: (n: number) => (n === 1 ? "1 hour" : `${n} hours`),
      cores: (n: number) => (n === 1 ? "1 core" : `${n} cores`),
      gigabytes: (n: number) => `${n} GB`,
      cards: (n: number) => (n === 1 ? "1 card" : `${n} cards`),
      unlimited: "No limit",
      leaderboards: "Leaderboards that use it",
      taskParts: "Task contents",
      statement: "Statement",
      rubric: "Rubric",
      data: "Data",
      instruction: "Instruction given to the agent",
      files: (n: number) => (n === 1 ? "Files (1)" : `Files (${n})`),
      allFiles: (n: number) =>
        n === 1 ? "View the file on GitHub" : `View all ${n} files on GitHub`,
      dataFolder: "View the data folder on GitHub",
      showAll: "Show all",
      showLess: "Show less",
      fileCount: (n: number) => (n === 1 ? "1 file" : `${n} files`),
      upTo: (time: string) => `Up to ${time} a task`,
      withData: "Includes data",
    },
    leaderboards: {
      title: "Leaderboards",
      description:
        "PenguinHarness leaderboards: agents compared by score and cost on the benchmarks.",
      facetAuthor: "Author",
      entryCount: (n: number) => (n === 1 ? "1 entry" : `${n} entries`),
      benchmarkCount: (n: number) => (n === 1 ? "1 benchmark" : `${n} benchmarks`),
      charts: { table: "Table", pareto: "Pareto", waffle: "Waffle" },
      chartsLabel: "Views",
      results: "Results",
      entries: "Entries",
      baseline: "Baseline",
      rank: "Rank",
      model: "Model",
      score: "Score",
      modelThinking: (model: string, level: string) => `${model} (${level})`,
      columnNames: {
        harness: "Harness",
        algorithm: "Algorithm",
        released: "Released",
        cost: "Cost",
      } as Record<"harness" | "algorithm" | "released" | "cost", string>,
      columns: "Columns",
      /** The columns button's hint in the views that have no table. */
      columnsTableOnly: "Columns apply to the table",
      /** Under the table: what the ± and the score bar's whiskers are. */
      tableNote: "± and the whiskers are one standard deviation.",
      /** A thinking level after the model's name, in the muted ink. */
      thinkingNote: (level: string) => ` (${level})`,
      filter: "Filter",
      sortBy: (name: string) => `Sort by ${name.toLowerCase()}`,
      filters: {
        model: "Model",
        harness: "Harness",
        algorithm: "Algorithm",
        thinking: "Thinking level",
      } as Record<"model" | "harness" | "algorithm" | "thinking", string>,
      filterLabel: (name: string) => `Filter by ${name.toLowerCase()}`,
      noMatch: "No entry matches these filters.",
      rawData: "Show the raw data",
      raw: {
        harness: "Harness",
        provider: "Model provider",
        thinking: "Thinking level",
        phase: "Phase",
        std: "Standard deviation",
        stdAttempts: (n: number) => `Across ${n} attempts`,
        stdExperiments: "From each experiment's score_std",
        experiments: "Experiments",
        benchmark: "Benchmark and experiment",
        value: "Score",
        attempts: "Attempts",
        tokens: "Tokens in / cache / out",
        finished: "Finished",
        harnessSetting: "Harness setting",
        notRecorded: "Not recorded",
      },
      cost: "Cost",
      duration: "Time",
      tokens: "Tokens",
      axisLabel: "Horizontal axis",
      frontier: "Pareto frontier",
      hoursShort: (value: string) => `${value} h`,
      minutesShort: (value: string) => `${value} min`,
      scale: "Score",
      noScore: "Not scored",
      task: "Task",
      attemptsPerCell: (n: number) =>
        n === 1 ? "One square per task" : `${n} squares per cell, one per attempt`,
      cellScores: (scores: string[]) => `Attempts: ${scores.join(", ")}`,
      methodOnModel: (method: string, model: string) => `${method} (${model})`,
      paretoPoint: (method: string, score: string, axis: string, value: string) =>
        `${method}: score ${score}, ${axis.toLowerCase()} ${value}`,
      paretoSummary: (axis: string, points: string[], frontier: string[]) =>
        `Horizontal axis: ${axis}. ${points.join("; ")}. Pareto frontier: ${frontier.join(", ")}.`,
      benchmarks: "Benchmarks",
      method: {
        title: "Method and sources",
        matrixLead: (metric: string, phase: string) =>
          `Each cell is one experiment's \`${metric}\` from its \`${phase}\` summary; the rows under the line are what each column comes to.`,
        listLead:
          "Each entry's expression, argument by argument: the experiment it reads, the phase and metric, and the value there.",
        stdAttempts: (n: number | null) =>
          `± is the sample standard deviation across ${n === null ? "the" : `the ${n}`} attempts, each attempt's task scores combined the same way as the score.`,
        stdExperiments:
          "± is composed from each experiment's own `score_std`, taken as independent.",
        stdExperimentsSome:
          "± is taken across attempts; where an entry's experiments ran different numbers of attempts, it is composed from each experiment's `score_std` instead.",
        benchmark: "Benchmark",
        experiment: "Experiment",
        phase: "Phase",
        metric: "Metric",
        value: "Value",
        opName: (op: string | null) => (op === null ? "the value" : op),
        opRow: (op: string | null) => (op === null ? "Score" : `Score (${op})`),
        stdRow: "± std",
        costRow: "Cost (one run, summed)",
        timeRow: "Time (one run, summed)",
        config: "Configuration",
        experiments: "Experiments",
      },
    },
  },

  blog: {
    title: "Blog",
    subtitle: "Product news, tech practices, perspectives and release notes",
    all: "All",
    news: "Product news",
    practice: "Tech practice",
    perspectives: "Perspectives",
    changelog: "Release notes",
    pinned: "Pinned",
    copyLink: "Copy page link",
    linkCopied: "Copied",
    back: "Back to blog",
    empty: "No posts in this category yet",
    notFound: "Post not found",
    backHome: "Back to home",
    toc: "On this page",
    references: "References",
    backToRef: (n: number, k: number) =>
      k > 1 ? `Back to reference ${n}, citation ${k}` : `Back to reference ${n}`,
  },

  /** The RFC pages (pages/rfcs.tsx, pages/rfc-doc.tsx): the repository's design RFCs as a docs-style section. */
  rfcs: {
    /** The tab title and description while the index page is open. */
    title: "RFC index",
    sidebarTitle: "RFCs",
    description:
      "Every design decision PenguinHarness makes is recorded as an RFC: the index, and the conventions for this surface.",
    indexLabel: "RFC index",
    notFound: "That RFC does not exist.",
    backToIndex: "Back to the RFC index",
    editOnGithub: "Edit this page on GitHub",
    copyMarkdown: "Copy Markdown",
    copied: "Copied",
    toc: "On this page",
    prev: "Previous",
    next: "Next",
    sectionAll: "The RFCs",
    colRfc: "RFC",
    colTitle: "Title",
    colStatus: "Pull Request",
    statusMerged: "Merged",
    statusOpen: "Open",
    statusDraft: "Draft",
    statusClosed: "Closed",
    /** The row's link to the open design PR carrying a revision newer than the merged version. */
    openRevision: "unmerged revision",
    expandAll: "Expand all",
    collapseAll: "Collapse all",
    expandNode: (name: string) => `Expand ${name}`,
    collapseNode: (name: string) => `Collapse ${name}`,
    /** An RFC page's computed header (RfcDocMeta). */
    metaVersion: "Current version",
    metaUpdated: "Updated",
    metaPrs: "Latest PR",
    metaNoPrs: "None yet",
    notes: [
      "**Pull Request**: Each entry shows the `request-for-comments` PR carrying it (`[icon] #PR-number` with GitHub's `Merged`, `Open`, or `Draft` status icon); merged RFCs in `rfcs/` link to their in-site page.",
      "**Single index**: The tree above is generated from `rfcs/` and `request-for-comments` PR statuses at build time.",
      "**Computed header, not hand-kept bullets**: An RFC page lists the `request-for-comments` pull requests that edit the document, and its update date is the last day one of them was opened or merged.",
    ],
    colFile: "File",
    colContent: "Holds",
    files: [
      {
        file: "rfcs/",
        path: "tree/main/rfcs",
        content: "One decision per file (`PRFC-NNNN-<slug>.md`) and its `.zh.md` twin",
      },
      {
        file: "TEMPLATE.md",
        path: "blob/main/rfcs/TEMPLATE.md",
        content: "Starting template for new RFCs (English only)",
      },
    ],
    bilingualNote:
      "**Bilingual mirror**: Every file except `TEMPLATE.md` has a `<name>.zh.md` twin aligned section for section, rendered at `/rfcs/`.",
    search: {
      open: "Search",
      label: "Search RFCs",
      placeholder: "Search RFC titles, sections, and content",
      start: "Enter a keyword to search all RFCs in the current language",
      noResults: "No matching RFCs",
      noResultsHint: "Try a shorter or different search term",
      results: "Search results",
      close: "Close search",
      keyboardHint: "Use the arrow keys to select, then press Enter to open",
    },
  },

  amsp: {
    title: "AMSP: Agent Message Stream Protocol",
    description:
      "Stream, parse and store agent messages with one protocol: AMSP, the Session stream of a PenguinHarness agent.",
    headline: "One protocol for agent communication",
    subline: "Stream, parse and store agent messages with one protocol",
    lineage: " streams one model call; AMSP streams an agent's Session.",
    reference: "Protocol reference",
    copyPrompt: "Copy prompt for a coding agent",
    copied: "Copied",
    agentPrompt: (docsUrl: string) =>
      `Read the PenguinHarness Agent API guide at ${docsUrl}, then help me write code to call an agent.\n\nBase URL and Agent ID: from the agent's API tab in PenguinHarness.\n\nUse the @prismshadow/amsp SDK: stream() for the records as they arrive and await run() for the complete result. When a key is required, read PENGUIN_AGENT_KEY from the environment; do not hardcode it. Continue existing conversations with sessionId. Follow the guide for approval requests and HTTP 429, respecting Retry-After on 429 responses.`,

    player: {
      label: "Example runs",
      scenarios: { first: "First request", continue: "Continue", interrupt: "Interrupt" },
      pause: "Pause",
      play: "Play",
      input: "Just one codebase",
      events: "Streamed events",
      stored: "Stored in the Trace",
      besideStream: "beside the stream",
      assembled: "Parsed message",
      request: (n: number) => `Request ${n}`,
      thinking: (level: string) => `thinking ${level}`,
      streaming: "streaming",
      result: "Result",
      requests: (n: number) => (n === 1 ? "1 Request" : `${n} Requests`),
      tokens: (n: string) => `${n} tokens`,
    },

    structure: {
      title: "Message structure",
      subtitle:
        "A run nests three spans, longest first: the Task, each Request to the model, and the messages that fill each Request, each one ending in its complete record.",
      figureLabel:
        "A run with two tool rounds on one time axis, in three rows from longest to shortest. The Task runs from task_begin to task_end. Under it, three Requests each run from request_begin to request_end. Under them, the messages fill each Request, each ending in its complete record: the thinking and a tool call in the first, a second tool call in the second, the answer in the third. Between two Requests a tool runs, and its tool_call_output completes where the next Request begins.",
      levels: { task: "Task", request: "Request", message: "Message" },
      steps: [
        "task_begin opens a Task and task_end closes it; a task_begin still open at [DONE] means the run did not reach its end.",
        "Each Request opens with request_begin, which carries the thinking level, and closes with request_end.",
        "A message streams as partial_* fragments (start, delta, stop), then its complete record follows, an interrupted message's included.",
        "A tool runs once its call is complete; its tool_call_output completes after request_end, and the next Request starts from it.",
      ],
      boundaries: "event_msg: a Task or a Request, from its begin record to its end record",
      /** What each colour is, in the terms of the Web App Trace view's legend. */
      kinds: {
        thinking: "thinking",
        text: "text, the reply",
        tool_call: "tool_call, the call being written",
        tool_call_output: "tool_call_output, the tool running",
      },
      complete:
        "model_msg: a message streams as partial_* fragments (live only) and ends in its complete record, stored in the Trace",
    },

    records: {
      title: "Every record, field by field",
      subtitle:
        "Each record is a line of the Trace, byte for byte; only the partial_* fragments are live only. Pick one to see an example and all of its fields. A client ignores a type or a field it does not know.",
      choose: "Choose a record",
      families: {
        envelope: "Envelope",
        session: "Session",
        complete: "Complete messages",
        partial: "Fragments",
        boundaries: "Task and Request",
        interventions: "Aborts, approvals, hooks",
        context: "Context and tools",
        control: "Control frames",
      },
      stored: "stored in the Trace",
      live: "live only",
      firstMessage: "sent with a Session's first message",
      frame: "control frame, not a record",
      example: "Example",
      wire: "On the wire",
      envelopeFields: "Envelope fields",
      payloadFields: "Payload fields",
      head: {
        field: "Field",
        type: "Type",
        required: "Required",
        meaning: "Meaning",
        example: "Example",
      },
      required: "required",
      optional: "optional",
      frameNote:
        "A control frame carries no id: it moves no resume position and is never replayed.",
      frames: {
        ping: "Sent as soon as a stream opens, so a run stream's first line, then every 20 seconds.",
        done: "A run stream's last line.",
      },
      common: {
        type: "Which payload this is.",
        role: "Who the message is from.",
        event_type: "The fragment's phase: start, delta or stop.",
        tool_call_id: "The id of the call it belongs to; pairs a call with its output.",
        fidelity: "Data the provider needs back on replay, kept as it came.",
        error_code:
          "The machine-readable cause, stable across versions; what a client localizes from.",
        error_message: "The raw failure text, shown as it came.",
      },
      items: {
        envelope: {
          summary: "Every record has the same envelope; only the payload varies.",
          fields: {
            timestamp: "When the record was made, ISO 8601 in UTC.",
            type: "session_meta, model_msg or event_msg.",
            payload: "The record itself, told apart by its own type.",
            origin:
              "The chain of child Sessions a subagent's record came through, outer to inner; absent on the main Session's own records.",
          },
        },
        session_meta: {
          summary:
            "A model context opened: the model, the system prompt, the paths and the source. It is the first record on a Session's first message, and the first line of every Trace file.",
          fields: {
            session_id: "The Session's id; a later request sends it to continue.",
            provider: "The provider group of the model.",
            model_id: "The model id sent to the provider.",
            model_context_window:
              'The model\'s context window in tokens, or "unknown" when none is set.',
            system_prompt: "The assembled system prompt this context runs with.",
            agent_state: "The Agent State's absolute path.",
            workspace: "The Workspace's absolute path.",
            source:
              "What opened the Session: user, api, schedule, subagent, cli, company or workbench.",
          },
        },
        session_update: {
          summary:
            "A Session setting changed, with its new value. Today the one setting is the model the next context opens on, written when an in-session model switch completes, at the end of the Trace file it leaves.",
          fields: {
            provider:
              "The provider group of the model the next context opens on; comes with model_id.",
            model_id: "The model id the next context sends to the provider; comes with provider.",
          },
        },
        text: {
          summary: "A complete text: the user's input or the model's reply.",
          fields: {
            text: "The text.",
            sender:
              "Who wrote a user-role text: the user, a parent agent, the harness or the server. Absent means the user.",
          },
        },
        thinking: {
          summary: "The model's complete thinking.",
          fields: { thinking: "The thinking text." },
        },
        tool_call: {
          summary:
            "A complete tool call the model made. One whose Request was cut short holds the raw arguments, which may not parse, and never runs.",
          fields: { name: "The tool's name.", arguments: "The arguments, as a JSON string." },
        },
        tool_call_output: {
          summary: "A tool's result, fed back to the model.",
          fields: {
            output: "What the tool returned, as text.",
            images: "Images the tool returned, as data URLs.",
            status:
              "What the result is: completed (the tool ran to its end), fatal (the call failed) or aborted (it never ran, denied by the user, the policy or a hook, or it was interrupted while running).",
          },
        },
        image_url: {
          summary: "An image the user sent by URL.",
          fields: { image_url: "A web URL or a base64 data URL." },
        },
        inline_data: {
          summary: "Inline bytes, such as an image or audio, from the user or the model.",
          fields: { data: "The bytes, base64-encoded.", mime_type: "The bytes' media type." },
        },
        inline_thinking: {
          summary: "Thinking as inline bytes, such as an image an image model thinks with.",
          fields: { data: "The bytes, base64-encoded.", mime_type: "The bytes' media type." },
        },
        partial_text: {
          summary: "A piece of a reply as it streams.",
          fields: { text: "The text this fragment adds." },
        },
        partial_thinking: {
          summary: "A piece of thinking as it streams.",
          fields: { thinking: "The thinking this fragment adds." },
        },
        partial_tool_call: {
          summary: "A piece of a tool call as it streams.",
          fields: {
            name: "The tool's name, on the start fragment.",
            arguments: "The piece of the arguments' JSON this fragment adds.",
          },
        },
        partial_tool_call_output: {
          summary: "A piece of a tool's output as it streams.",
          fields: {
            output: "The output this fragment adds.",
            images: "Images the tool returned, carried whole by one fragment.",
          },
        },
        task_begin: {
          summary: "Opens a Task, one input's whole run; every record of the Task comes after it.",
          fields: {},
        },
        task_end: {
          summary:
            "Closes the Task. A task_begin with no task_end means the run did not reach its end.",
          fields: {},
        },
        request_begin: {
          summary: "Opens one request to the model.",
          fields: {
            thinking_level:
              "The thinking level the request went out at; absent when none was sent.",
          },
        },
        request_end: {
          summary: "Closes the request and says how it ended.",
          fields: {
            status:
              "completed, aborted (the turn was not committed), retryable (retried while attempts remain; output cut at its cap reads error_code output_truncated) or fatal; the one record of why the request ended.",
            attempt: "The attempt's number among its retries; absent on a clean first try.",
            retry_in_ms:
              "The wait before the next attempt, present only when the engine will retry.",
          },
        },
        token_usage: {
          summary: "The tokens counted for the latest request and for the Session so far.",
          fields: {
            session: "The Session's running totals.",
            "session.cache_read": "Input tokens read from the provider's cache.",
            "session.cache_write": "Input tokens written to the cache.",
            "session.output": "Output tokens, thinking included.",
            "session.total": "Every token counted.",
            request: "This request's counts.",
            "request.cache_read": "Input tokens this request read from the cache.",
            "request.cache_write": "Input tokens this request wrote to the cache.",
            "request.output": "This request's output tokens, thinking included.",
            "request.total": "Every token this request counted.",
          },
        },
        abort: {
          summary:
            "The run was stopped: the caller interrupted it, or the Task reached its turn cap.",
          fields: {
            error_code: "user_abort for an interruption, max_turns for the turn cap.",
            error_message: "The detail, such as the cap that was reached.",
            reason: "The prose cause in older Traces; read only when there is no error_code.",
          },
        },
        approval_decision: {
          summary: "The answer to a tool call that needed approval.",
          fields: {
            decision: "allow, deny, or forbidden (the project's command policy refused it).",
          },
        },
        hook: {
          summary: "What a hook answered at a hook point.",
          fields: {
            hook: "The hook point: stop, pre_tool_use or user_prompt.",
            name: "The hook's registered name.",
            decision: "continue or stop at the stop point; allow or deny before a tool call.",
            reason: "One line from the hook, for people.",
            output: "The hook's own record, scalars only.",
          },
        },
        compaction_begin: {
          summary: "The context starts being compacted.",
          fields: {
            reason: "Why: context, turns or manual.",
            mode: "summarize or discard.",
            context: "The context's tokens when it began.",
            turns: "The Session's turn count when it began.",
          },
        },
        compaction_end: {
          summary: "The compaction ended.",
          fields: {
            reason: "Why: context, turns or manual.",
            mode: "summarize or discard.",
            status:
              "completed, or how it was given up: aborted, retryable or fatal; unless completed, the original context is kept.",
            attempt: "The last attempt's number.",
          },
        },
        tool_list_ready: {
          summary: "The Session's tools as sent to the model, once its MCP servers have connected.",
          fields: {
            tools: "Every tool definition.",
            "tools[].name": "The tool's name.",
            "tools[].description": "What the tool does.",
            "tools[].parameters": "Its arguments, as a JSON Schema.",
          },
        },
        mcp_connect_begin: {
          summary: "MCP servers start connecting.",
          fields: { servers: "The servers being contacted." },
        },
        mcp_connect_end: {
          summary: "The MCP servers have connected, or some failed.",
          fields: {
            status: "completed, fatal (a server failed and was skipped) or aborted.",
            results: "One result per server.",
            "results[].server": "The server's name.",
            "results[].transport": "stdio, http or sse.",
            "results[].status": "completed, fatal or aborted.",
            "results[].duration_ms": "How long its connect and tool discovery took.",
            "results[].tools": "The tools discovered, on completed.",
            "results[].error_code":
              "Why it failed: connect_failed, mcp_needs_setup or mcp_sign_in_required.",
            "results[].error_message": "The raw failure text.",
          },
        },
        subagent: {
          summary:
            "Points the parent Session's Trace at a child Session it started; written to the Trace, not streamed.",
          fields: { session_id: "The child Session's id." },
        },
      },
    },

    quickstart: {
      title: "From zero to the first run",
      enable: {
        title: "Turn the agent's API on",
        text: "In PenguinHarness, open Agents, pick an agent, go to its API tab, switch on Enable API access, then click New key.",
        link: "Agent API guide",
      },
      run: {
        title: "Run it",
        label: "How to run it",
        typescript: "TypeScript",
        curl: "curl",
      },
      curl: {
        response: "response",
        elided: "one event per record",
      },
    },

    links: {
      title: "Read on",
      items: {
        reference: {
          name: "AMSP reference",
          text: "Every record and control frame, field by field",
        },
        records: { name: "AMSP records", text: "The payload fields of every record kind" },
        guide: { name: "Agent API guide", text: "Keys, approval modes, routes and errors" },
        npm: { name: "@prismshadow/amsp", text: "The SDK on npm, for Node 24 and browsers" },
        source: { name: "Source", text: "packages/amsp, Apache-2.0" },
      },
    },
  },

  rsiApi: {
    title: "RSI API: Recursive Self-Improvement API",
    description:
      "Verifiable self-improvement across agent harnesses: capture traces, surface data gaps honestly, and write back skills only after benchmark proof clears the gate.",
    markName: "Recursive Self-Improvement API",
    headline: "Verifiable self-improvement across agent harnesses",
    subline:
      "Capture real runs, surface every data gap honestly, and write back skills only after a benchmark proof clears the gate.",
    lineage: {
      lead: "Built on ",
      link: "AMSP",
      tail: " records, bridging Codex CLI, Claude Code, OpenCode, and custom agents through a thin adapter.",
    },
    browseContract: "Browse protocol contract",
    copyPrompt: "Copy adapter prompt",
    copied: "Copied",
    agentPrompt: (specUrl: string) =>
      `Read the PRFC-0028 RSI API v1 specification at ${specUrl}, then implement a thin adapter exposing /v1 for the target agent harness.\n\nRequirements:\n1. On the L2 adapter (127.0.0.1:7374) implement GET /v1/info, POST /v1/traces/list, POST /v1/traces/pull, POST /v1/skills/pull, POST /v1/skills/push (plus optional POST /v1/skills/rollback, POST /v1/hooks, GET /v1/hooks/status, DELETE /v1/hooks/:hook_id, POST /v1/eval/run), and push incremental SessionSnapshot payloads to the L3 RSI server POST /v1/traces/push at 127.0.0.1:7373.\n2. Authenticate with Bearer Token + JSON only (separate control and ingest scopes). The L3 server binds 127.0.0.1:7373 and the L2 adapter binds 127.0.0.1:7374.\n3. Use a restart-stable source_id (never cwd), assign monotonic revision numbers from a single writer, and compute content_sha256 and metadata_sha256.\n4. Enforce five-domain, four-state visibility (available / partial / unavailable / unknown); omit unavailable or unknown fields with a Gap entry and never coerce unknown to 0 or [].\n5. Restrict skills.push to mode="merge" and backup_before_write=true, running the 8-step VerificationProof check and base_hashes optimistic lock before staging backup and atomic rename.`,

    player: {
      label: "Protocol loop replay",
      scenarios: {
        verified_push: "Verified writeback",
        partial_gaps: "Partial data",
        conflict_rollback: "Conflict & rollback",
      },
      pause: "Pause",
      play: "Play",
      wireLabel: "Wire (/v1)",
      stateLabel: "Live state & gate outcome",
      sourceLabel: "Source capability",
      accessLevels: {
        white_box: "White box",
        gray_box: "Gray box",
        black_box: "Black box",
      },
      domainsLabel: "Trace data completeness",
      domains: {
        messages: "Messages",
        tool_calls: "Tool calls",
        skill_usage: "Skill usage",
        subagents: "Subagents",
        raw_log: "Raw log",
      },
      visibility: {
        available: "available",
        partial: "partial",
        unavailable: "unavailable",
        unknown: "unknown",
      },
      unknownRule: "Unknown domains omit their fields rather than fabricating 0 or []",
      omittedLabel: "Omitted fields",
      gapsLabel: "Content gaps",
      syncLabel: "Sync & hook queue",
      syncStates: {
        synced: "synced",
        pending: "pending",
        stale: "stale",
      },
      pendingLabel: (count: number) => `${count} pending in buffer`,
      proofLabel: "VerificationProof gate",
      proofStepsCount: (passed: number, total: number) => `8-step check ${passed}/${total}`,
      scoreCompare: (v0: number, v1: number, delta: number) =>
        `v0 ${v0.toFixed(1)} -> v1 ${v1.toFixed(1)} (+${delta.toFixed(1)})`,
      conflictLabel: "Optimistic lock conflict",
      conflictDetail: (expected: string, actual: string) =>
        `expected ${expected}, actual ${actual}`,
      refreshedLabel: (hash: string) => `Refreshed baseline ${hash}`,
      receiptLabel: "Atomic writeback & rollback receipt",
      backupLabel: "Backup ID",
      restoredLabel: "Atomically restored",
      legend: {
        discovery: "Discovery",
        traces: "Traces",
        hooks: "Hook queue",
        skills: "Gate & write",
        error: "Conflict",
      },
    },

    architecture: {
      title: "Three-layer architecture and 6-step loop",
      subtitle:
        "External harnesses run without blocking while a thin adapter translates to /v1. The RSI platform stores snapshots in isolated rsi_* tables, pins frozen benchmarks, iterates v1 offline, and signs a VerificationProof before any writeback.",
      perspectiveLabel: "Access-level perspective",
      accessLevels: {
        white_box: "White box (white_box)",
        gray_box: "Gray box (gray_box)",
        black_box: "Black box (black_box)",
      },
      lanes: {
        harness: {
          title: "L1 External Harness",
          subtitle: "Codex CLI / Claude Code / OpenCode / Custom",
          note: "Observation hooks emit empty stdout and exit 0 with zero blocking",
        },
        adapter: {
          title: "L2 Thin Adapter Boundary",
          subtitle: "Exposes /v1 contract",
          note: "Persists local buffer, assigns monotonic revision, runs 8-step Proof checks",
        },
        platform: {
          title: "L3 RSI Platform",
          subtitle: "Isolated rsi_* tables & eval runner",
          note: "Pins Benchmark, iterates v1 offline, signs VerificationProof",
        },
      },
      steps: {
        1: {
          title: "1. Capability discovery",
          detail: "Probe source_id, connection modes, capabilities, and default visibility",
        },
        2: {
          title: "2. History pull",
          detail: "List sessions by page and pull SessionSnapshot through shared merge logic",
        },
        3: {
          title: "3. Live push & hooks",
          detail: "Buffer events locally and push delta or snapshot with four-state hook trust",
        },
        4: {
          title: "4. Benchmark freeze pin",
          detail: "Pin snapshots by (source_id, session_id, revision, content_sha256)",
        },
        5: {
          title: "5. Pull baseline & iterate",
          detail: "Pull complete directory bundle v0 and optimize v1 offline against the Benchmark",
        },
        6: {
          title: "6. Verify before write & rollback",
          detail: "Validate 8-step Proof and base_hashes lock, back up, and replace atomically",
        },
      },
      availability: {
        available: "available",
        conditional: "capability-gated",
        unsupported_501: "501 unsupported",
      },
      domainsLabel: "Trace data completeness",
      domains: {
        messages: "Messages",
        tool_calls: "Tool calls",
        skill_usage: "Skill usage",
        subagents: "Subagents",
        raw_log: "Raw log",
      },
      visibility: {
        available: "available",
        partial: "partial",
        unavailable: "unavailable",
        unknown: "unknown",
      },
      boxNotes: {
        white_box:
          "All methods are supported, five domains are typically available, and automated writeback is enabled.",
        gray_box:
          "harness.info and traces.* are required while hooks and skills follow capability flags; partial domains attach Gap entries and writeback still enforces VerificationProof.",
        black_box:
          "Hook installation and Skill writeback return 501 unsupported_capability; score input/output only and never claim Skill attribution.",
      },
      attributionLabel: "Skill attribution",
      attributionAllowed: "Allowed (deterministic or labeled heuristic evidence)",
      attributionBlocked: "Blocked (input/output scoring only)",
      writebackLabel: "Automated Skill writeback",
      writebackAllowed: "Allowed (requires VerificationProof and baseline hash match)",
      writebackBlocked: "Disabled (returns 501)",
      focusStepHint: "Select any step to highlight its path in the diagram",
      clearFocus: "Show all paths",
      diagram: {
        ariaLabel: "RSI API v1 three-layer decoupled architecture and 6-step loop diagram",
        pause: "Pause flow",
        play: "Play flow",
        l1Title: "L1 External Harness",
        l1Badge: "Non-blocking runtime",
        l2Title: "L2 Thin Adapter",
        l2Badge: "Translate only, never rewrite",
        l3Title: "L3 RSI Platform",
        l3Badge: "Collect, freeze, optimize, verify",
        harnessRuntime: {
          title: "Harness runtime",
          line: "Codex / Claude Code / OpenCode / HTTP",
        },
        observerHook: {
          title: "Observation hook",
          line: "Empty stdout, exit 0, zero blocking",
        },
        sessionsLogs: {
          title: "Sessions & logs",
          line: "Messages, tools, subagents, Skill proof",
        },
        liveSkills: {
          title: "Live Skill directory",
          line: "SKILL.md + scripts + references",
        },
        unifiedReader: {
          title: "Unified reader + local queue",
          line: "Monotonic revision, offline buffer",
        },
        tracesPush: {
          title: "3. traces.push",
          line: "delta / snapshot, ingest token",
        },
        tracesPull: {
          title: "1. harness.info / 2. traces.pull",
          line: "Discover and pull full snapshots",
        },
        skillsOps: {
          title: "5. skills.pull / 6. push & rollback",
          line: "Backup and atomic bundle replace",
        },
        receiver: {
          title: "3. Receiver",
          line: "Arbitrate revision + hashes before ack",
        },
        historyImport: {
          title: "1 & 2. History import",
          line: "Pull by ID via shared merge path",
        },
        rsiStore: {
          title: "Isolated rsi_* store",
          line: "rsi_sources / sessions / revisions",
        },
        frozenBenchmark: {
          title: "4. Frozen Benchmark",
          line: "Pinned by revision + content sha256",
        },
        offlineOpt: {
          title: "Isolated optimizer",
          line: "Iterate v0 -> v1, symmetric runs >= 2",
        },
        proofGate: {
          title: "6. VerificationProof gate",
          line: "8-step check, regressions = []",
        },
        realtimeEvents: "Live events",
        historyRead: "History read",
        pushEdge: "3. Push",
        pullEdge: "1 & 2. Pull",
        ackEdge: "ack",
        sameMerge: "Shared merge",
        freezeEdge: "4. Freeze",
        optimizeEdge: "Same benchmark",
        candidateEdge: "v1 + metrics",
        proofEdge: "6. Proof + base_hashes",
        skillIoEdge: "5. Read v0 / 6. Write v1",
        redlinesTitle: "Five architecture redlines",
        redlines: [
          "Non-blocking capture",
          "Single-writer revision",
          "Explicit gaps",
          "Verify before write",
          "Isolated eval rubric",
        ],
        collectFlow: "Capture & push",
        optimizeFlow: "Freeze & optimize",
        writebackFlow: "Verify & write back",
        inboundPull: "Platform pull",
        pulseNote: "Pulses show data direction",
      },
    },

    contract: {
      title: "Protocol contract and core models",
      subtitle:
        "All 11 standard methods and 4 core data models. Select an item to inspect its route metadata, valid JSON example, field specifications, 8-step Proof checklist, and recovery mapping.",
      choose: "Choose a contract item",
      families: {
        discovery: "Discovery",
        hooks: "Hooks",
        traces: "Traces",
        skills: "Skills",
        extension: "Extension",
        model: "Core models",
      },
      kinds: {
        method: "Method",
        model: "Data model",
      },
      providers: {
        adapter: "Served by Adapter",
        rsi_receiver: "Served by RSI receiver",
        shared: "Shared model",
      },
      meta: {
        provider: "Provider",
        idempotency: "Idempotency",
        scope: "Scope",
      },
      exampleLabel: "Valid JSON example",
      fieldsLabel: "Fields",
      head: {
        field: "Field",
        type: "Type",
        required: "Required",
        meaning: "Meaning",
        example: "Example",
      },
      required: "required",
      optional: "optional",
      items: {
        "harness.info": {
          summary:
            "Report external harness identity, stable source_id, connection modes, access level, capabilities, and default visibility.",
          fields: {
            protocol_version: 'Protocol version, fixed to "v1" matching /v1.',
            source_id:
              "Restart-stable adapter instance identifier (host + home + profile), never cwd.",
            harness_type: "Closed harness enum: codex, claude_code, opencode, penguin, or custom.",
            harness_version:
              "External harness version, tracked separately from the adapter version.",
            connection_modes: 'Supported directions; outbound-only deployments report ["push"].',
            access_level: "Access tier summary: white_box, gray_box, or black_box.",
            capabilities:
              "Per-domain capability flags; callable endpoints follow connection_modes x capabilities.",
            default_visibility:
              "Five-domain baseline; individual snapshots may narrow visibility but never widen it.",
          },
        },
        "hooks.install": {
          summary:
            "Back up existing host config and incrementally install an observation hook by hook_id, with optional dry_run.",
          fields: {
            "request.hook_id":
              "Stable hook identifier used for idempotent install and precise uninstall.",
            "request.event": "Native event to observe: Stop or SessionEnd.",
            "request.delivery": "Delivery mode; the current implementation supports local_buffer.",
            "request.dry_run":
              "When true, validate and preview config changes without writing files.",
            "response.changed": "Whether this call actually changed the host configuration.",
            "response.dry_run": "Whether this response is a dry_run preview.",
            "response.hook.hook_id": "Identifier of the installed hook.",
            "response.hook.status":
              "RSI protocol hook state: not_installed, pending_trust, active, or broken.",
            "response.hook.trust_status":
              "Native trust state reported by the adapter: managed, trusted, untrusted, modified, or unknown.",
            "response.hook.delivery":
              "Adapter buffer progress (source_revision, pending_count, buffer_bytes).",
            "response.changes": "Redacted list of configuration changes.",
          },
        },
        "hooks.status": {
          summary:
            "Return hook protocol state, external native trust state, definition hashes, and local delivery buffer progress.",
          fields: {
            "hooks[].hook_id": "Hook identifier.",
            "hooks[].status":
              "Protocol runtime state; enters pending_trust whenever native trust is untrusted or modified.",
            "hooks[].trust_status":
              "Native trust state reported by the adapter: managed, trusted, untrusted, modified, or unknown.",
            "hooks[].current_hash": "SHA-256 hash of the hook definition currently on disk.",
            "hooks[].trusted_hash": "Last definition hash approved by the user or host policy.",
            "hooks[].is_managed":
              "Whether host/enterprise management exempts the hook from manual trust prompts.",
            "hooks[].delivery":
              "Adapter buffer progress (source_revision, pending_count, buffer_bytes).",
            "hooks[].action_required":
              "Explicit user action hint when intervention is needed (for example trust_hook).",
          },
        },
        "hooks.uninstall": {
          summary:
            "Remove the hook named by the DELETE route parameter and restore backed-up config files, with only purge_buffer in the request body and buffered events preserved by default.",
          fields: {
            "request.purge_buffer": "Whether to discard unsent buffered events; defaults to false.",
            "response.hook_id": "Identifier of the removed hook, matching the route parameter.",
            "response.removed": "Whether the hook definition was removed.",
            "response.purged_count": "Number of unsent buffered notifications purged.",
          },
        },
        "traces.list": {
          summary:
            "Discover external session summaries ordered by source_updated_at DESC with page-based pagination, optional workspace filtering, and no public cursor.",
          fields: {
            "request.page": "1-based page number.",
            "request.page_size": "Items per page (1..200, default 50).",
            "request.workspace": "Filter sessions by workspace path.",
            "response.sessions": "Ordered list of TraceListItem summaries.",
            "response.sessions[].session_id":
              "Opaque session identifier from the external harness.",
            "response.sessions[].source_id": "Restart-stable adapter identifier.",
            "response.sessions[].harness_type": "External harness type enum.",
            "response.sessions[].status":
              "Session state: running, idle, completed, interrupted, or unknown.",
            "response.sessions[].started_at":
              "Session start time recorded by the source (UTC ISO 8601).",
            "response.sessions[].source_updated_at":
              "Last update time recorded by the source (UTC ISO 8601).",
            "response.sessions[].workspace":
              "Session workspace path, present only when the source reports it.",
            "response.sessions[].parent_session_id":
              "Parent session ID; null or omitted when there is no fork or subagent lineage.",
            "response.page": "Current page number.",
            "response.page_size": "Item count on the current page.",
            "response.has_more": "Whether more pages are available.",
          },
        },
        "traces.pull": {
          summary:
            "Read a complete SessionSnapshot by session_id; the platform imports pulled snapshots through the same merge path as traces.push.",
          fields: {
            "request.session_id": "Native opaque session ID on the external harness.",
            "request.include_raw_path":
              "Request raw_path when raw_log is available (platform never opens it directly).",
            "response.snapshot": "Full versioned SessionSnapshot payload.",
          },
        },
        "traces.push": {
          summary:
            "Exposed by the RSI receiver to ingest delta or snapshot payloads with monotonic revision arbitration and dual-hash idempotency.",
          fields: {
            "request.mode":
              "Use delta for strict prefix appends; use snapshot whenever turns change, compact, or visibility shifts.",
            "request.source_id":
              "Stable source_id of the sending adapter, bound to the credential.",
            "request.strict":
              "When true, older revisions return 409 snapshot_stale instead of stale_ignored.",
            "request.snapshot": "Full SessionSnapshot in snapshot mode.",
            "request.base_revision":
              "Required in delta mode; must equal the receiver's current stored_revision.",
            "request.header": "SnapshotHeader in delta mode (identity, revision, and visibility).",
            "request.append_records": "AmspRecord[] appended in delta mode.",
            "request.connection": "Optional ConnectionSummary of the sending adapter.",
            "response.accepted": "Arbitration outcome: stored, duplicate, or stale_ignored.",
            "response.stored_revision": "Highest revision currently persisted on the receiver.",
            "response.sync":
              "Receiver-reported delivery sync state (synced, pending, or stale with stored_revision).",
          },
        },
        "skills.pull": {
          summary:
            "Pull complete SkillBundle directories to pin the baseline v0 prior to isolated offline optimization.",
          fields: {
            "request.agent_id": "Optional target agent identifier.",
            "request.names": "Specific skill names to pull; omit to pull all readable scopes.",
            "response.pulled_at": "UTC ISO 8601 timestamp when the bundles were read.",
            "response.skills":
              "Array of complete SkillBundle objects with canonical content_sha256.",
          },
        },
        "skills.push": {
          summary:
            'Restricted to 1 bundle per request, mode="merge", and backup_before_write=true; enforces 8-step Proof and base_hashes lock before atomic rename.',
          fields: {
            "request.agent_id": "Optional target agent identifier.",
            "request.mode":
              'Fixed to "merge": adds or updates only the submitted skill without pruning other host skills.',
            "request.skills":
              "Single-element array of SkillBundle; replaces the target skill directory atomically.",
            "request.base_hashes":
              'Baseline hashes pinned during skills.pull (use "absent" for a new skill); mismatches return 409.',
            "request.request_id":
              "Writeback idempotency key; same key + different payload returns 409.",
            "request.verification":
              "Platform-issued VerificationProof checked by the adapter in 8 deterministic steps.",
            "request.rollout_stage": "Rollout observation stage tag (for example canary).",
            "request.backup_before_write":
              "Must be true in v1; backs up the existing directory to staging before rename.",
            "request.dry_run":
              "When true, preview the diff without writing or consuming the request_id.",
            "response.backup_id":
              "Backup identifier passed to skills.rollback if recovery is needed.",
            "response.applied": "List of skill names written atomically.",
            "response.skipped":
              "Skill names skipped because no write was needed or policy excluded them.",
            "response.conflicts":
              "Skills that conflict with current disk state (name, base_hash, current_hash).",
            "response.diffs": "Per-skill file-level change details.",
            "response.diffs[].name": "Skill name the diff belongs to.",
            "response.diffs[].added": "Relative paths added.",
            "response.diffs[].modified": "Relative paths modified.",
            "response.diffs[].removed": "Relative paths removed.",
            "response.bundle_hashes": "Post-write map of skill names to bundle digests.",
            "response.trust_state":
              "Host effective state for the updated skill: active, pending_trust, or rejected.",
            "response.already_applied":
              "True when an idempotent request_id replay returns the prior receipt.",
          },
        },
        "skills.rollback": {
          summary:
            "Verify expected_current_hashes to avoid clobbering manual edits, then atomically restore a prior backup_id.",
          fields: {
            "request.backup_id": "Backup identifier returned by skills.push.",
            "request.names": "Optional subset of skill names to restore.",
            "request.expected_current_hashes":
              "Expected current directory hashes on disk before restoring.",
            "response.restored": "Skill names restored atomically.",
            "response.removed": "Skill names removed because the backup does not contain them.",
            "response.current_hashes":
              "Post-rollback map of skill names to current bundle digests.",
            "response.trust_state":
              "Host effective state after rollback: active, pending_trust, or rejected.",
            "response.already_restored":
              "Idempotently returns true when disk contents already match the backup.",
          },
        },
        "eval.run": {
          summary:
            "Optional extension to run one isolated evaluation case on the target harness and return session_id for traces.pull.",
          fields: {
            "request.case_id": "Benchmark case identifier.",
            "request.prompt": "Prompt input for the case.",
            "request.candidate_skills":
              "Candidate SkillBundle objects mounted for this isolated run.",
            "request.timeout_s": "Per-case timeout in seconds.",
            "request.async":
              "When true, return 202 with a job_id immediately and poll eval.jobs for the result.",
            "response.status": "Execution outcome: completed, failed, or timeout.",
            "response.session_id": "Generated session ID fetched later via traces.pull.",
            "response.duration_ms": "Elapsed case duration in milliseconds.",
            "response.cost_usd": "Optional estimated execution cost in USD.",
            "response.artifacts": "Files left in the evaluation workspace with their digests.",
            "response.artifacts[].rel_path": "Artifact relative path.",
            "response.artifacts[].bytes": "Artifact size in bytes.",
            "response.artifacts[].sha256": "Artifact content digest.",
            "response.candidate_hashes": "Applied candidate skill names mapped to bundle digests.",
            "response.job_id": "Job identifier returned by an asynchronous 202 response.",
            "response.state": "Initial state queued for an asynchronous job.",
          },
        },
        SessionSnapshot: {
          summary:
            "Versioned session snapshot with five-domain visibility, explicit gaps, and single-writer revision ordering.",
          fields: {
            session_id: "Opaque session identifier from the external harness.",
            source_id: "Restart-stable adapter identifier.",
            harness_type: "External harness type enum.",
            harness_version: "Harness version, separate from the adapter version.",
            workspace: "Session workspace path, present only when the source reports it.",
            forked_from_id:
              "Session this one was forked from. Null or omitted when there is no fork.",
            started_at_source: "Session start time recorded by the source (UTC ISO 8601).",
            child_sessions:
              "Child session references. Omit the field and record a Gap when the domain is unknown or unavailable.",
            "child_sessions[].source_id": "source_id of the adapter that owns the child session.",
            "child_sessions[].relation": "Relation to the parent session, for example subagent.",
            normalization:
              "native for Penguin sessions or normalized for external harnesses (omit unknown fields with a gap).",
            status:
              "Session state: running, idle, completed, interrupted, or unknown (no failed state).",
            revision: "Monotonic persisted revision integer (>= 1) assigned by the adapter.",
            content_sha256: "Digest over visibility-filtered records.",
            metadata_sha256:
              "Digest over stable identity, time bounds, status, lineage, visibility, and gaps.",
            records: "AmspRecord[] ordered by shard and line order; never re-sort by timestamp.",
            visibility:
              "Five-domain visibility map across messages, tool_calls, skill_usage, subagents, and raw_log.",
            gaps: "Structured GapEntry[] for partial, unavailable, or unknown domains without raw secrets.",
            active_skills: "Deduplicated names backed by layer 2 or layer 3 skill_evidence.",
            skill_evidence:
              "Deterministic or heuristic evidence chain for loaded and invoked skills.",
            sync: "Receiver-populated delivery sync state (synced, pending, or stale).",
            integrity: "Read integrity counters such as dropped_lines and torn_tail.",
          },
        },
        SkillBundle: {
          summary:
            "Self-contained skill directory archive hashed over NFC-normalized, UTF-8-sorted rel_path entries.",
          fields: {
            name: "Skill directory name (^[A-Za-z0-9_-]+$).",
            kind: 'Asset kind; v1 supports "skill" only.',
            description: "Human-readable skill description.",
            version: "Self-reported version string (not used as content identity).",
            content_sha256: "Bundle SHA-256 computed over sorted canonical rel_path entries.",
            files:
              "Regular files including root SKILL.md (no absolute paths, .., or symlinks; <= 14 MB / 200 files).",
            "files[].rel_path": "Forward-slash relative path normalized to Unicode NFC.",
            "files[].encoding": "File encoding: utf8 or base64.",
            "files[].content": "Raw file text or base64-encoded bytes.",
          },
        },
        VerificationProof: {
          summary:
            "Mandatory writeback proof demonstrating candidate v1 beats baseline v0 on the same published Benchmark.",
          fields: {
            proof_version: 'Schema version, fixed to "1".',
            proof_sha256: "RFC 8785 JCS canonical SHA-256 computed after omitting proof_sha256.",
            target:
              "Target triple { agent_id, source_id, harness_type } matching the active connection.",
            benchmark_id: "Benchmark identifier.",
            benchmark_content_sha256:
              "Pinned Benchmark hash matching both baseline and candidate sides.",
            benchmark_status: 'Must be "published".',
            comparison_basis: 'Fixed to "same_model_same_runs".',
            runtime: "Model runtime settings (provider, model_id, thinking).",
            eval_environment: "Execution environment: target_harness or platform_mirror.",
            evaluator: "Runner kind, version, and isolation mode.",
            baseline:
              "Baseline v0 evaluation fingerprint, metrics, symmetric runs_per_case (>= 2), and coverage.",
            candidate:
              "Candidate v1 evaluation fingerprint, metrics, symmetric runs_per_case, and coverage.",
            "baseline.bundle_sha256":
              "Baseline skill bundle digest; null when the skill does not exist yet.",
            "candidate.bundle_sha256": "Candidate skill bundle digest.",
            "baseline.metrics.tokens":
              "Baseline input and output token counts. They are part of the evaluation_id fingerprint.",
            "candidate.metrics.tokens":
              "Candidate input and output token counts. They are part of the evaluation_id fingerprint.",
            "baseline.data_coverage.sessions":
              "Benchmark sessions the baseline covered. Auto-approval requires each domain's available count to equal sessions.",
            "candidate.data_coverage.sessions":
              "Benchmark sessions the candidate covered. The count must match the baseline.",
            delta: "Metric differences between candidate and baseline.",
            pareto_improved:
              "True only when no comparable metric regresses and at least one strictly improves.",
            regressions: "Per-case regressions; must be [] for automatic approval.",
            gate_policy: "Gate policy: score_strict or pareto.",
            gate_decision: "Decision: approved or override_by_user.",
            override:
              "Manual approval metadata when overridden, or null when approved automatically.",
            candidate_hashes: "Map of skill name to bundle hash matching the skills[] request.",
            signature:
              "Optional L3 Ed25519 signature block; adapters must verify it when trusted keys are configured.",
            "signature.key_id": "Stable identifier of the L3 public key used to sign.",
            "signature.value":
              'Base64url Ed25519 signature over "rsi-proof-sig-v1\\0" || proof_sha256.',
          },
        },
        RsiError: {
          summary:
            "Uniform error envelope pairing closed error codes and phase with redacted repair_hint guidance.",
          fields: {
            "error.code": "Closed snake_case error code.",
            "error.message": "Redacted human-readable error message.",
            "error.phase":
              "Error phase: discovery, pull_traces, push_traces, hook, skills, push, rollback, eval, or internal.",
            "error.retryable": "Whether retrying or backfilling can succeed.",
            "error.repair_hint":
              "Deterministic recovery hint without leaking private benchmark rubrics.",
            "error.details": "Redacted diagnostic details such as expected vs actual hashes.",
          },
        },
      },

      proofChecklist: {
        title: "Adapter 8-step deterministic verification checklist",
        subtitle:
          "The adapter never re-runs benchmarks; any failed step rejects with 422 verification_gate_failed.",
        steps: {
          version_compatible: {
            title: "Version compatible",
            detail: "Confirm proof_version and schema are supported",
          },
          proof_integrity: {
            title: "Tamper check",
            detail: "Recompute RFC 8785 JCS SHA-256 excluding proof_sha256",
          },
          benchmark_locked: {
            title: "Benchmark locked",
            detail: "Verify benchmark_status is published and hashes match both sides",
          },
          gate_satisfied: {
            title: "Gate satisfied",
            detail: "Enforce score_strict or pareto with regressions == [], or complete override",
          },
          coverage_and_symmetry: {
            title: "Coverage & symmetry",
            detail:
              "Require excluded_sessions == 0, messages and tool_calls available counts equal to sessions, and symmetric runs_per_case >= 2",
          },
          target_matched: {
            title: "Target matched",
            detail: "Match target agent_id, source_id, and harness_type to the connection",
          },
          assets_aligned: {
            title: "Assets aligned",
            detail: "Verify candidate_hashes match submitted skills[] and base_hashes entries",
          },
          evaluation_ids_consistent: {
            title: "Evaluation IDs",
            detail: "Recompute and verify baseline and candidate evaluation_id fingerprints",
          },
        },
      },

      revisionMerge: {
        title: "Three-branch revision arbitration for traces.push and pull imports",
        subtitle:
          "Single-writer revision numbers eliminate clock skew and out-of-order overwrites.",
        head: {
          relation: "Relation",
          snapshot: "snapshot mode",
          delta: "delta mode",
          note: "Error code",
        },
        branches: {
          revision_lt_stored:
            "Returns stale_ignored by default (or 409 snapshot_stale when strict); older snapshots never overwrite newer state.",
          revision_eq_stored:
            "Matches both content_sha256 and metadata_sha256: returns duplicate when equal, or 409 revision_conflict on mismatch.",
          revision_gt_stored:
            "snapshot replaces atomically (required on visibility shifts); delta enforces base_revision == stored and hash match.",
        },
      },

      errorRecovery: {
        title: "Six deterministic RsiError recovery actions",
        subtitle:
          "Map every error code and phase to a concrete recovery path for users and repair agents.",
        actors: { agent: "Repair agent", user: "User action", shared: "Shared" },
        head: {
          action: "Action",
          actor: "Actor",
          codes: "Error codes",
          guidance: "Recovery guidance",
        },
        actions: {
          pull_backfill: {
            label: "Pull backfill",
            guidance: "Resume from last_acked_revision or invoke traces.pull by session_id.",
          },
          repush_rebuild: {
            label: "Repush or rebuild",
            guidance: "Fetch stored_revision and advance with a full snapshot payload.",
          },
          reauthorize: {
            label: "Reauthorize",
            guidance: "Refresh control or ingest Bearer tokens and verify required scopes.",
          },
          manual_handle: {
            label: "Manual action",
            guidance: "Confirm /hooks trust, inspect pinned revisions, or review an override.",
          },
          accept_degradation: {
            label: "Accept degradation",
            guidance: "Record unsupported capability or policy denial and halt automatic retries.",
          },
          manual_merge: {
            label: "Manual merge",
            guidance: "Call skills.pull to refresh baseline v0, inspect diffs, and reconcile.",
          },
        },
      },
    },

    quickstart: {
      title: "Connect an external adapter in two steps",
      step1: {
        title: "Choose deployment topology and declare capabilities",
        subtitle:
          "The L3 RSI server binds 127.0.0.1:7373 and the L2 adapter binds 127.0.0.1:7374, using Bearer Token + JSON. Cross-host links must use a TLS reverse proxy or SSH tunnel.",
        modesLabel: "Connection modes",
        bindLabel: "Default bind",
        securityNote:
          "Separate ingest tokens (traces) from control tokens (reads and skill writeback).",
        topologies: {
          bidirectional: {
            name: "Bidirectional (push + pull)",
            summary:
              "Stream incremental traces via traces.push while the platform calls traces.pull, skills.*, and eval.run.",
          },
          outbound_only: {
            name: "Outbound-only (push-only across NAT)",
            summary:
              "Push snapshots outbound with initial connection metadata; inbound pull and writeback stay disabled.",
          },
        },
      },
      step2: {
        title: "Verify the minimal /v1 contract",
        label: "Choose example",
        curl: "HTTP curl",
        typescript: "TypeScript skeleton",
        response: "Sample responses",
      },
    },

    links: {
      title: "Read on",
      items: {
        spec: {
          name: "PRFC-0028",
          text: "RSI API specification: full contract, Codex CLI 0.172.0 verification plan, and v1 boundaries",
        },
        amsp: {
          name: "AMSP protocol page",
          text: "The underlying session stream and record envelope reused by SessionSnapshot",
        },
        prfc18: {
          name: "PRFC-0018",
          text: "AMSP: standardized agent message and trace stream protocol",
        },
        prfc19: {
          name: "PRFC-0019",
          text: "RSI Toolkits: self-improvement workbench and optimizer design",
        },
        repo: {
          name: "PenguinHarness repository",
          text: "Browse the source code and specification docs on GitHub",
        },
      },
    },
  },
};
