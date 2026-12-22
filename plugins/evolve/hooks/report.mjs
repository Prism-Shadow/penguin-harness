// What a run says to the user, word for word: the standard, one line per step, and the finished
// report with its `<Evolution>` block. The model passes these on unchanged, so the figures a user
// sees are the ones the script worked out. Chinese for a Chinese request, English otherwise.
import { readText } from "./files.mjs";
import { FULL, trialsPassed } from "./score.mjs";

const TEXT = {
  en: {
    standard: "How it will be scored",
    criterion: "Criterion",
    points: "Points",
    basis: "Checked by",
    fact: "facts",
    run: "running it",
    judgement: "the judge's opinion",
    must: "must hold",
    free: "The work goes on in the background. You can keep talking to me.",
    phase: {
      baseline: "Version 1 of the work is on its way.",
      review: "The first result is in. Two other subagents are checking it.",
      settle: "The two reviewers disagree. A third one is deciding what they disagree on.",
      optimize: "The review is done. The causes of the lost points are becoming a lesson.",
      again: "The first lesson did not help enough. A second one is being written.",
      verify:
        "The lesson is ready. New subagents are doing the task again with it, from the start.",
      judge: "Two judges are scoring the results without knowing which version wrote them.",
    },
    progress: (n) => `${n} subagent${n === 1 ? " is" : "s are"} still at work.`,
    title: "Total",
    improved: (r) =>
      `**The Agent went from version ${r.agent.from} to version ${r.agent.to}.** Two judges who did not know which version was which scored the new one ${r.last} out of 100, and the old one ${r.first}.`,
    kept: (r) =>
      `**${r.settled ? "Two reviewers disagreed about the first result, and a third found nothing wrong in what they disagreed on" : "Two reviewers took no points off the first result"}, so there was nothing to learn.** The Agent stays at version ${r.agent.from}.`,
    rolled_back: (r) =>
      `**No real improvement, so the Agent stays at version ${r.agent.from}.** ${r.reasons.join(" ")}`,
    reason: {
      not_higher: (r) =>
        `Done again with the lesson, the task scored ${r.last}, and ${r.first} without it.`,
      judges_disagree: (r) =>
        `The two judges did not agree that the new result is better (on average ${r.last} against ${r.first}).`,
      mandatory_lost: () => "Something you called mandatory got worse.",
      worse_on_check: (r) =>
        r.check.to < r.check.from
          ? `On another task of this kind it did worse: ${r.check.to} against ${r.check.from}.`
          : "One of the two judges found it worse on another task of this kind.",
      conflict: (r) =>
        `The new version scored higher, but it could not be saved: ${r.conflict}. Nothing was overwritten.`,
    },
    // Why one attempt was not adopted, for its line in the card: no full stop, no version name.
    why: {
      not_higher: (a) => `Scored ${a.new.total}, against ${a.old.total} without the lesson`,
      judges_disagree: () => "The two judges did not agree that it is better",
      mandatory_lost: (a) => `Lost points on “${a.lost[0]}”, which must hold`,
      worse_on_check: ({ check }) =>
        check.to < check.from
          ? `Fell from ${check.from} to ${check.to} on the other task`
          : "One of the two judges found it worse on the other task",
      conflict: () => "Could not be saved, because its files were changed meanwhile",
    },
    tested: (r) =>
      `What was tested: this task, done from the start twice by each version (shown are the old version's better try and the new version's weaker one)${
        r.check?.kind === "sibling"
          ? `, and another task of the same kind${r.check.kept ? ", kept from an earlier upgrade" : ""}, “${r.check.name}”: ${r.check.from} before, ${r.check.to} after`
          : ""
      }.`,
    trials: (r) =>
      `Trials passed: ${r.trials.map((x) => `${x.name} ${x.passed.map((n) => `${n} of ${x.of}`).join(", then ")}`).join("; ")}. ${r.run_on.kept} trials were written from the task alone, before anybody saw a result, and every version ran the same ones${r.run_on.dropped > 0 ? `; ${r.run_on.dropped} more were dropped, because two people did not arrive at the same expected value or both had written the same one` : ""}.`,
    untried: () =>
      "The result could not be measured by running it: too few trials were agreed on. The reviewers judged it.",
    lessonSkill: (l) => `The lesson is saved as the Skill \`${l.name}\`.`,
    lessonAgents: () => "The lesson is saved in AGENTS.md.",
    effect: (r) =>
      `New conversations use version ${r.agent.to} from now on; this one does after its context is next compacted.`,
    judged: (names) => `Scored by opinion, not against a fact: ${names.join(", ")}.`,
    inFile: (file) => `The complete answer is in the Workspace, in \`${file}\`.`,
    open: (names) =>
      `Not verified, because nobody could open a source or run anything for it: ${names.join(", ")}.`,
    untested: (r) =>
      `${r.untested} ${r.untested === 1 ? "file of this Agent was" : "files of this Agent were"} changed without a test since version ${r.agent.from} was accepted.`,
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
    basis: "依据",
    fact: "可核对的事实",
    run: "实际运行",
    judgement: "评委判断",
    must: "必须满足",
    free: "接下来在后台进行，你可以继续和我聊别的。",
    phase: {
      baseline: "第一版正在进行。",
      review: "第一版已完成，另外两个子智能体正在复核。",
      settle: "两位复核者意见不一，第三位正在裁定有分歧的地方。",
      optimize: "复核完成，正在把失分原因归纳成一条经验。",
      again: "第一条经验的效果不够，正在写第二条。",
      verify: "经验已写好，新的子智能体正带着它从头重做。",
      judge: "两名评委正在打分，他们不知道哪份出自哪个版本。",
    },
    progress: (n) => `还有 ${n} 个子智能体在工作。`,
    title: "总分",
    improved: (r) =>
      `**智能体从版本 ${r.agent.from} 升级到版本 ${r.agent.to}。** 两名评委在不知道版本的情况下打分，新版 ${r.last} 分，旧版 ${r.first} 分（满分 100）。`,
    kept: (r) =>
      `**${r.settled ? "两位复核者对第一版意见不一，第三位裁定有分歧的地方没有问题" : "两位复核者都没有给第一版扣分"}，没有需要改进的地方。** 智能体保持版本 ${r.agent.from}。`,
    rolled_back: (r) =>
      `**没有真正的提高，智能体保持版本 ${r.agent.from}。** ${r.reasons.join("")}`,
    reason: {
      not_higher: (r) => `带着新经验重做得 ${r.last} 分，不带时得 ${r.first} 分。`,
      judges_disagree: (r) =>
        `两名评委没有一致认为新结果更好（平均 ${r.last} 分对 ${r.first} 分）。`,
      mandatory_lost: () => "你要求必须满足的一项变差了。",
      worse_on_check: (r) =>
        r.check.to < r.check.from
          ? `它在另一道同类任务上变差了：${r.check.from} 分降到 ${r.check.to} 分。`
          : "两名评委中有一名认为它在另一道同类任务上变差了。",
      conflict: () =>
        "新版得分更高，但相关文件在运行期间被改动过，因此没有保存，也没有覆盖任何内容。",
    },
    why: {
      not_higher: (a) => `带着经验得 ${a.new.total}，不带时得 ${a.old.total}`,
      judges_disagree: () => "两名评委没有一致认为它更好",
      mandatory_lost: (a) => `必须满足的「${a.lost[0]}」丢了分`,
      worse_on_check: ({ check }) =>
        check.to < check.from
          ? `同类题从 ${check.from} 降到 ${check.to}`
          : "一名评委认为它在同类题上变差了",
      conflict: () => "相关文件在此期间被改动，无法保存",
    },
    tested: (r) =>
      `重测内容：两个版本各把这项任务从头做两次，图中取旧版较好的一次和新版较差的一次${
        r.check?.kind === "sibling"
          ? `；另做一道同类任务${r.check.kept ? "（以前升级时留下的考题）" : ""}「${r.check.name}」，${r.check.from} 分变为 ${r.check.to} 分`
          : ""
      }。`,
    trials: (r) =>
      `试题通过情况：${r.trials.map((x) => `${x.name} ${x.passed.map((n) => `${n}/${x.of}`).join(" → ")}`).join("；")}。${r.run_on.kept} 道试题在看到任何结果之前只根据任务写成，每个版本做的是同一套${r.run_on.dropped > 0 ? `；另有 ${r.run_on.dropped} 道因两人算出的结果不一致或内容重复而未采用` : ""}。`,
    untried: () => "这项结果没能用实际运行来衡量：两人一致认可的试题太少，改由复核者判断。",
    lessonSkill: (l) => `经验已保存为 Skill \`${l.name}\`。`,
    lessonAgents: () => "经验已保存到 AGENTS.md。",
    effect: (r) => `新对话从现在起使用版本 ${r.agent.to}；本对话在下一次压缩上下文之后使用。`,
    judged: (names) => `以下各项由评委判断，没有可核对的事实：${names.join("、")}。`,
    inFile: (file) => `完整的答案在 Workspace 的 \`${file}\` 里。`,
    open: (names) => `以下各项未经核实，没有人能找到依据或实际验证：${names.join("、")}。`,
    untested: (r) => `版本 ${r.agent.from} 通过之后，有 ${r.untested} 个文件未经测试就改动过。`,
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
      `| ${cell(c.name)}${c.mandatory ? ` (${t.must})` : ""} | ${c.points} | ${c.judged ? t.judgement : c.run ? t.run : t.fact} |`,
  );
  return [
    `**${t.standard}**`,
    "",
    `| ${t.criterion} | ${t.points} | ${t.basis} |`,
    "| --- | --- | --- |",
    ...rows,
    "",
    t.free,
  ].join("\n");
}

/** The one line for where a run is. */
export function phaseLine(run) {
  const t = TEXT[run.language].phase;
  if (run.phase === "verify" && run.jobs.some((j) => j.kind === "judge" && j.state !== "void")) {
    const judging = run.jobs.some(
      (j) => j.kind === "judge" && j.state !== "done" && j.state !== "void",
    );
    if (judging) return t.judge;
  }
  if (run.phase === "review" && run.jobs.some((j) => j.step === "settle")) return t.settle;
  if (run.phase === "optimize" && run.attempts.length > 0) return t.again;
  return t[run.phase] ?? "";
}

/** How far the step under way is, for a turn in which nothing else happened. */
export function progressLine(run) {
  const open = run.jobs.filter((j) => j.state === "started" || j.state === "issued");
  return TEXT[run.language].progress(open.length);
}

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

/** `{ name, passed: [per version], of }` for every measured criterion. */
const trialRows = (run) =>
  standardOf(run).flatMap((c, i) =>
    c.trials
      ? [
          {
            name: c.name,
            passed: pointsOf(run).map((p) => trialsPassed(c, p.points[i])),
            of: c.trials.length,
          },
        ]
      : [],
  );

/** What is known of a run as the props of the `<Evolution>` block; what is not known is left out. */
export function evolutionOf(run) {
  const t = TEXT[run.language];
  const criteria = standardOf(run);
  const done = run.status === "done";
  const points = pointsOf(run);
  const attempts = run.attempts.filter((a) => a.check?.kind);
  const last = attempts.at(-1);
  const rejected = attempts.flatMap((a, i) =>
    done && !(run.outcome === "improved" && a === last)
      ? [{ version: `V${i + 2}`, reason: t.why[a.failed[0] ?? "conflict"](a) }]
      : [],
  );
  const trials = trialRows(run);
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
              ...(c.judged ? { judged: true } : {}),
              ...(c.trials ? { measured: true } : {}),
              ...(run.unverified?.includes(c.name) ? { unverified: true } : {}),
            })),
          ]
        : undefined,
    // One set for the whole standard; every criterion has the trials that belong to it.
    trials:
      points.length > 0 && trials.length > 0
        ? {
            passed: points.map((_, v) => trials.reduce((n, row) => n + row.passed[v], 0)),
            total: trials.reduce((n, row) => n + row.of, 0),
          }
        : undefined,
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
export function evolutionBlock(run) {
  const props = Object.entries(evolutionOf(run)).flatMap(([name, value]) => attr(name, value));
  return ["<Evolution", ...props, "/>"].join("\n");
}

const button = (label, send, more = "") =>
  `<Button label=${JSON.stringify(label)} send=${JSON.stringify(send)}${more} />`;

/** The finished report: what happened in words, the block, and the buttons. */
export function reportText(run) {
  const t = TEXT[run.language];
  const attempts = run.attempts.filter((a) => a.check?.kind);
  const last = attempts.at(-1);
  const facts = {
    agent: run.agent,
    first: run.points?.[0]?.total,
    last: run.points?.at(-1)?.total,
    conflict: run.conflict,
    untested: run.untested_edits,
    check: last && { ...last.check, kept: Boolean(last.check.kept_from) },
    settled: run.jobs.some((j) => j.step === "settle"),
    trials: trialRows(run),
    run_on: run.trials && {
      kept: run.trials.kept,
      dropped: run.trials.written - run.trials.kept,
    },
  };
  facts.reasons = run.conflict
    ? [t.reason.conflict(facts)]
    : (last?.failed ?? []).map((f) => t.reason[f](facts));
  const lines = [t[run.outcome](facts)];
  if (facts.trials.length > 0) lines.push(t.trials(facts));
  else if (run.trials) lines.push(t.untried());
  if (last) lines.push(t.tested(facts));
  if (run.outcome === "improved") {
    const { lesson } = run.adopted;
    lines.push(
      `${lesson.kind === "skill" ? t.lessonSkill(lesson) : t.lessonAgents()}${run.language === "zh" ? "" : " "}${t.effect(facts)}`,
    );
  }
  const judged = run.rubric.criteria.filter((c) => c.judged).map((c) => c.name);
  if (judged.length > 0) lines.push(t.judged(judged));
  if (run.unverified?.length > 0) lines.push(t.open(run.unverified));
  if (run.untested_edits > 0) lines.push(t.untested(facts));
  if (run.delivered?.left.length > 0) lines.push(t.left(run.delivered.left));
  const buttons = [
    button(t.missedLabel, t.missed),
    // `anytime`: it names its run, so it stays right when the conversation has moved on.
    ...(run.outcome === "improved" ? [button(t.undo, t.undo + t.which(run), " anytime")] : []),
  ];
  return [lines.join("\n\n"), evolutionBlock(run), ...buttons].join("\n\n");
}

const squash = (text) => text.replace(/\s+/g, " ").trim();

/** The longest answer a message carries; a longer one goes into the Workspace as a file. */
export const LONGEST_MESSAGE = 12_000;

/** What the last message of a run has to hold, word for word: the answer, then the report. */
const partsOf = (run) => [
  ...(run.delivered.file ? [] : [(readText(run.delivered.answer) ?? "").trim()]),
  reportText(run),
];

/**
 * Text for the main Agent to pass on. It stands last and without an end mark: a model copies a
 * mark into its message now and then.
 */
export const say = (text) =>
  `Say to the user everything that stands below this line, copied character by character, not in a code block, and nothing else.\n\n${text}`;

/** The last instruction of a run: the user's answer and the report, which are its whole last message. */
export function finalInstruction(run) {
  const { files, file } = run.delivered;
  const parts = partsOf(run);
  const text = file ? [TEXT[run.language].inFile(file), ...parts] : parts;
  const beside =
    files.length > 0 ? ` Its files are in the Workspace already: ${files.join(", ")}.` : "";
  return `Write your final message now. It begins with the user's answer: do not shorten, correct or improve a word of it.${beside} ${say(text.join("\n\n"))}`;
}

/** The first place where a message left the text it had to hold; null when it holds all of it. */
export function strayed(said, run) {
  const heard = squash(said);
  for (const part of partsOf(run)) {
    const words = squash(part);
    if (heard.includes(words)) continue;
    // The longest beginning that was passed on, then what should have followed.
    let [low, high] = [0, words.length];
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (heard.includes(words.slice(0, middle))) low = middle;
      else high = middle - 1;
    }
    return words.slice(Math.max(0, low - 20), low + 40);
  }
  return null;
}
