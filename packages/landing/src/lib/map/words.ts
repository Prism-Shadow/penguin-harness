/**
 * What a map of any project says. What this project's own map says of PenguinHarness is in
 * `S.map` (../strings.ts), and what a reader's map says of theirs is in its data (map-kit/).
 */
const zh = {
  /** Between items on one line. */
  comma: "，",
  /** The buttons of a canvas. */
  canvas: {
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
    how: "指向或点击模块、插件，查看对应的代码、数据、命令与 Skill",
    /** The trees, each with its one number: what it is of stands before it. */
    trees: {
      files: { title: "项目代码", of: "", unit: "行" },
      data: { title: "数据文件", of: "新装", unit: "" },
      cli: { title: "CLI", of: "输出", unit: "Token" },
      skills: { title: "Skill", of: "", unit: "Token" },
    },
    /** What counted the tokens: each model has a tokenizer of its own. */
    countedWith: (encoding: string) => `按 ${encoding} 分词`,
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
    /** What another project measures as one of the three. */
    named: (metric: string, name: string) => `${metric}：${name}`,
    better: { higher: "越高越好", lower: "越低越好" },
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
  },
  copied: "已复制",
};

export type MapWords = typeof zh;

const en: MapWords = {
  comma: ", ",
  canvas: {
    in: "Zoom in (+)",
    out: "Zoom out (-)",
    actual: "Zoom to 100%",
    fit: "Show all (0)",
    fitShort: "Fit",
    full: "Full screen (F)",
    leave: "Leave full screen (F)",
  },
  board: {
    how: "Point at a module or a plugin, or click it, to see its code, data, commands and Skills",
    trees: {
      files: { title: "Project code", of: "", unit: "lines" },
      data: { title: "Data files", of: "when new", unit: "" },
      cli: { title: "CLI", of: "prints", unit: "tokens" },
      skills: { title: "Skills", of: "", unit: "tokens" },
    },
    countedWith: (encoding) => `Counted with ${encoding}`,
    rest: (count) => `${count} more`,
    inside: (name) => `Inside ${name}`,
    usedBy: (modules) => `Used by ${modules}`,
    usedByMany: (count: number) => `Used by ${count} modules`,
    and: ", ",
    unowned: "Belongs to no single module",
    noModule: "Has no module of its own",
    outside: "Its code is in another repository",
    shared: "shared with others",
    later: "created in use",
    none: "none",
    repositories: "Repositories",
    to: (label, name) => `${label} → ${name}`,
    from: (label, name) => `${name} → ${label}`,
  },
  checklist: {
    title: "Documents and mirrors",
    covered: (done, of) => `${done} of ${of} in place`,
    documents: "Documents",
    module: "Module",
    readers: {
      person: "User docs",
      developer: "Agent development docs",
      agent: "Agent usage docs",
    },
    none: "Missing",
    downloads: "Downloads from outside",
    download: "Download",
    mirror: "Mirror in China",
    fallback: "Automatic switch",
    proof: (download: string, check: string) => `${download}: ${check}, see the code`,
  },
  scenarios: {
    title: "Every scenario aims for",
    goal: "better quality, lower cost, higher speed",
    needs: "Before you start",
    see: "Expected",
    cleanUp: "Clean up",
    and: ", ",
    change: (by, version) => `${by} vs ${version ?? "previous"}`,
    points: (n) => `${n} ${/^.1$/.test(n) ? "point" : "points"}`,
    same: "no change",
    clear: { better: "better", worse: "worse", unclear: "within the spread of single runs" },
    copy: "Copy for your Agent",
    metrics: {
      quality: {
        title: "Quality",
        means: "Share of steps that pass; higher is better",
      },
      cost: { title: "Cost", means: "Cost of one run; lower is better" },
      speed: { title: "Speed", means: "Duration of one run; shorter is better" },
    },
    named: (metric, name) => `${metric}: ${name}`,
    better: { higher: "higher is better", lower: "lower is better" },
    seconds: (n) => `${n} s`,
    unmeasured: "Not measured",
    next: "Next",
    history: (metric, points) => `${metric}: ${points}`,
    open: (what) => `${what}, see every version`,
    metric: "Metric",
    close: "Close",
    runs: {
      version: "Version",
      date: "Date",
      steps: "Steps passed",
      cost: "Cost",
      time: "Time",
    },
  },
  copied: "Copied",
};

export const mapWords = { zh, en };
