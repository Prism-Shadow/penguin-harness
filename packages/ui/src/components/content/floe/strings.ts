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
    outcome: {
      improved: string;
      kept: string;
      rolled_back: string;
      better: string;
      corrected: string;
    };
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
      improved: (harder: boolean, version?: string) => string;
      kept: string;
      noPointsLost: string;
      notHigher: (version?: string) => string;
      checkWorse: (kind: FloeEvolutionCheck["kind"], version?: string) => string;
      notConfirmed: (version?: string) => string;
      /** The result is better and the reader has it, but the Agent did not change. */
      better: (harder: boolean, version?: string) => string;
      /** The better result is there; what becomes of the version is decided after it. */
      confirmed: string;
      /** Where an earlier report has the result: only what became of the version. */
      upgraded: (from?: number, to?: number) => string;
      stays: (version?: string) => string;
    };
    /** What the run does after it handed over the result: true during it, after it and without it. */
    next: string;
    /** The run ended before the lesson was checked. */
    notChecked: string;
    /** Under that: what became of the lesson, with the reason where the check is one. */
    notSaved: (check?: FloeEvolutionCheck["kind"]) => string;
    /** The scores are about a harder task than the reader's own, and why. */
    harder: (title: string) => string;
    score: string;
    scoreHarder: string;
    /** What is said in other words when the figures count situations in which the result was used. */
    situations: Pick<FloeStrings["evolution"], "score" | "chart" | "axis" | "outOf" | "causes"> & {
      result: Pick<FloeStrings["evolution"]["result"], "improved" | "notHigher" | "checkWorse"> & {
        kept: string;
      };
      /** Another task is still scored in points, and says so beside the situations. */
      outOfPoints: (max: string) => string;
      /** Of a result that was good already and had something wrong put right in it. */
      mended: string;
      /** Over what was put right in it, and over what was left. */
      corrected: string;
      open: string;
    };
    /** Over what is better in words, and before each of its two states where they are read out. */
    gains: string;
    gainsHarder: string;
    was: string;
    now: string;
    agent: string;
    unchanged: string;
    skill: string;
    agentsMd: string;
    chart: (rounds: boolean) => string;
    /** Over the chart: what its points are, whose task they are about, and the axis. */
    axis: (rounds: boolean, harder: boolean, max: string) => string;
    /** Beside the mark of the chart's line, and where a refused result scored above that line. */
    bestOf: (score: string) => string;
    inUse: (score: string) => string;
    /** Before the criteria a reader can add to the chart, one at a time. */
    compare: string;
    compareNone: string;
    criterion: string;
    change: string;
    outOf: (max: string) => string;
    /** Under a table that has no room for every round. */
    between: string;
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
    measured: (rounds: boolean, trials?: number) => string;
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
      outcome: {
        improved: "Upgraded",
        kept: "Unchanged",
        rolled_back: "Rolled back",
        better: "Better result",
        corrected: "Corrected",
      },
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
        improved: (harder, v) =>
          `It scored higher ${harder ? "on a harder task" : "this time"}${v === undefined ? ", and the new version is saved" : ` and moved up to ${v}`}`,
        kept: "Nothing was changed",
        noPointsLost: "No points lost in this review, so nothing was changed",
        notHigher: (v) => `It did not score higher this time, so ${staysEn(v)}`,
        checkWorse: (kind, v) =>
          `It scored higher here but ${kind === "retest" ? "not when tested again" : "lower on a similar task"}, so ${staysEn(v)}`,
        notConfirmed: (v) => `The gain was not confirmed, so ${staysEn(v)}`,
        better: (harder, v) =>
          `${harder ? "The harder task went better" : "You have a better result"}; ${staysEn(v)}`,
        confirmed: "The gain is confirmed",
        upgraded: (from, to) =>
          from === undefined
            ? "The Agent was upgraded"
            : `The Agent moved up from v${from} to v${to}`,
        stays: (v) => staysEn(v).replace("the", "The"),
      },
      next: "The next step is to check whether this also helps on other tasks. Whether the Agent is upgraded is decided after that.",
      notChecked:
        "The check of what worked here was not finished, so it was not saved as a lesson.",
      notSaved: (check) =>
        check === undefined
          ? "What worked here was not saved as a lesson."
          : `What worked here did not help ${check === "retest" ? "when tested again" : "on another task"}, so it was not saved as a lesson.`,
      harder: (title) =>
        `Your own result had next to nothing left to improve, so the Agent was tried on a harder task: ${title}.`,
      score: "Score",
      situations: {
        score: "Situations handled",
        chart: (rounds) => `Situations handled by ${rounds ? "round" : "version"}`,
        axis: (_rounds, _harder, max) => `Situations handled, of ${max}`,
        outOf: (max) => `of ${max}`,
        causes: "Situations the first result did not handle",
        result: {
          improved: (_, v) =>
            `The result is better${v === undefined ? ", and the new version is saved" : `, and the Agent moved up to ${v}`}`,
          kept: "The result was good already, so no second version was made",
          notHigher: (v) => `The second version handles no more situations, so ${staysEn(v)}`,
          checkWorse: (_, v) =>
            `The result is better here but lower on a similar task, so ${staysEn(v)}`,
        },
        outOfPoints: (max) => `of ${max} points`,
        mended: "The result was good already, and what was wrong in it is corrected",
        corrected: "What was corrected",
        open: "Situations still not handled",
      },
      scoreHarder: "Score on the harder task",
      gains: "What is better in your result",
      gainsHarder: "What is better on the harder task",
      was: "Before:",
      now: "Now:",
      agent: "Agent version",
      unchanged: "not changed",
      skill: "Skill",
      agentsMd: "Standing rule",
      chart: (rounds) => `Score by ${rounds ? "round" : "version"}`,
      axis: (rounds, harder) =>
        `Score by ${rounds ? "round" : "version"}${harder ? " on the harder task" : ""}, % of full marks`,
      bestOf: (score) => `${score}, best so far`,
      inUse: (score) => `${score}, result in use`,
      compare: "Compare with",
      compareNone: "None",
      criterion: "Criterion",
      change: "Change",
      outOf: (max) => `of ${max}`,
      between: "The chart has the results left out here.",
      notAdopted: "not adopted",
      attemptShort: (n) => `Try ${n}`,
      whyNot: "Why not adopted",
      trials: (passed, total, before) =>
        `${passed} of ${total} trials passed${before === undefined ? "" : `, ${before} before`}`,
      trialsPassed: "Trials passed",
      measured: (rounds, trials) =>
        trials === undefined
          ? "Measured by running it"
          : `Measured: every ${rounds ? "round" : "version"} ran the same ${trials} trials`,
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
      blind: "The judges scored without knowing which answer was the new one.",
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
      outcome: {
        improved: "已升级",
        kept: "未改动",
        rolled_back: "已退回",
        better: "结果更好",
        corrected: "已改正",
      },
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
        improved: (harder, v) =>
          `${harder ? "更难的题考得更好" : "这次考得更好"}，${v === undefined ? "新版本已保存" : `已升级到 ${v}`}`,
        kept: "未作改动",
        noPointsLost: "这次评审没有丢分，未作改动",
        notHigher: (v) => `这次没有考得更好，${staysZh(v)}`,
        checkWorse: (kind, v) =>
          `本题得分更高，但${kind === "retest" ? "再测一次没有提高" : "同类题变差了"}，${staysZh(v)}`,
        notConfirmed: (v) => `提高没有得到确认，${staysZh(v)}`,
        better: (harder, v) =>
          `${harder ? "更难的那道题做得更好了" : "你拿到的结果更好了"}，${staysZh(v)}`,
        confirmed: "提高已得到确认",
        upgraded: (from, to) =>
          from === undefined ? "智能体已升级" : `智能体已从 v${from} 升级到 v${to}`,
        stays: staysZh,
      },
      next: "下一步是检验这次的做法对其他任务是否也有帮助，之后才决定智能体要不要升级。",
      notChecked: "对这次做法的检验没有做完，所以没有保存为经验。",
      notSaved: (check) =>
        check === undefined
          ? "这次有效的做法没有保存为经验。"
          : `这次有效的做法${check === "retest" ? "再测一次没有帮助" : "放到另一道题上没有帮助"}，所以没有保存为经验。`,
      harder: (title) =>
        `你自己的结果几乎没有可提高的地方，所以换了一道更难的同类题来考智能体：「${title}」。`,
      score: "得分",
      situations: {
        score: "能应对的情境",
        chart: (rounds) => (rounds ? "各轮能应对的情境" : "各版本能应对的情境"),
        axis: (_rounds, _harder, max) => `能应对的情境，共 ${max} 个`,
        outOf: (max) => `共 ${max} 个`,
        causes: "初版没能应对的情境",
        result: {
          improved: (_, v) => `结果更好了，${v === undefined ? "新版本已保存" : `已升级到 ${v}`}`,
          kept: "结果本来就很好，没有再做第二版",
          notHigher: (v) => `第二版没有应对更多情境，${staysZh(v)}`,
          checkWorse: (_, v) => `这次的结果更好，但同类题变差了，${staysZh(v)}`,
        },
        outOfPoints: (max) => `满分 ${max} 分`,
        mended: "结果本来就很好，说错的地方已经改正",
        corrected: "改正了什么",
        open: "仍未能应对的情境",
      },
      scoreHarder: "更难那道题的得分",
      gains: "你的结果好在哪里",
      gainsHarder: "更难那道题好在哪里",
      was: "之前：",
      now: "现在：",
      agent: "智能体版本",
      unchanged: "未变",
      skill: "Skill",
      agentsMd: "长期规则",
      chart: (rounds) => (rounds ? "各轮得分" : "各版本得分"),
      axis: (rounds, harder) =>
        `${harder ? "更难那道题的" : ""}${rounds ? "各轮得分" : "各版本得分"}，占满分的 %`,
      bestOf: (score) => `${score}（迄今最高）`,
      inUse: (score) => `${score}（采用的结果）`,
      compare: "对照",
      compareNone: "无",
      criterion: "指标",
      change: "变化",
      outOf: (max) => `满分 ${max}`,
      between: "这里没有列出的各轮见上图。",
      notAdopted: "未采用",
      attemptShort: (n) => `尝试 ${n}`,
      whyNot: "未采用的原因",
      trials: (passed, total, before) =>
        `${total} 道测试通过 ${passed} 道${before === undefined ? "" : `，原来 ${before} 道`}`,
      trialsPassed: "通过的测试",
      measured: (rounds, trials) =>
        trials === undefined
          ? "实测"
          : `实测：每${rounds ? "一轮" : "个版本"}都跑同样的 ${trials} 道测试`,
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
      blind: "评委打分时不知道哪一份是改进后的。",
      causes: "丢分原因",
      lesson: "学到的经验",
      unverified: "未核实",
      untested: (count) => `上次升级后，智能体有 ${count} 个文件改动过但没有经过测试`,
    },
  },
};
