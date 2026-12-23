// What the main Agent is asked to do when something is due. It speaks to the user and starts the
// subagents itself; what it says and starts is here, as finished facts. Three moments have words
// for the user: the start, a new score, the report. Everything else is done without any.
import path from "node:path";
import { visiblePath } from "./files.mjs";
import { answerText, evolutionBlock, newsOf, reportText, standardText } from "./report.mjs";
import { figures } from "./score.mjs";

/** What each kind of subagent is there for, as the user reads it in the list of subagents. */
const TITLES = {
  en: {
    work: "Do the task",
    trials: "Write tests for the result",
    solve: "Work the tests out again",
    key: "Work out what the answer has to conclude",
    agree: "Settle the key conclusion",
    case: "Write another task of this kind",
    review: "Check the first result",
    optimize: "Make the result better",
    judge: "Score the results blind",
    lesson: "Write down what worked",
  },
  zh: {
    work: "完成任务",
    trials: "为结果编写测试",
    solve: "重新核算测试答案",
    key: "独立算出关键结论",
    agree: "裁定关键结论",
    case: "另出一道同类题",
    review: "检查第一版结果",
    optimize: "改进目前最好的结果",
    judge: "匿名给各版结果打分",
    lesson: "把有效的做法写成经验",
  },
};
const SEE = {
  en: (file) => `What to do is written here: ${file}`,
  zh: (file) => `具体要求见：${file}`,
};

/** The arguments that start one job: a sentence the user can read first, the path after it. */
export function startOf(run, job) {
  const title = TITLES[run.language][job.kind];
  const file = visiblePath(path.join(job.dir, "BRIEF.md"));
  const stop = run.language === "zh" ? "。" : ". ";
  return {
    description: title,
    prompt: `${title}${stop}${SEE[run.language](file)}`,
    run_in_background: true,
  };
}

/** The calls that start the jobs nobody has started yet. */
const starts = (run) => run.jobs.filter((j) => j.state === "issued").map((j) => startOf(run, j));

/** How often a subagent is asked for before the run gives up on it. */
const MOST_ASKED = 3;

/**
 * The next thing for the main Agent to do, or null when nothing is due; `{ gaveUp }` when it was
 * asked several times and a subagent never started. What is asked for counts as asked.
 */
export function turnOf(run) {
  const waiting = run.jobs.filter((j) => j.state === "issued");
  if (waiting.some((j) => (j.asked ?? 0) >= MOST_ASKED)) return { gaveUp: true };
  for (const j of waiting) j.asked = (j.asked ?? 0) + 1;
  run.told ??= [];
  const news = newsOf(run).filter((n) => !run.told.includes(n.id));
  const opening = run.told.length === 0;
  run.told.push(...news.map((n) => n.id));
  const calls = starts(run);
  if (calls.length === 0 && news.length === 0) return null;
  const result = news.find((n) => n.result);
  const said = news
    .filter((n) => n !== result)
    .map((n) => n.text)
    .join(" ");
  return {
    text: [
      "Self-Evolution Mode: the next step.",
      ...(opening
        ? [
            "Show the user this table as it stands, and say in one sentence that the work has begun and that he can keep talking to you:",
            "",
            standardText(run),
            "",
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
      ...(calls.length > 0
        ? [
            `${said || result ? "Then call" : "Call"} run_subagent once with each of these arguments, exactly as they stand:`,
            ...calls.map((c) => JSON.stringify(c)),
          ]
        : []),
      said || result
        ? "Then end your turn without another word to the user. You are called when there is something new."
        : "Then end your turn and write nothing to the user, not even that something runs in the background: he knows, and you are called when there is something new.",
    ].join("\n"),
  };
}

/** The last turn of a run: the result, then the report. */
export const lastTurn = (run) =>
  [
    "Self-Evolution Mode: the run is over. Your message to the user now is the result of his task, followed by the report. Write what stands between the two rows of dashes, exactly as it is and without the dashes, with nothing before or after it.",
    "----------",
    answerText(run),
    "",
    reportText(run),
    "----------",
  ].join("\n");

const flat = (text) => text.replace(/\s+/g, "");

/**
 * What is wrong with the figures the user was given, or null: the score block (scores, version
 * and which result was handed over) has to be the script's own, and the result's figures its own.
 */
export function faultIn(run, said) {
  if (!flat(said).includes(flat(evolutionBlock(run))))
    return `the block <Evolution … /> was changed or left out. Send it once more, exactly like this, with one sentence that says it replaces the one above:\n\n${evolutionBlock(run)}`;
  const told = figures(said);
  const lost = [...figures(answerText(run))].filter((f) => !told.has(f));
  if (lost.length > 0)
    return `the result you passed on lacks or changes these figures of the original: ${lost.slice(0, 12).join(", ")}. Correct them in one or two sentences.`;
  return null;
}
