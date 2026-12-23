// What a run says to the user, word for word: the standard, one line per phase, and the finished
// report with its `<Evolution>` block. The stop hook writes them into the conversation, so the
// figures a user sees are the ones the script worked out. Chinese for a Chinese request, English otherwise.
import path from "node:path";
import { readText, visiblePath } from "./files.mjs";
import { FULL, trialsPassed } from "./score.mjs";

const TEXT = {
  en: {
    standard: "How it will be scored",
    criterion: "Criterion",
    points: "Points",
    // A plan: whether the tests hold up is known only once they are written.
    basis: "Planned basis",
    run: "tests",
    judgement: "judges",
    must: "must hold",
    phase: {
      baseline:
        "The first result is on its way, in the background. You can keep talking to me meanwhile.",
      trials:
        "The trials it will be measured by are written. Two other subagents are working each one out again.",
      dispute: "They got different values for some of the trials. A third one is deciding those.",
      review: "The first result is in. Two other subagents are checking it.",
      settle: "The two reviewers disagree. A third one is deciding what they disagree on.",
      optimize: "The review is done. The causes of the lost points are becoming a lesson.",
      again: "The first lesson did not help enough. A second one is being written.",
      verify:
        "The lesson is ready. New subagents are doing the task again with it, from the start.",
      check: "Both versions are also doing another task of the same kind, as a check.",
      judge: "Two judges are scoring the results without knowing which version wrote them.",
      verify2: "The second lesson is ready. The task is being done once more with it.",
      judge2: "Two judges are scoring the second attempt in the same way.",
    },
    redo: "One subagent came back without a usable result. A new one is doing that part again.",
    title: "Total",
    improved: (r) =>
      `**The Agent went from version ${r.agent.from} to version ${r.agent.to}: done again with a new lesson, this task was scored higher.**`,
    kept: (r) =>
      `**${r.settled ? "The two reviewers disagreed about the first result and a third one took no points off" : "Neither reviewer took points off the first result"}, so no lesson was written and the Agent stays at version ${r.agent.from}.**`,
    rolled_back: (r) =>
      r.conflict
        ? `**The new version scored higher but was not saved, because its files were changed during the run; nothing was overwritten, and the Agent stays at version ${r.agent.from}.**`
        : `**No reliable improvement was found, so the Agent stays at version ${r.agent.from}.**`,
    // Why one attempt was not adopted, for its line in the card: no full stop, no version name.
    why: {
      not_higher: ({ to, from }) =>
        to <= from
          ? `Scored ${to}, against ${from} without the lesson`
          : "Did not score higher in both of its tries when it was judged",
      judges_disagree: () => "The two judges did not agree that it is better",
      // The card shows the attempt's weaker try, which may not be the one that lost them.
      mandatory_lost: ({ lost }) =>
        `At least one of its tries lost points on “${lost[0]}”, which must hold`,
      worse_on_check: ({ check }) =>
        !check
          ? "Did worse on the other task"
          : check.to < check.from
            ? `Fell from ${check.from} to ${check.to} on the other task`
            : "One of the two judges found it worse on the other task",
      conflict: () => "Could not be saved, because its files were changed meanwhile",
    },
    // Where the user's result came from, when that is not the version the Agent is on.
    source: ({ from, result: r }) =>
      `The result above comes from attempt ${r.attempt}, because it passed the most trials (${r.passed} of ${r.total}); the Agent itself stays at version ${from}, because that attempt was not reliably better${r.other < r.passed ? `: its other try passed only ${r.other}` : ""}.`,
    // After an upgrade: from the attempt that was turned down, or from the version before.
    sourceRejected: ({ to, adopted, result: r }) =>
      `The result above comes from attempt ${r.attempt}, which was turned down, because it passed the most trials (${r.passed} of ${r.total}). The Agent is now at version ${to}, which has the lesson of attempt ${adopted} and not the one behind this result.`,
    sourceOld: ({ from, result: r }) =>
      `The result above comes from version ${from}, because no try of the new version passed more trials (${r.passed} of ${r.total}).`,
    // How far the points can be trusted. It never vouches for a point nobody ran.
    opinion: (r) =>
      `No test could be run for this task${r.run_on ? ", because too few trials were agreed on" : ""}: the points are the ${r.outcome === "kept" ? "reviewers'" : "judges'"} opinion, so check the key conclusion yourself before you rely on it.`,
    partly: (r) =>
      `${r.ran.length} of the ${r.ran.length + r.judged.length} criteria ${r.ran.length === 1 ? "was" : "were"} measured by running the result. The rest is the ${r.outcome === "kept" ? "reviewers'" : "judges'"} opinion, so check it yourself before you rely on it: ${r.judged.join(", ")}.`,
    lessonSkill: (l) => `The lesson is saved as the Skill \`${l.name}\`.`,
    lessonAgents: () => "The lesson is saved in AGENTS.md.",
    effect: (r) =>
      `New conversations use version ${r.agent.to} from now on; this one does after its context is next compacted.`,
    left: (files) => `Not overwritten, because you changed them meanwhile: ${files.join(", ")}.`,
    missedLabel: "Add to the standard",
    missed: "The standard missed: ",
    undo: "Undo this upgrade",
    which: (r) => ` (v${r.agent.from} → v${r.agent.to}, ${r.run})`,
  },
  zh: {
    standard: "评分标准",
    criterion: "标准",
    points: "分值",
    basis: "计划依据",
    run: "测试",
    judgement: "评委",
    must: "必须满足",
    phase: {
      baseline: "第一版正在后台进行，你可以继续和我聊别的。",
      trials: "用来衡量的测试已写好，另外两个子智能体正在逐道重算。",
      dispute: "有些测试他们算出的结果不同，第三个子智能体正在裁定。",
      review: "第一版已完成，另外两个子智能体正在复核。",
      settle: "两位复核者意见不一，第三位正在裁定有分歧的地方。",
      optimize: "复核完成，正在把失分原因归纳成一条经验。",
      again: "第一条经验的效果不够，正在写第二条。",
      verify: "经验已写好，新的子智能体正带着它从头重做。",
      check: "两个版本还在各做一道同类任务，作为检查。",
      judge: "两名评委正在打分，他们不知道哪份出自哪个版本。",
      verify2: "第二条经验已写好，正带着它再做一遍。",
      judge2: "两名评委正在用同样的方式给第二次尝试打分。",
    },
    redo: "有一个子智能体没有交出可用的结果，新的正在重做这一部分。",
    title: "总分",
    improved: (r) =>
      `**智能体从版本 ${r.agent.from} 升级到版本 ${r.agent.to}：带着新经验重做，这项任务得分更高。**`,
    kept: (r) =>
      `**${r.settled ? "两位复核者对第一版意见不一，第三位没有扣分" : "两位复核者都没有给第一版扣分"}，因此没有写新经验，智能体保持版本 ${r.agent.from}。**`,
    rolled_back: (r) =>
      r.conflict
        ? `**新版得分更高，但相关文件在运行期间被改动过，因此没有保存，也没有覆盖任何内容；智能体保持版本 ${r.agent.from}。**`
        : `**没有可靠的提高，智能体保持版本 ${r.agent.from}。**`,
    why: {
      not_higher: ({ to, from }) =>
        to <= from
          ? `带着经验得 ${to}，不带时得 ${from}`
          : "评判时没有做到两次都比不带经验时得分高",
      judges_disagree: () => "两名评委没有一致认为它更好",
      mandatory_lost: ({ lost }) => `至少有一份在必须满足的「${lost[0]}」上丢了分`,
      worse_on_check: ({ check }) =>
        !check
          ? "在同类题上变差了"
          : check.to < check.from
            ? `同类题从 ${check.from} 降到 ${check.to}`
            : "一名评委认为它在同类题上变差了",
      conflict: () => "相关文件在此期间被改动，无法保存",
    },
    source: ({ from, result: r }) =>
      `上面这份结果出自第 ${r.attempt} 次尝试，因为它通过的测试最多（${r.passed}/${r.total}）；智能体本身仍是版本 ${from}，因为这次尝试的提高并不稳定${r.other < r.passed ? `：带着同一条经验的另一份只通过 ${r.other} 道` : ""}。`,
    sourceRejected: ({ to, adopted, result: r }) =>
      `上面这份结果出自没有采用的第 ${r.attempt} 次尝试，因为它通过的测试最多（${r.passed}/${r.total}）。智能体现在是版本 ${to}，带的是第 ${adopted} 次尝试的经验，不是写出这份结果的那一条。`,
    sourceOld: ({ from, result: r }) =>
      `上面这份结果出自版本 ${from}，因为新版没有哪一份通过的测试更多（${r.passed}/${r.total}）。`,
    opinion: (r) =>
      `这项任务没有能实际运行的测试${r.run_on ? "（两人一致认可的太少）" : ""}，得分是${r.outcome === "kept" ? "复核者" : "评委"}的判断；采用之前，请自行核对关键结论。`,
    partly: (r) =>
      `${r.ran.length + r.judged.length} 项标准中有 ${r.ran.length} 项靠实际运行来衡量。其余是${r.outcome === "kept" ? "复核者" : "评委"}的判断，采用之前请自行核对：${r.judged.join("、")}。`,
    lessonSkill: (l) => `经验已保存为 Skill \`${l.name}\`。`,
    lessonAgents: () => "经验已保存到 AGENTS.md。",
    effect: (r) => `新对话从现在起使用版本 ${r.agent.to}；本对话在下一次压缩上下文之后使用。`,
    left: (files) => `以下文件你在此期间改过，没有覆盖：${files.join("、")}。`,
    missedLabel: "补充评分标准",
    missed: "评分标准漏了：",
    undo: "撤销这次升级",
    which: (r) => `（v${r.agent.from} → v${r.agent.to}，${r.run}）`,
  },
};

const RUN_ID = /\d{8}-\d{6}-[0-9a-f]{8}/;

/**
 * The two messages the report's buttons put in the composer, recognised in either language.
 * `undo` is the run whose upgrade is meant, or "" when the message names none.
 */
export function readRequest(prompt) {
  const text = prompt.trim();
  for (const t of Object.values(TEXT)) {
    if (text.startsWith(t.undo)) {
      const run = RUN_ID.exec(text)?.[0];
      if (run || text.replace(/[。.!！]$/, "") === t.undo) return { undo: run ?? "" };
    }
    const start = t.missed.trim().replace(/[:：]$/, "");
    if (text.toLowerCase().startsWith(start.toLowerCase())) {
      const rule = text
        .slice(start.length)
        .replace(/^\s*[:：]\s*/, "")
        .trim();
      return rule ? { missed: rule } : {};
    }
  }
  return {};
}

const cell = (text) => text.replaceAll("|", "\\|").replace(/\s+/g, " ");

/** The frozen standard as the one message the user gets before the work. */
export function standardText(run) {
  const t = TEXT[run.language];
  const rows = run.rubric.criteria.map(
    (c) =>
      `| ${cell(c.name)}${c.mandatory ? ` (${t.must})` : ""} | ${c.points} | ${c.run ? t.run : t.judgement} |`,
  );
  return [
    `**${t.standard}**`,
    "",
    `| ${t.criterion} | ${t.points} | ${t.basis} |`,
    "| --- | --- | --- |",
    ...rows,
  ].join("\n");
}

/** The phase a run is in, `id` naming it once per attempt, and the one line that says so. */
export function phaseOf(run) {
  const t = TEXT[run.language].phase;
  const issued = (step) => run.jobs.some((j) => j.step === step && j.state !== "void");
  if (run.phase === "baseline") {
    const id = issued("solve-3")
      ? "dispute"
      : issued("solve-1") || issued("solve-2")
        ? "trials"
        : "baseline";
    return { id, text: t[id] };
  }
  if (run.phase === "review" && issued("settle")) return { id: "settle", text: t.settle };
  if (run.phase === "optimize") {
    const n = run.attempts.length + 1;
    return { id: `optimize-${n}`, text: n > 1 ? t.again : t.optimize };
  }
  if (run.phase === "verify") {
    const n = run.attempts.length;
    if (n === 1 && !issued("judge-1-1") && issued("solve-sibling") && issued("check-new-1"))
      return { id: "check", text: t.check };
    const step = issued(`judge-${n}-1`) ? "judge" : "verify";
    return { id: `${step}-${n}`, text: t[n > 1 ? `${step}2` : step] };
  }
  return { id: run.phase, text: t[run.phase] ?? "" };
}

/** The line for a part that has to be done a second time. */
export const redoText = (run) => TEXT[run.language].redo;

const attr = (name, value) =>
  value === undefined
    ? []
    : [
        `  ${name}=${typeof value === "string" ? JSON.stringify(value) : `{${JSON.stringify(value)}}`}`,
      ];

/** The criteria, with their trials once those are frozen. */
const standardOf = (run) => run.standard ?? run.rubric.criteria;

/** The points of every version a finished run shows. */
const pointsOf = (run) =>
  run.status !== "done" ? [] : run.outcome === "kept" ? [run.review.score] : (run.points ?? []);

/**
 * How many trials of the set each version passed, or undefined without one. The set belongs to
 * the whole standard; a criterion's points are the share passed of the trials that belong to it,
 * so the figures here are the same count, added up.
 */
function trialsOf(run) {
  const measured = standardOf(run).flatMap((c, i) => (c.trials ? [{ c, i }] : []));
  const points = pointsOf(run);
  if (measured.length === 0 || points.length === 0) return undefined;
  return {
    passed: points.map((p) =>
      measured.reduce((n, { c, i }) => n + trialsPassed(c, p.points[i]), 0),
    ),
    total: measured.reduce((n, { c }) => n + c.trials.length, 0),
  };
}

/** What is known of a run as the props of the `<Evolution>` block; what is not known is left out. */
export function evolutionOf(run) {
  const t = TEXT[run.language];
  const criteria = standardOf(run);
  const done = run.status === "done";
  const points = pointsOf(run);
  const attempts = run.attempts.filter((a) => a.check?.kind);
  const last = attempts.at(-1);
  // The last judges scored the earlier attempt once more, and the chart shows what they gave. Why
  // it was turned down is told with those figures, or without any where they are not on the card.
  const rejected = attempts.flatMap((a, i) =>
    done && !(run.outcome === "improved" && a === last)
      ? [
          {
            version: `V${i + 2}`,
            reason: t.why[a.failed[0] ?? "conflict"]({
              from: points[0].total,
              to: points[i + 1].total,
              lost: a.lost,
              check: a.check.from === last.check.from ? a.check : undefined,
            }),
          },
        ]
      : [],
  );
  return {
    phase: run.phase,
    outcome: done ? run.outcome : undefined,
    agent: run.agent ?? { from: run.baseline_version, to: run.baseline_version },
    versions: points.length > 0 ? points.map((_, i) => `V${i + 1}`) : undefined,
    scores:
      points.length > 0
        ? [
            { name: t.title, values: points.map((p) => p.total), max: FULL, total: true },
            ...criteria.map((c, i) => ({
              name: c.name,
              values: points.map((p) => p.points[i]),
              max: c.points,
              // Every row says which: one without a mark would read as if it were verified.
              ...(c.trials ? { measured: true } : { judged: true }),
              ...(run.unverified?.includes(c.name) ? { unverified: true } : {}),
            })),
          ]
        : undefined,
    trials: trialsOf(run),
    rejected: rejected.length > 0 ? rejected : undefined,
    check:
      done && last
        ? {
            ...(last.check.name ? { name: last.check.name } : {}),
            from: last.check.from,
            to: last.check.to,
            max: FULL,
            kind: last.check.kind,
          }
        : undefined,
    causes: run.review?.causes?.length > 0 ? run.review.causes : undefined,
    lesson: done && run.outcome === "improved" ? run.adopted.lesson : undefined,
    untested: run.untested_edits > 0 ? run.untested_edits : undefined,
  };
}

/** The `<Evolution>` block. */
function evolutionBlock(run) {
  const props = Object.entries(evolutionOf(run)).flatMap(([name, value]) => attr(name, value));
  return ["<Evolution", ...props, "/>"].join("\n");
}

const button = (label, send, more = "") =>
  `<Button label=${JSON.stringify(label)} send=${JSON.stringify(send)}${more} />`;

/** Says where the delivered result came from; null when that is the version the Agent is on. */
function sourceLine(run, t) {
  const chosen = run.tries[run.best];
  const upgraded = run.outcome === "improved";
  if (upgraded ? chosen.attempt === run.adopted.n : chosen.attempt === 0) return null;
  const other = Object.entries(run.tries).find(
    ([step, a]) => a.attempt === chosen.attempt && step !== run.best,
  );
  const total = standardOf(run).reduce((n, c) => n + (c.trials?.length ?? 0), 0);
  const result = { ...chosen, total, other: other?.[1].passed };
  const say = !upgraded ? t.source : chosen.attempt === 0 ? t.sourceOld : t.sourceRejected;
  return say({ ...run.agent, adopted: run.adopted?.n, result });
}

/**
 * The finished report: what the card does not say, in words, then the card and the buttons. The
 * card and its text form in a terminal have the figures, the trials, the check task and why an
 * attempt was turned down.
 */
export function reportText(run) {
  const t = TEXT[run.language];
  const names = (ran) =>
    standardOf(run)
      .filter((c) => Boolean(c.trials) === ran)
      .map((c) => c.name);
  const facts = {
    agent: run.agent,
    outcome: run.outcome,
    ran: names(true),
    judged: names(false),
    conflict: run.conflict,
    settled: run.jobs.some((j) => j.step === "settle"),
    run_on: run.trials,
  };
  const lines = [t[run.outcome](facts)];
  if (!trialsOf(run)) lines.push(t.opinion(facts));
  else if (facts.judged.length > 0) lines.push(t.partly(facts));
  const source = sourceLine(run, t);
  if (source) lines.push(source);
  if (run.outcome === "improved") {
    const { lesson } = run.adopted;
    lines.push(
      `${lesson.kind === "skill" ? t.lessonSkill(lesson) : t.lessonAgents()}${run.language === "zh" ? "" : " "}${t.effect(facts)}`,
    );
  }
  if (run.delivered?.left.length > 0) lines.push(t.left(run.delivered.left));
  const buttons = [
    button(t.missedLabel, t.missed),
    // `anytime`: it names its run, so it stays right when the conversation has moved on.
    ...(run.outcome === "improved" ? [button(t.undo, t.undo + t.which(run), " anytime")] : []),
  ];
  return [lines.join("\n\n"), evolutionBlock(run), ...buttons].join("\n\n");
}

/** The last message of a run: the user's answer as it was written, then the report. */
export const resultText = (run) => `${readText(run.delivered.answer).trim()}\n\n${reportText(run)}`;

/** What the main Agent is asked to do for the user when a run ends without a result. */
export function endText(run) {
  const over =
    "The Agent was not changed. If subagents of the run still work, stop them with input_subagent and abort: true.";
  if (run.status === "stopped") {
    return `Self-evolution run: it was stopped (${run.reason}). ${over} Tell the user in one sentence.`;
  }
  if (run.status !== "failed") {
    return run.reason ? `There is no run: ${run.reason}.` : "There is no run.";
  }
  const base = run.jobs?.find((j) => j.step === "base-1" && j.state === "done");
  const best = base
    ? `: ${visiblePath(path.join(base.dir, "answer.md"))}`
    : ": do the task yourself";
  return `Self-evolution run: it ended without a result: ${run.reason}. ${over} Tell the user this in one or two plain sentences, and give them the best answer there is${best}.`;
}
