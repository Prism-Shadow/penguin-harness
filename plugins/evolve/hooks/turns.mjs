// What the main Agent is asked to do when something is due. It speaks to the user and starts the
// subagents itself; what it says and starts is here, as finished facts. A turn does one of the two:
// one that starts somebody ends with its calls and shows the user nothing, and one that has
// something to tell calls nothing and gives the text to copy (`copy.mjs`).
import path from "node:path";
import { strayLines, toCopy } from "./copy.mjs";
import { hire, leaveOff, wordsIn } from "./crew.mjs";
import { readText, visiblePath } from "./files.mjs";
import {
  againText,
  answerText,
  endedText,
  evolutionBlock,
  evolutionProps,
  goesOnText,
  ignoreText,
  insteadText,
  newsOf,
  noReportText,
  replacesText,
  reportParts,
  reportText,
  standardText,
  stoppedByUser,
} from "./report.mjs";
import { workOf } from "./mend.mjs";
import { partsOfStep } from "./order.mjs";
import { figures } from "./score.mjs";
import { doneJob, frozenDir } from "./steps.mjs";

/** What the user sees a subagent is there for, in a few words. */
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

/** The kind of job a step is, where it has another name. */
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
};
/**
 * What the subagent of a step is told. One that does the task gets the user's words as its message,
 * as the Agent does with the mode off: a model that reads them in a file thinks about them less.
 */
export function promptOf(language, step, brief, byFile = false) {
  const { name } = partsOfStep(step);
  const kind = KINDS[name] ?? name;
  if (kind === "work") return (!byFile && wordsIn(brief)) || ASKED[language](brief);
  return `${PARTS[language][kind]}${language === "zh" ? "。" : ". "}${SEE[language](brief)}`;
}

/** The arguments that start one subagent. */
function startOf(run, w) {
  const { name, n } = partsOfStep(w.for);
  return {
    description: TITLES[run.language][name](n),
    prompt: promptOf(run.language, w.for, w.brief, run.by_file),
    run_in_background: true,
  };
}

/** The turn that starts whoever can begin, or null when nobody can. */
export function startTurn(run) {
  const hired = hire(run);
  if (hired.length === 0) return null;
  return [
    "RSI Loop: the next step.",
    "Now call run_subagent once with each of these arguments, exactly as they stand, all in one go:",
    ...hired.map((w) => JSON.stringify(startOf(run, w))),
    "",
    "Write nothing to the user, before the calls or after them: your turn ends with them, and you are called when there is something new.",
  ].join("\n");
}

/**
 * The turn that tells the user what is new, `{ text, news }` with the ids of what it tells, or null
 * when that can wait for the next message. `goesOn` when a run is taken up again.
 */
export function messageTurn(run, goesOn = false) {
  run.told ??= [];
  const news = newsOf(run).filter((n) => !run.told.includes(n.id) && (!n.handover || run.handover));
  const opening = run.told.length === 0;
  if (!opening && !goesOn && !news.some((n) => n.wakes)) return null;
  const ids = news.map((n) => n.id);
  run.told.push(...ids);
  if (news.some((n) => n.handover))
    // Whether it got through is seen by `handoverFault`, which also asks for it again.
    return {
      text: `RSI Loop: the next step.\n${handoverText(run)}`,
      news: news.filter((n) => !n.handover).map((n) => n.id),
      handover: true,
    };
  const result = news.find((n) => n.result);
  const said = [goesOn && goesOnText(run), ...news.filter((n) => n !== result).map((n) => n.text)];
  return {
    news: ids,
    text: toCopy("RSI Loop: the next step.\nYou are called when there is something new. ", [
      opening && standardText(run),
      result?.result,
      result?.text,
      said.filter(Boolean).join(" "),
    ]),
  };
}

/** How often the better result is asked for before the run goes on without it. */
const MOST_ASKED = 3;

/** Has the better result shown, with its card. That it was shown is seen by `handoverFault`. */
function handoverText(run, said = "") {
  const whole = handoverParts(run);
  const left = whole.slice(gotThrough(whole, said));
  Object.assign(run.handover, {
    asked: run.handover.asked + 1,
    at: run.handover.at ?? new Date().toISOString(),
  });
  delete run.handover.cut;
  return toCopy(
    `${
      left.length < whole.length
        ? "Your last message broke off before its end. The user has what stood in it, so do not write that again: write only the rest of it now. "
        : "Now the user gets the better result for his task, followed by its card. "
    }You are called when it is known whether the Agent goes up a version. `,
    left,
  );
}
const handoverParts = (run) => [answerText(run), ...reportParts(run, "handover")];
/** How many parts of a message stand in what was said, from its beginning on. */
function gotThrough(whole, said) {
  const text = flat(said);
  const missing = whole.findIndex((part) => !text.includes(flat(part)));
  return missing < 0 ? whole.length : missing;
}

/** Where the best confirmed result can be read, or null; it needs nothing but the frozen files. */
function resultFile(run) {
  const { gain } = run.cases?.[0] ?? {};
  const step = gain ? workOf(gain) : "base";
  return run.jobs && doneJob(run, step)
    ? visiblePath(path.join(frozenDir(run, step), "answer.md"))
    : null;
}

/**
 * The last turn of a run whose report cannot be written: the words above need parts of the state
 * that may be the ones at fault, these only the result itself.
 */
export function plainText(run) {
  const over = "RSI Loop: the run is over, through a fault of its own. ";
  const file = run.handover?.shown ? null : resultFile(run);
  if (file || run.handover?.shown)
    return toCopy(over, [noReportText(run), file && readText(file).trim()]);
  return toCopy(`${over}You do his task yourself now, the normal way. `, [noReportText(run)], {
    open: true,
  });
}

/**
 * What the main Agent has to do when a run ended without a report: the user reads what he has from
 * it, whether anything better was confirmed and how to go on, and that no report follows.
 */
export function overText(run) {
  const ended = run.status === "stopped" || run.status === "failed";
  if (!ended || !run.cases)
    return run.reason ? `There is no run: ${run.reason}.` : "There is no run.";
  const over = `RSI Loop: it ended early (${run.reason}), and the Agent was not changed. ${leaveOff(run)}`;
  if (!run.delivered && !run.told?.includes("result") && !stoppedByUser(run))
    return toCopy(
      `${over}There is no result yet, so you do his task yourself now, the normal way. `,
      [endedText(run)],
      { open: true },
    );
  // The first result may be in the chat already.
  const shown = !run.delivered || (run.best === "base" && run.told?.includes("result"));
  return toCopy(over, [!shown && answerText(run), endedText(run)]);
}

/** The last turn of a run: the report, behind the result where the user has not got it before. */
export const lastTurn = (run) =>
  toCopy(
    `RSI Loop: the run is over${run.handover?.shown ? ", and it is known what became of the version" : ""}. ${leaveOff(run)}`,
    [!run.handover?.shown && answerText(run), reportText(run)],
  );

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
 * What is wrong with the figures the user was given, as the turn that puts it right, or null: the
 * score block (scores, version and which result was handed over) has to be the script's own, and
 * the result's figures its own.
 */
export function faultIn(run, said, part) {
  if (!saysBlock(run, said, part))
    return toCopy(
      "RSI Loop: in your last message the block <Evolution … /> was changed or left out. ",
      [replacesText(run), evolutionBlock(run, part)],
    );
  if (!part && run.handover?.shown) return null;
  const told = figures(said);
  const lost = [...figures(answerText(run))].filter((f) => !told.has(f));
  if (lost.length > 0)
    return `RSI Loop: correct these figures of the result in one or two sentences to the user. Your last message lacks or changes them: ${lost.slice(0, 12).join(", ")}.`;
  return null;
}

/**
 * Whether the handover broke off: the server went down in it, or what was said behind the card is
 * no more than the beginning of what belongs there. Other words there are no reason to ask again.
 */
function brokeOff(run, said) {
  const { handover } = run;
  const whole = handoverParts(run);
  if (gotThrough(whole, said) === whole.length) return false;
  if (handover.cut) return true;
  const card = whole.findIndex((part) => part.startsWith("<Evolution"));
  const behind = flat(whole.slice(card + 1).join(""));
  const text = flat(said);
  const end = text.lastIndexOf("/>");
  const there = text.slice(end + 2);
  return end >= 0 && there.length < behind.length && behind.startsWith(there);
}

/**
 * What the main Agent has to do so that the user really has the better result, or null: a turn can
 * be cut short or the model be out of reach. What is missing is asked for again, what was changed
 * is corrected once. A result that never got through stands in the last message.
 */
export function handoverFault(run, saidSince) {
  const { handover } = run;
  if (!handover?.at || handover.shown || handover.lost) return null;
  const said = saidSince(handover.at);
  const more = handover.asked < MOST_ASKED;
  if (more && !handover.corrected && said && brokeOff(run, said))
    return `RSI Loop: ${handoverText(run, said)}`;
  const fault = faultIn(run, said, "handover");
  if (fault && handover.corrected && handover.cut && more) {
    delete handover.cut;
    handover.asked += 1;
    return fault;
  }
  if (!fault || handover.corrected) {
    handover.shown = true;
    handover.check = fault ? "wrong" : handover.corrected ? "corrected" : "right";
    return null;
  }
  if (said.includes("<Evolution")) {
    handover.corrected = true;
    return fault;
  }
  if (more) return `RSI Loop: ${handoverText(run, said)}`;
  handover.lost = true;
  return null;
}

/** The most messages of a run whose lines are put right; what comes along after that is noted only. */
const MOST_STRAYS = 3;
/** A line of the card, which `faultIn` looks after. */
const ofCard = (text) => /^(<Evolution|\w+=[{"]|\/>)/.test(text);
/**
 * Notes what a message had beside its text, and answers with the turn that puts it right, or null
 * where it does no harm. `printed` when the text came from the run's command, in a turn of the user's.
 */
export function strayTurn(run, turn, said, printed = false) {
  const found = strayLines(turn, said).filter(
    ({ kind, text }) => (kind === "ours" || !printed) && !(kind === "changed" && ofCard(text)),
  );
  if (found.length === 0) return null;
  const at = new Date().toISOString();
  const cut = (line) => line.slice(0, LONGEST_STRAY);
  run.strays = [
    ...(run.strays ?? []),
    ...found.map(({ kind, line }) => ({ at, kind, line: cut(line) })),
  ];
  const linesOf = (...kinds) => found.filter(({ kind }) => kinds.includes(kind));
  const put = (list, words, of = ({ line }) => cut(line)) =>
    list.length > 0 && words(run, list.map(of));
  const parts = [
    put(linesOf("ours", "added"), ignoreText),
    put(linesOf("again"), againText),
    put(linesOf("changed"), insteadText, ({ text }) => text),
  ].filter(Boolean);
  if (parts.length === 0 || (run.strays_told ?? 0) >= MOST_STRAYS) return null;
  run.strays_told = (run.strays_told ?? 0) + 1;
  return toCopy("RSI Loop: your last message had more in it than its text. ", parts);
}
/** So much of a line is quoted, enough to find it by. */
const LONGEST_STRAY = 200;
