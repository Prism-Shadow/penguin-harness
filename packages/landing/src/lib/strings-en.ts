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
    release0223:
      "PenguinHarness 0.2.23: take control of the agent's browser, one download panel — see release notes",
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
    map: "Harness Map",
    amsp: "AMSP",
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
    tagline: "The unified self-evolving foundation for agent apps, dozens of times cheaper.",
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
    title: "A built-in multi-agent self-evolution workbench",
    subtitle:
      "An Optimizer dispatches parallel Evaluators to score every case, then rewrites the target agent's prompts and Skills, keeping only what scores higher.",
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

  rsi: {
    eyebrow: "Agent not good enough yet?",
    title: "Let your agents improve themselves",
    subtitle: [
      "Dozens of RSI algorithms come built in. Start one with a sentence, for under US$2.",
      "In the spirit of LlamaFactory, every app plugs into one base and evolves with the rest.",
    ],
    iface: "One RSI interface",
    pairs: "N apps × N algorithms",
    toolkit: "RSI toolkit",
  },

  quickstart: {
    title: "Install the desktop app in one step",
    subtitle:
      "The desktop app ships its own local server and full interface, ready once installed. On a server, one command installs it for the Web UI or terminal.",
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
    eyebrow: "Want an agent app of your own?",
    os: "Describe an agent app in a sentence, with hot reload",
    subtitle: [
      "Say what you need and the app lands in your App Center. Ask for a change and it hot-reloads, no restart.",
      "Share the ones you like on the app market.",
    ],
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

  harnessOs: {
    eyebrow: "Too many agent apps to keep track of?",
    title: "One Harness OS. Shared tokens, shared memory.",
    subtitle: [
      "A classic OS schedules CPU and memory. A Harness OS schedules model tokens and Agent Memory.",
      "Coding and operations agents run in one framework, sharing context and each other's experience.",
    ],
    before: "Loose Harnesses",
    beforeNote: "Each on its own, fighting over compute and wasting tokens",
    rateDetail: "Rate limit reached",
    quota: "Token quota exhausted",
    quotaDetail: "Model tokens left this month: 0",
    env: "Environment conflict",
    envDetail: "Port 3000 in use, dependency clash",
    card: "Harness OS scheduler",
    cardNote: "One schedule for model tokens and Agent Memory",
    classic: "Classic OS schedules",
    harness: "Harness OS schedules",
    memory: "Memory",
    tokens: "Model tokens",
    queue: "Task queue by priority",
    kinds: { coding: "Coding agent", operations: "Operations agent" },
    queued: "Queued",
    running: "Running",
    done: "Done",
    dailyCap: "Daily cap",
    shared: "Every app shares context and reuses the others' experience",
    noFights: "No resource fights",
    withinBudget: "Within budget",
  },

  pillars: {
    title: "An extremely lightweight agent architecture",
    subtitle: "An agent is a set of files. Self-evolution changes the files, never the model.",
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
    title: "Every agent component, integrated",
    subtitle:
      "An agent library gives you only the loop that calls the model and its tools. PenguinHarness integrates the rest.",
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
    title: "Already in production at real companies",
    subtitle: "Agents two companies built with PenguinHarness now run in production.",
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
    title: "Dozens of times cheaper",
    subtitle:
      "Accuracy on par with Claude Code and OpenAI Codex. Each product runs on the model it is usually paired with; we compare accuracy, Tokens used and cost.",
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
    title: "Join the community and explore the future of self-evolution",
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
      /** The directory's first category tab. */
      allCategories: "All",
      facetCategory: "Category",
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
    filterMerged: "Merged",
    filterOpen: "Open & Draft",
    filterAll: "All",
    openRevisions: (count: number) => `${count} open ${count === 1 ? "PR" : "PRs"}`,
    draftBadge: "Draft",
    /** An RFC page's computed header (RfcDocMeta). */
    metaVersion: "Current version",
    metaUpdated: "Updated",
    metaPrs: "Latest PR",
    metaNoPrs: "None yet",
    notes: [
      "**Pull Request**: Each entry shows the `request-for-comments` PR carrying it (`[icon] #PR-number` with GitHub's `Merged`, `Open`, or `Draft` status icon); merged RFCs in `rfcs/` link to their in-site page.",
      "**Single index**: The tree above is generated from `rfcs/` and `request-for-comments` PR statuses at build time.",
      "**Header**: An RFC page lists the `request-for-comments` pull requests that edit it; its date is the last day one was opened or merged.",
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

  map: {
    title: "Harness Map",
    comma: ", ",
    description:
      "The technical map of PenguinHarness: what it does, how it runs, what it is made of, and how to take part. Let your Agent know the whole project in minutes.",
    lead: "The technical map of PenguinHarness. Let your Agent know the whole project in minutes",
    about:
      "Made from the code, and as old as this version. Select anything to see what it does and where its code is.",
    world: {
      title: "World map",
      views: "Choose a picture",
      tabs: { features: "Product", architecture: "Code", repositories: "Repositories" },
    },
    forAgent: {
      copy: "Copy for your Agent",
      prompt: (url) =>
        `Read ${url} to the end first. It is the technical map of PenguinHarness: its features, code, commands, plugins and repositories.\n\nThen tell me in a few sentences what it consists of, and ask me what I want to do.`,
    },
    features: {
      title: "The whole picture",
      loop: {
        engine: "Agent engine",
        where: "On your computer, or a remote machine",
        model: "Model",
        modelNote: "Your choice, any provider",
        call: "Calls a tool",
        again: "Until it is done",
        result: "Sees the result",
        tools: "Tools",
        hands: { shell: "Shell", files: "Files", subagents: "Subagents" },
        trace: "Trace",
        traceNote: "Every step is kept; a restart carries on",
      },
      ways: {
        manage: "Who does it, and where",
        ask: "Task",
        answer: "Answer",
        work: "Shared with you",
        wake: "Starts it",
        core: "Models, plugins, and what it cost",
      },
    },
    architecture: {
      title: "Code architecture",
      choose: "Choose a component to see where its code is",
      component: "Component",
      all: "All the code",
      bands: {
        entrances: "Ways in",
        server: "Server",
        libraries: "Libraries",
        engine: "Engine and protocols",
        data: "Data folder",
      },
      rows: ["Upper", "Middle", "Base"],
      notes: {
        messaging: "Telegram, WeChat, others",
        api: "for your own programs",
        mmsp: "one format, any model",
      },
      plugins: "Plugins",
      texts: (n) => `${n} more, mostly texts`,
      plugs: {
        entrances: "Pages, commands",
        server: "Server modules",
        engine: "Skills, hooks, MCP",
      },
      into: (band) => `into: ${band}`,
      aside: "Sites and tools",
      lines: " lines",
      linesOf: (all) => ` of ${all} lines`,
      legend: "Lines of code, without tests. What is above uses what is below, never the reverse.",
      uses: (name, uses, by) => `${name} uses ${uses}, and ${by} use it`,
      made: (title, lines, boxes) =>
        `${title}: ${lines} lines in ${boxes} ${boxes === 1 ? "place" : "places"}`,
    },
    components: {
      title: "Components and their guides",
      table: "The code, commands, data and three guides of each component",
      component: "Component",
      code: "Code",
      cli: "CLI",
      data: "Data",
      guides: "Three guides, one click to read",
      readers: { person: "For people", developer: "Dev Skill", agent: "Use Skill" },
      unit: {
        code: "lines",
        cli: "commands",
        data: "entries",
        person: "words",
        developer: "chars",
        agent: "chars",
      },
      count: {
        cli: (n) => (n === 1 ? "1 command" : `${n} commands`),
        data: (n) => (n === 1 ? "1 data entry" : `${n} data entries`),
      },
      guideOf: (component, reader) => `${component}: ${reader}`,
      made: "Made of",
      skills: "Skills",
      goal: "Good means",
      usedBy: { person: "How a person uses it", agent: "How an Agent uses it" },
      moreFor: {
        person: "More documents",
        developer: "More for developing it",
        agent: "More for an Agent",
      },
      cannot: "Not possible",
      nothing: "none",
      lines: (n) => `${n} lines`,
      skill: (always, used, further) =>
        `always ${always}, when used ${used}${further ? `, extra files ${further}` : ""} characters`,
      shared: "Shared by all",
      counted: "see below",
    },
    scenarios: {
      title: "Scenarios",
      done: (done: number, all: number) =>
        done === all ? "Works from end to end" : `${done} of ${all} steps work`,
      tested: "checked on every change",
      untested: "no automatic check yet",
      missing: "Missing",
    },
    lessons: {
      title: "What we learned",
      principles: "Design principles",
      goals: "What good means",
      research: "Try it, then decide",
      of: {
        quality: {
          title: "Quality",
          aim: "Right, and better each time",
          measured: { value: "56 → 70", of: "points after self-evolution, on 30 new tasks" },
        },
        cost: {
          title: "Cost",
          aim: "Pay only for what is used",
          measured: { value: "80% less", of: "for input, with the cache (estimated)" },
        },
        speed: { title: "Speed", aim: "What can run at once does", measured: null },
      },
      steps: [
        { title: "A new idea", note: "written as a guess that can fail" },
        { title: "Principles and goals", note: "where they are clear, decide" },
        { title: "The smallest experiment", note: "the same tasks, old and new, a few times" },
        { title: "Keep it or drop it", note: "write back what was learned" },
      ],
      tried: {
        title: "These three Skills were tried too",
        value: "14 → 18",
        of: "of 24 past decisions an Agent got right. A small sample, not yet proof",
      },
    },
    lists: {
      title: "In numbers",
      numbers: {
        features: "components",
        lines: "lines of code",
        packages: "packages and libraries",
        commands: "CLI commands",
        skills: "Skills",
      },
      views: "Choose a list",
      tabs: {
        features: "Components",
        code: "Code",
        cli: "CLI",
        data: "Data folder",
        skills: "Skills",
        defaults: "Defaults",
        versions: "Versions",
      },
      byHand: "by a person",
      amount: {
        code: (n) => `${n} packages and libraries`,
        cli: (n) => `${n} commands`,
        data: (n) => `${n} files and folders`,
        skills: (n) => `${n} Skills`,
      },
      limit: (n) => `, limit ${n}`,
      full: (n) => `, at the limit of ${n}`,
      lines: (n) => `. ${n} lines of code`,
      unserved: {
        code: (n) => (n === 1 ? "1 has no feature yet" : `${n} have no feature yet`),
        cli: (n) => (n === 1 ? "1 has no feature yet" : `${n} have no feature yet`),
        data: (n) => (n === 1 ? "1 has no feature yet" : `${n} have no feature yet`),
        skills: (n) => (n === 1 ? "1 plugin is for no feature" : `${n} plugins are for no feature`),
      },
      made: {
        code: (n, feature) =>
          `${n} ${n === 1 ? "package or library is" : "packages and libraries are"} made for ${feature}`,
        cli: (n, feature) => `${n} ${n === 1 ? "command is" : "commands are"} made for ${feature}`,
        data: (n, feature) => `${n} ${n === 1 ? "entry is" : "entries are"} kept for ${feature}`,
        skills: (n, feature) =>
          `${n} ${n === 1 ? "plugin or Skill is" : "plugins and Skills are"} made for ${feature}`,
      },
      madeNone: (feature) => `Nothing in this tree is made for ${feature} alone`,
      read: (feature) => `About ${feature}`,
      all: "Show all",
      features: "Features",
      parts: { code: "packages", cli: "commands", data: "files", skills: "plugins" },
      unit: { code: "lines of code", cli: "subcommands", data: "", skills: "lines of code" },
      pick: "Feature",
      pickAll: "All features",
      shared: (n) => `${n} shared by all features`,
      base: "shared by all features",
      none: "for no feature",
      inside: (n) => `${n}`,
      insideOf: (n, limit) => `${n}, limit ${limit}`,
      open: (name, n) => `Open ${name}, ${n} inside`,
      shut: (name) => `Close ${name}`,
    },
    repositories: {
      title: "Repositories and taking part",
      begin: {
        copy: "Copy setup prompt",
        steps: ["Paste it into your coding Agent", "Say what you want to change"],
        preview: "See what it says",
      },
      blocks: {
        extensions: "Plugins and apps",
        evaluation: "Evaluation and self-evolution",
        protocols: "Protocols",
        community: "Community",
      },
      names: {
        "penguin-harness": "PenguinHarness",
        "penguin-remote-client": "Remote access client",
        "penguin-harness-plugins": "Plugin index",
        "penguin-harness-apps": "Optional apps",
        "penguin-harness-languages": "Syntax highlighting",
        "penguin-harness-pet": "Desktop pets",
        "penguin-harness-llm-dev": "Model fine-tuning",
        "penguin-harness-im-connector": "Chat software",
        "travel-agent": "Travel Agent",
        "model-message-stream-protocol": "MMSP model protocol",
        "universal-evolution-protocol": "UEP evolution protocol",
        "penguin-harness-rsi-platform": "Workbench and methods",
        "penguin-harness-benchmark": "Benchmarks",
        GDPevo: "Business tasks",
        "penguin-harness-autobench": "Benchmark writer",
        "penguin-harness-leaderboard": "Results page",
        "awesome-rsi": "Paper index",
        "penguin-harness-community": "Community site",
        artspec: "RFC tools",
      },
      arrows: {
        list: "Listed in",
        install: "Install",
        pick: "Tasks",
        import: "Import",
        methods: "Methods listed",
        builtIn: "Built in",
        library: "Used for",
        check: "Checks",
        reach: "Connects",
      },
      ports: {
        install: "Plugin market",
        builtIn: "Workbench",
        library: "Model requests",
      },
      accepts: "What it takes",
      reaches: "How it reaches users",
      skills: "Skills to develop with",
      similar: (name) => `What ${name} is easily taken for`,
      unlike: "Easily mixed up with",
      folders: "Where to look",
      copy: "Copy contributing prompt",
      github: "Open on GitHub",
      elsewhere: (repository) => `in ${repository}`,
    },
    copied: "Copied",
    item: "A step of a release",
    status: { shipped: "Shipped", experimental: "Experimental", planned: "Planned" },
    kind: {
      region: "Region",
      group: "Group",
      scenario: "Scenario",
      entrance: "Way in",
      capability: "Feature",
      part: "Part",
      library: "Library",
      package: "Package",
      plugin: "Plugin",
      command: "CLI command",
      skill: "Skill",
      folder: "Folder",
      file: "Data file",
      default: "Default",
      standard: "Standard",
      principle: "Design principle",
      stage: "Stage",
      doc: "Docs",
      repository: "Repository",
    },
    panel: {
      label: "Details",
      close: "Close",
      can: "What you can do",
      begin: "How to begin",
      developers: "For developers",
      consists: "For developers: what it is made of",
      reference: "Code reference",
      facts: "Numbers",
      made: "Made for it",
      serves: "Made for",
      servesAll: "Shared by all features.",
      servesNone: "It serves no feature yet.",
      connected: "Connected to",
      code: "In the code",
      commands: "CLI commands",
      parts: "Inside",
      links: "Read on",
      within: "Part of",
      readMore: "Read more",
      more: (n) => `${n} more`,
      less: "Show less",
    },
    search: {
      button: "Find a feature, command, file...",
      label: "Find a place on the map",
      placeholder: "A feature, library, command, file, Skill...",
      start: "Type a name to open it",
      noResults: "Nothing on the map by that name",
      noResultsHint: "Try a shorter word",
      results: "Places",
      close: "Close",
      keyboardHint: "Up and down to choose, Enter to go",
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
        "Each record is one line of the Trace, byte for byte, except the partial_* fragments, which only stream live. Pick one to see an example and its fields. A client ignores a type or field it does not know.",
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
            "session.modalities":
              "The three counts split by modality (text, image, video, audio, and billed tool calls in output only); present only when something is not text.",
            request: "This request's counts.",
            "request.cache_read": "Input tokens this request read from the cache.",
            "request.cache_write": "Input tokens this request wrote to the cache.",
            "request.output": "This request's output tokens, thinking included.",
            "request.total": "Every token this request counted.",
            "request.modalities": "This request's split by modality, on the same rule.",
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
};
