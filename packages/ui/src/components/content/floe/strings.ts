/**
 * The words Floe blocks say on their own: the names of what a model does not write (a chart's
 * table switch, an evolution's facts, a control's fallback label). One dictionary per language,
 * read by the language the host gives (`useFloeHost().lang`), so a page outside the Web App (the
 * public site's replays) draws the blocks without a dictionary of its own.
 */
import type { FloeCheckResult, FloeEvolutionCheck, FloeLang } from "@prismshadow/floe";

export interface FloeStrings {
  source: string;
  asOf: (when: string) => string;
  from: (figure: string) => string;
  showTable: string;
  hideTable: string;
  noReading: string;
  /** The first column of a chart's table, when its axis has no name. */
  item: string;
  value: string;
  share: string;
  chart: string;
  chartKeys: string;
  tabs: string;
  steps: string;
  timeline: string;
  statusDone: string;
  statusNow: string;
  statusTodo: string;
  tone: { info: string; success: string; warning: string; danger: string };
  choose: string;
  submit: string;
  missing: (count: number) => string;
  required: string;
  increase: string;
  decrease: string;
  /** A block that cannot be drawn shows its text; this says so to a screen reader. */
  shownAsText: string;
  evolution: {
    name: string;
    running: string;
    outcome: { improved: string; kept: string; rolled_back: string };
    /** Under the outcome of an upgrade that was taken back after the report. */
    undone: string;
    undoneTag: string;
    /** Opens the points, the check and the causes behind the outcome. */
    details: string;
    phase: { baseline: string; review: string; optimize: string; verify: string };
    /** What the run is doing now, in one sentence. */
    doing: { baseline: string; review: string; optimize: string; verify: string };
    /** The outcome in one sentence: what this run measured, and the version in use now. */
    result: {
      improved: (version?: string) => string;
      kept: string;
      noPointsLost: string;
      notHigher: (version?: string) => string;
      checkWorse: (kind: FloeEvolutionCheck["kind"], version?: string) => string;
      notConfirmed: (version?: string) => string;
    };
    score: string;
    agent: string;
    unchanged: string;
    skill: string;
    agentsMd: string;
    chart: string;
    axis: string;
    /** Before the criteria a reader can add to the chart, one at a time. */
    compare: string;
    compareNone: string;
    criterion: string;
    change: string;
    outOf: (max: string) => string;
    /** Under the name of an attempt that never became a version. */
    notAdopted: string;
    /** An attempt under a narrow chart, where its whole name has no room. */
    attemptShort: (n: number) => string;
    /** Over the attempts that were turned down, each with its reason. */
    whyNot: string;
    /** Under the score: the version it belongs to ran them, and how many held before. */
    trials: (passed: number, total: number, before?: number) => string;
    /** The row of the points, and the headings over what was measured and what was judged. */
    trialsPassed: string;
    measured: (trials?: number) => string;
    byJudges: (kept: boolean) => string;
    /** Over a table in which nothing was measured. A run that kept its version had reviewers only. */
    allOpinion: (kept: boolean) => string;
    /**
     * Under such a score. No test was possible, or the report only shows that none was run.
     */
    opinion: (kept: boolean, testPossible: boolean) => string;
    sibling: string;
    retest: string;
    /** What the check's two figures say. Not "passed": a low score that held is no pass. */
    checkResult: Record<FloeEvolutionCheck["kind"], Record<FloeCheckResult, string>>;
    /** How judges compared the versions, where they did. */
    blind: string;
    causes: string;
    lesson: string;
    /** Beside a criterion nobody could look up or run, which therefore has no points. */
    unverified: string;
    untested: (count: number) => string;
  };
}

const staysEn = (version?: string) =>
  version === undefined ? "the Agent stays as it was" : `the Agent stays on ${version}`;
const staysZh = (version?: string) =>
  version === undefined ? "智能体保持原版本" : `智能体保持 ${version}`;

export const FLOE_STRINGS: Readonly<Record<FloeLang, FloeStrings>> = {
  en: {
    source: "Source",
    asOf: (when) => `As of ${when}`,
    from: (figure) => `from ${figure}`,
    showTable: "Show table",
    hideTable: "Hide table",
    noReading: "—",
    item: "Item",
    value: "Value",
    share: "Share",
    chart: "Chart",
    chartKeys: "Use the arrow keys to read the values",
    tabs: "Views",
    steps: "Steps",
    timeline: "Timeline",
    statusDone: "Done",
    statusNow: "In progress",
    statusTodo: "To do",
    tone: { info: "Note", success: "Good", warning: "Caution", danger: "Warning" },
    choose: "Choose…",
    submit: "Put in the message box",
    missing: (count) => (count === 1 ? "1 answer is missing" : `${count} answers are missing`),
    required: "Required",
    increase: "Increase",
    decrease: "Decrease",
    shownAsText: "Shown as text",
    evolution: {
      name: "Self-evolution",
      running: "Running",
      outcome: { improved: "Upgraded", kept: "Unchanged", rolled_back: "Rolled back" },
      undone: "This upgrade was undone later. The report shows the run as it was.",
      undoneTag: "Undone",
      details: "Details",
      phase: { baseline: "Answer", review: "Review", optimize: "Learn", verify: "Retest" },
      doing: {
        baseline: "Doing the task properly first",
        review: "Scoring the first answer and finding why points were lost",
        optimize: "Turning the causes into a lesson the Agent can reuse",
        verify: "Redoing the task with the lesson, then scoring both versions",
      },
      result: {
        improved: (v) =>
          v === undefined
            ? "It scored higher this time, and the new version is saved"
            : `It scored higher this time and moved up to ${v}`,
        kept: "Nothing was changed",
        noPointsLost: "No points lost in this review, so nothing was changed",
        notHigher: (v) => `It did not score higher this time, so ${staysEn(v)}`,
        checkWorse: (kind, v) =>
          `It scored higher here but ${kind === "retest" ? "not when tested again" : "lower on a similar task"}, so ${staysEn(v)}`,
        notConfirmed: (v) => `The gain was not confirmed, so ${staysEn(v)}`,
      },
      score: "Score",
      agent: "Agent version",
      unchanged: "not changed",
      skill: "Skill",
      agentsMd: "Standing rule",
      chart: "Score by version",
      axis: "Share of full marks, %",
      compare: "Compare with",
      compareNone: "None",
      criterion: "Criterion",
      change: "Change",
      outOf: (max) => `of ${max}`,
      notAdopted: "not adopted",
      attemptShort: (n) => `Try ${n}`,
      whyNot: "Why not adopted",
      trials: (passed, total, before) =>
        `${passed} of ${total} trials passed${before === undefined ? "" : `, ${before} before`}`,
      trialsPassed: "Trials passed",
      measured: (trials) =>
        trials === undefined
          ? "Measured by running it"
          : `Measured: every version ran the same ${trials} trials`,
      byJudges: (kept) => `Scored by ${kept ? "reviewers" : "judges"}`,
      allOpinion: (kept) => `All points are the ${kept ? "reviewers'" : "judges'"} opinion`,
      opinion: (kept, testPossible) =>
        `All points are the ${kept ? "reviewers'" : "judges'"} opinion. ${testPossible ? "No test was run." : "No test could be run."}`,
      sibling: "Checked on another task",
      retest: "Second independent retest",
      checkResult: {
        sibling: { higher: "Higher", same: "Not worse", lower: "Worse" },
        retest: { higher: "Higher", same: "Not higher", lower: "Worse" },
      },
      blind: "The judges scored without knowing which version wrote each answer.",
      causes: "Why points were lost",
      lesson: "What it learned",
      unverified: "not verified",
      untested: (count) =>
        count === 1
          ? "1 file of the Agent has changed without a test since its last upgrade"
          : `${count} files of the Agent have changed without a test since its last upgrade`,
    },
  },
  zh: {
    source: "来源",
    asOf: (when) => `截至 ${when}`,
    from: (figure) => `原 ${figure}`,
    showTable: "查看表格",
    hideTable: "收起表格",
    noReading: "—",
    item: "项目",
    value: "数值",
    share: "占比",
    chart: "图表",
    chartKeys: "用方向键逐点查看数值",
    tabs: "视图",
    steps: "步骤",
    timeline: "时间线",
    statusDone: "已完成",
    statusNow: "进行中",
    statusTodo: "待办",
    tone: { info: "说明", success: "好消息", warning: "注意", danger: "警告" },
    choose: "请选择…",
    submit: "填入输入框",
    missing: (count) => `还有 ${count} 项未填`,
    required: "必填",
    increase: "增加",
    decrease: "减少",
    shownAsText: "以文本显示",
    evolution: {
      name: "自进化",
      running: "进行中",
      outcome: { improved: "已升级", kept: "未改动", rolled_back: "已退回" },
      undone: "这次升级后来已撤销，报告保留当时的记录。",
      undoneTag: "已撤销",
      details: "详情",
      phase: { baseline: "作答", review: "评审", optimize: "学习", verify: "复测" },
      doing: {
        baseline: "先认真完成一遍任务",
        review: "正在给初版打分，并找出丢分原因",
        optimize: "正在把丢分原因整理成可复用的经验",
        verify: "正在带着新经验重做，并给两个版本打分",
      },
      result: {
        improved: (v) =>
          v === undefined ? "这次考得更好，新版本已保存" : `这次考得更好，已升级到 ${v}`,
        kept: "未作改动",
        noPointsLost: "这次评审没有丢分，未作改动",
        notHigher: (v) => `这次没有考得更好，${staysZh(v)}`,
        checkWorse: (kind, v) =>
          `本题得分更高，但${kind === "retest" ? "再测一次没有提高" : "同类题变差了"}，${staysZh(v)}`,
        notConfirmed: (v) => `提高没有得到确认，${staysZh(v)}`,
      },
      score: "得分",
      agent: "智能体版本",
      unchanged: "未变",
      skill: "Skill",
      agentsMd: "长期规则",
      chart: "各版本得分",
      axis: "得分占满分的比例，%",
      compare: "对照",
      compareNone: "无",
      criterion: "指标",
      change: "变化",
      outOf: (max) => `满分 ${max}`,
      notAdopted: "未采用",
      attemptShort: (n) => `尝试 ${n}`,
      whyNot: "未采用的原因",
      trials: (passed, total, before) =>
        `${total} 道测试通过 ${passed} 道${before === undefined ? "" : `，原来 ${before} 道`}`,
      trialsPassed: "通过的测试",
      measured: (trials) =>
        trials === undefined ? "实测" : `实测：每个版本都跑同样的 ${trials} 道测试`,
      byJudges: (kept) => `由${kept ? "复核者" : "评委"}打分`,
      allOpinion: (kept) => `得分全部是${kept ? "复核者" : "评委"}的判断`,
      opinion: (kept, testPossible) =>
        `得分全部是${kept ? "复核者" : "评委"}的判断，${testPossible ? "没有运行测试" : "没有可运行的测试"}。`,
      sibling: "换一道同类题检查",
      retest: "第二次独立复测",
      checkResult: {
        sibling: { higher: "提高了", same: "没有变差", lower: "变差了" },
        retest: { higher: "提高了", same: "没有提高", lower: "变差了" },
      },
      blind: "评委打分时不知道每份结果出自哪个版本。",
      causes: "丢分原因",
      lesson: "学到的经验",
      unverified: "未核实",
      untested: (count) => `上次升级后，智能体有 ${count} 个文件改动过但没有经过测试`,
    },
  },
};
