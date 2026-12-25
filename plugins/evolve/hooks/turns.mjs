// What the main Agent is asked to do when something is due. It speaks to the user and starts the
// subagents itself; what it says and starts is here, as finished facts. It is called only when
// there is something to tell: the start, the first result, a new score, the report.
import path from "node:path";
import { allHome, hire, leaveOff, lostWork, triesWait, wordsIn } from "./crew.mjs";
import { visiblePath } from "./files.mjs";
import {
  answerText,
  evolutionBlock,
  evolutionProps,
  newsOf,
  reportText,
  standardText,
  stoppedByUser,
  stoppedText,
} from "./report.mjs";
import { workOf } from "./mend.mjs";
import { MOMENT_PARTS, MOMENT_TITLES } from "./moment-report.mjs";
import { figures } from "./score.mjs";
import { doneJob, frozenDir } from "./steps.mjs";

/** What the user sees a subagent is there for: a few words, true as well while it still waits. */
const TITLES = {
  en: {
    base: () => "Do the task",
    more: () => "Do the task once more, on its own",
    trials: () => "Write tests for the result",
    solve: () => "Work the tests out again",
    dispute: () => "Settle disputed tests",
    key: () => "Work out what a right answer says",
    agree: () => "Settle what a right answer says",
    case: () => "Write another task of this kind",
    review: () => "Score the first answer",
    settle: () => "Score the first answer",
    round: (n) => `Round ${n}: improve the answer`,
    score: (n) => `Round ${n}: score the answer`,
    confirm: () => "Confirm the gain",
    look: () => "Check a disputed statement",
    mend: () => "Correct a wrong statement",
    recheck: () => "Check the correction",
    lesson: () => "Write down what worked",
    pick: () => "Compare the first versions",
    inputs: () => "Write inputs to compare the versions on",
    decide: () => "Work out which output is right",
    rule: () => "Settle disputed tests",
    without: () => "Try a task the usual way",
    with: () => "Try a task the new way",
    read: () => "Check that the new way can be followed",
    recount: () => "Check the tests of the other task",
    rework: () => "Check the tests of the other task",
    try: () => "Check whether the new way helps",
    ...MOMENT_TITLES.en,
  },
  zh: {
    base: () => "完成任务",
    more: () => "独立再完成一遍任务",
    trials: () => "为结果编写测试",
    solve: () => "重新核算测试答案",
    dispute: () => "裁定有分歧的测试",
    key: () => "独立算出正确结论",
    agree: () => "裁定正确结论",
    case: () => "另出一道同类题",
    review: () => "给初版打分",
    settle: () => "给初版打分",
    round: (n) => `第 ${n} 轮：改进结果`,
    score: (n) => `第 ${n} 轮：给结果打分`,
    confirm: () => "确认是否真的提高",
    look: () => "核查有争议的说法",
    mend: () => "改正不对的说法",
    recheck: () => "核查改正的地方",
    lesson: () => "写下有效的做法",
    pick: () => "比较几份初稿",
    inputs: () => "编写输入来比较几份初稿",
    decide: () => "算出哪种输出是对的",
    rule: () => "裁定有分歧的测试",
    without: () => "用原来的做法试做一道题",
    with: () => "用新做法试做一道题",
    read: () => "检查新做法能不能照着做",
    recount: () => "核对另一道题的测试",
    rework: () => "核对另一道题的测试",
    try: () => "检验新做法是否有帮助",
    ...MOMENT_TITLES.zh,
  },
};
/**
 * How the subagent's own instructions begin. A judge must not learn that a result is the improved
 * one, nor a worker that he is given a lesson, so this says less than the title.
 */
const PARTS = {
  en: {
    trials: "Write tests for the result",
    solve: "Work the tests out again",
    key: "Work out what the answer has to conclude",
    agree: "Settle the key conclusion",
    case: "Write another task of this kind",
    review: "Check the first result",
    optimize: "Make the result better",
    judge: "Score the results blind",
    count: "Run the tests",
    read: "Find out whether a text can be followed",
    inputs: "Write inputs for a program",
    decide: "Work out which output is right",
    lesson: "Write down what worked",
    look: "Check statements in an answer",
    mend: "Correct statements in an answer",
    ...MOMENT_PARTS.en,
  },
  zh: {
    trials: "为结果编写测试",
    solve: "重新核算测试答案",
    key: "独立算出关键结论",
    agree: "裁定关键结论",
    case: "另出一道同类题",
    review: "检查初版结果",
    optimize: "改进目前最好的结果",
    judge: "匿名给各版结果打分",
    count: "运行测试",
    read: "看看一段说明能不能照着做",
    inputs: "为程序编写输入",
    decide: "算出哪种输出是对的",
    lesson: "把有效的做法写成经验",
    look: "核查答案里的说法",
    mend: "改正答案里的说法",
    ...MOMENT_PARTS.zh,
  },
};
const SEE = {
  en: (file) => `What to do is written here: ${file}`,
  zh: (file) => `具体要求见：${file}`,
};

const ASKED = {
  en: (file) => `The user's message is in ${file}. Read it and do what he asks, as you always do.`,
  zh: (file) => `用户的消息在 ${file} 里。读完后像平时一样完成他要的事。`,
};

/** What somebody is there for: the job he has, or the first one he waits for. */
const KINDS = {
  base: "work",
  more: "work",
  dispute: "solve",
  without: "work",
  with: "work",
  settle: "review",
  round: "optimize",
  score: "judge",
  confirm: "judge",
  recheck: "look",
  try: "judge",
  pick: "count",
  recount: "count",
  rework: "solve",
  rule: "solve",
  openread: "use",
  openmark: "mark",
  opensecond: "second",
  sealedread: "use",
  sealedmark: "mark",
  sealedsecond: "second",
};
/** `case-1-round-2` is the second `round`, whichever task it belongs to. */
const partOf = (step) => step.replace(/^case-\d+-(?=.)|^kept-|again-|guard-/g, "").split("-");

/**
 * What somebody is there for; whoever has several parts is named after the first two kinds. Working
 * out the conclusion is only how a review begins.
 */
function titleOf(run, w) {
  const of = (step) => {
    const [name, n] = partOf(step.replace("*", ""));
    return TITLES[run.language][name](n);
  };
  const first = of(w.for);
  const later = w.turns.filter((turn) => !turn.some((step) => step.replace("*", "") === w.for));
  const kinds = later.map(([step]) => partOf(step.replace("*", ""))[0]);
  if (partOf(w.for)[0] === "key" && kinds.includes("review")) return TITLES[run.language].review();
  // Counting is how a round on a program begins.
  const round = partOf(w.for)[0] === "pick" && later.find((_, i) => kinds[i] === "round");
  if (round) return of(round[0]);
  const second = later.map(([step]) => of(step)).find((title) => title !== first);
  if (!second) return first;
  return run.language === "zh"
    ? `${first}，再${second}`
    : `${first}, then ${second[0].toLowerCase()}${second.slice(1)}`;
}

/**
 * What the subagent of a step is told. One that does the task gets the user's words as its message,
 * as the Agent does with the mode off: a model that reads them in a file thinks about them less.
 */
export function promptOf(language, step, brief, byFile = false) {
  const [name] = partOf(step);
  const kind = KINDS[name] ?? name;
  if (kind === "work") return (!byFile && wordsIn(brief)) || ASKED[language](brief);
  return `${PARTS[language][kind]}${language === "zh" ? "。" : ". "}${SEE[language](brief)}`;
}

/** The arguments that start one subagent. */
const startOf = (run, w) => ({
  description: titleOf(run, w),
  prompt: w.job ? promptOf(run.language, w.for, w.brief, run.by_file) : SEE[run.language](w.brief),
  run_in_background: true,
});

/** How often a subagent is asked for before the run gives up on it. */
const MOST_ASKED = 3;

/**
 * The next thing for the main Agent to do, or null when nothing is due; `{ gaveUp }` when it was
 * asked several times and a subagent never started. What is asked for counts as asked. `also` is
 * something more to tell.
 *
 * A model says something after every tool result, however it is told not to. So the calls stand
 * before the news, which makes that the one message of the turn; and a turn that has none is
 * `silent`: it ends with its calls.
 */
export function turnOf(run, also = "") {
  run.told ??= [];
  const untold = newsOf(run).filter(
    (n) => !run.told.includes(n.id) && (!n.handover || run.handover),
  );
  const opening = run.told.length === 0;
  const now = untold.some((n) => n.result || n.handover);
  const open = opening || allHome(run) || now || lostWork(run);
  if (open || triesWait(run)) hire(run);
  if (open) delete run.due;
  const called = (run.crew ?? []).filter((w) => w.state === "called");
  // One call after the other is slow, but no refusal.
  const begun = run.crew?.filter((w) => w.subagent).length ?? 0;
  if (begun > (run.begun ?? 0)) for (const w of called) w.asked = 0;
  run.begun = begun;
  if (called.some((w) => w.asked >= MOST_ASKED)) return { gaveUp: true };
  for (const w of called) w.asked += 1;
  const news = open ? untold : [];
  run.told.push(...news.map((n) => n.id));
  const calls = called.map((w) => startOf(run, w));
  if (calls.length === 0 && news.length === 0 && !also) return null;
  const start = [
    "call run_subagent once with each of these arguments, exactly as they stand, all in one go:",
    ...calls.map((c) => JSON.stringify(c)),
    "",
  ];
  if (news.some((n) => n.handover))
    return {
      text: [
        "RSI Loop: the next step.",
        ...(calls.length > 0
          ? [`First, before you write anything, ${start[0]}`, ...start.slice(1)]
          : []),
        ...(calls.length > 0 ? ["When all of them have started, write one message."] : []),
        handoverText(run),
      ].join("\n"),
    };
  const result = news.find((n) => n.result);
  const said = [also, ...news.filter((n) => n !== result).map((n) => n.text)]
    .filter(Boolean)
    .join(" ");
  const tell = opening || result || said;
  return {
    silent: !tell,
    text: [
      "RSI Loop: the next step.",
      ...(calls.length > 0
        ? [
            tell ? `First, before you write anything, ${start[0]}` : `Now ${start[0]}`,
            ...start.slice(1),
          ]
        : []),
      ...(calls.length > 0 && tell ? ["When all of them have started, write one message:"] : []),
      ...(opening
        ? [
            "Show the user this table as it stands:",
            "",
            standardText(run),
            "",
            "and below it tell him this, in his language and without leaving a part of it out:",
            news[0].text,
          ]
        : []),
      ...(result
        ? [
            "Show the user his first result now. Write what stands between the two rows of dashes, exactly as it is and without the dashes, then what stands below them in one or two sentences of your own:",
            "----------",
            result.result,
            "----------",
            result.text,
          ]
        : []),
      ...(!opening && said
        ? [
            "Tell the user this in one or two sentences of your own, without changing a figure:",
            said,
          ]
        : []),
      tell
        ? "That is your only message: nothing before the calls, nothing about them, nothing after it. End your turn with it. You are called when there is something new."
        : "Write nothing to the user, before the calls or after them: your turn ends with them, and you are called when there is something new.",
    ].join("\n"),
  };
}

const exactly = (...parts) =>
  [
    "Write what stands between the two rows of dashes, exactly as it is and without the dashes, with nothing before or after it.",
    "----------",
    parts.join("\n\n"),
    "----------",
  ].join("\n");

/** Has the better result shown, with its card. That it was shown is seen by `handoverFault`. */
function handoverText(run, said = "") {
  const [head, card] = reportText(run, "handover").split(/\n\n(?=<Evolution)/);
  const whole = [answerText(run), head, card];
  const there = whole.findIndex((part) => !flat(said).includes(flat(part)));
  const left = whole.slice(Math.max(there, 0));
  Object.assign(run.handover, {
    asked: run.handover.asked + 1,
    at: run.handover.at ?? new Date().toISOString(),
  });
  return [
    left.length < whole.length
      ? `Your last message broke off before its end. The user has what stood in it, so do not write that again. Write only the rest now. ${exactly(...left)}`
      : `Your message to the user now is the better result for his task, followed by its card. ${exactly(...whole)}`,
    "That is your only message. End your turn with it; you are called when it is known whether the Agent goes up a version.",
  ].join("\n");
}

/** Where the best confirmed result can be read, or null; it needs nothing but the frozen files. */
function resultFile(run) {
  const { gain } = run.cases?.[0] ?? {};
  const step = gain ? workOf(gain) : "base";
  return run.jobs && doneJob(run, step)
    ? visiblePath(path.join(frozenDir(run, step), "answer.md"))
    : null;
}

/** What the main Agent is asked to do for the user when a run ends without a report. */
function endText(run) {
  const over = `The Agent was not changed. ${leaveOff(run)}`.trim();
  if (run.status === "stopped") {
    return `RSI Loop: it was stopped (${run.reason}). ${over} Tell the user in one sentence.`;
  }
  if (run.status !== "failed") {
    return run.reason ? `There is no run: ${run.reason}.` : "There is no run.";
  }
  const best = resultFile(run) ?? "do the task yourself";
  return `RSI Loop: it ended early, without a report: ${run.reason}. ${over} Tell the user this in one or two plain sentences, and give them the best answer there is: ${best}.`;
}

/**
 * The last turn of a run whose report cannot be written: the words above need parts of the state
 * that may be the ones at fault, these only the result itself.
 */
export function plainText(run) {
  const { from, to } = run.agent ?? {};
  const over =
    from === to
      ? "the run ended early through a fault of its own, and the Agent was not changed"
      : `the run is over and the Agent is at version ${to} now, but its report could not be written, through a fault of its own`;
  const file = resultFile(run);
  const result = run.handover?.shown
    ? "He has the better result already, and it stays his."
    : file
      ? `Then give him the result for his task, word for word as it stands here: ${file}`
      : "Then do his task yourself.";
  return `RSI Loop: ${over}. Write one message to the user. Say that in one plain sentence. ${result}`;
}

/** What the main Agent has to do when a run ended without a report. */
export function overText(run) {
  if (run.status !== "stopped" || !stoppedByUser(run)) return endText(run);
  // The first result may be in the chat already.
  const shown = !run.delivered || (run.best === "base" && run.told?.includes("result"));
  return `RSI Loop: it was stopped (${run.reason}), and the Agent was not changed. ${leaveOff(run)}Write one message to the user. ${exactly(...(shown ? [] : [answerText(run)]), stoppedText(run))}`;
}

/** The last turn of a run: the report, behind the result where the user has not got it before. */
export const lastTurn = (run) =>
  `RSI Loop: the run is over. ${leaveOff(run)}${
    run.handover?.shown
      ? `Your message to the user now says what became of it. ${exactly(reportText(run))}`
      : `Your message to the user now is the result of his task, followed by the report. ${exactly(answerText(run), reportText(run))}`
  }`;

const flat = (text) => text.replace(/\s+/g, "");
/** What of the block is sentences. A word that came out differently is no reason for a second card. */
const PROSE = ["better", "causes", "rejected"];
/** Whether a message has the block: every state, name and score as it is, of the sentences the figures. */
function saysBlock(run, said, part) {
  const text = flat(said);
  const told = figures(said);
  return (
    text.includes("<Evolution") &&
    text.includes("/>") &&
    evolutionProps(run, part).every(({ name, prop }) =>
      PROSE.includes(name)
        ? text.includes(`${name}={`) && [...figures(prop)].every((f) => told.has(f))
        : text.includes(flat(prop)),
    )
  );
}

/**
 * What is wrong with the figures the user was given, or null: the score block (scores, version
 * and which result was handed over) has to be the script's own, and the result's figures its own.
 */
export function faultIn(run, said, part) {
  const block = evolutionBlock(run, part);
  if (!saysBlock(run, said, part))
    return `the block <Evolution … /> was changed or left out. Send it once more, exactly like this, with one sentence that says it replaces the one above:\n\n${block}`;
  if (!part && run.handover?.shown) return null;
  const told = figures(said);
  const lost = [...figures(answerText(run))].filter((f) => !told.has(f));
  if (lost.length > 0)
    return `the result you passed on lacks or changes these figures of the original: ${lost.slice(0, 12).join(", ")}. Correct them in one or two sentences.`;
  return null;
}

/**
 * What the main Agent has to do so that the user really has the better result, or null: a turn can
 * be cut short or the model be out of reach. What it left out altogether is asked for again, what
 * it changed is corrected once. A result that never got through stands in the last message.
 */
export function handoverFault(run, saidSince) {
  const { handover } = run;
  if (!handover?.at || handover.shown || handover.lost) return null;
  const said = saidSince(handover.at);
  const fault = faultIn(run, said, "handover");
  if (!fault || handover.corrected) {
    handover.shown = true;
    handover.check = fault ? "wrong" : handover.corrected ? "corrected" : "right";
    return null;
  }
  if (said.includes("<Evolution")) {
    handover.corrected = true;
    return `RSI Loop: in your last message ${fault}`;
  }
  if (handover.asked < MOST_ASKED) return `RSI Loop: ${handoverText(run, said)}`;
  handover.lost = true;
  return null;
}
