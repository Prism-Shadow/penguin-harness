// What the user gets to read of a run, as finished facts for the main Agent to pass on: the
// standard, a line for every new score, and the report with its `<Evolution>` block. The figures
// are the script's own. Chinese for a Chinese request, English otherwise.
import path from "node:path";
import { measureOf } from "./cases.mjs";
import { listFiles, readText, visiblePath } from "./files.mjs";
import { FULL, LITTLE, trialsPassed } from "./score.mjs";
import { doneJob, frozenDir, runDir } from "./steps.mjs";

const TEXT = {
  en: {
    standard: "How it will be scored",
    criterion: "Criterion",
    points: "Points",
    basis: "Planned basis",
    run: "tests",
    judgement: "judges",
    must: "must hold",
    shown: (at) =>
      `This is the first result, and nobody has checked it yet, so please do not act on it. It is being checked and improved in the background; the final one follows with a report in a while.${at ? ` Its files are in ${at} for now; the final ones go to the Workspace.` : ""}`,
    stands: (files) =>
      `The first result I showed you above stands.${files.length > 0 ? ` Its files are in your Workspace now: ${files.join(", ")}.` : ""}`,
    started: "The first result is on its way in the background; the user can keep talking to you.",
    first: ({ total, causes }) =>
      `The first result scored ${total} of ${FULL}. Points were lost mainly because: ${causes}. It is being improved now.`,
    already: ({ total }) =>
      `The first result scored ${total} of ${FULL}, so there is next to nothing to win on it. The Agent is now being tried on a harder task of the same kind.`,
    harder: ({ total, title }) =>
      `On the harder task “${title}” the Agent scored ${total} of ${FULL}. That is where it is being improved now.`,
    helped: ({ n, from, to }) => `Round ${n}: ${from} → ${to} points.`,
    noGain: ({ n, best, refused }) =>
      `Round ${n} brought no gain; ${refused ? `the result with the most points so far (${best}) is still the one the fresh judges did not confirm` : `the best result so far stays at ${best} points`}. The next round goes about it in another way.`,
    refuted: () =>
      "Two fresh judges did not both find the improved result better, so the search goes on in another way.",
    confirmed: ({ from, to }) =>
      `Two fresh judges confirmed the gain: ${from} → ${to} points. What worked is now being written down and tried on another task.`,
    readers: (judged) =>
      judged ? "a judge who compared it with an improved one" : "two reviewers",
    title: "Total",
    label: (n) => (n === 0 ? "First" : `Round ${n}`),
    improved: (r) =>
      `**${r.own ? `Your result went from ${r.from} to ${r.to} of ${FULL} points` : r.elsewhere}, and the Agent from version ${r.agent.from} to version ${r.agent.to}.**`,
    elsewhere: (r) =>
      `Your own result was already good: ${r.readers} gave it ${r.first} of ${FULL} points. On a harder task of the same kind, “${r.title}”, the Agent went from ${r.from} to ${r.to} of ${FULL} points`,
    better: (r) =>
      `**${r.own ? `Your result went from ${r.from} to ${r.to} of ${FULL} points` : r.elsewhere}. The Agent stays at version ${r.agent.from}: ${r.why}.**`,
    harm: (c) =>
      `tried on another task of this kind, what worked here did not help there (${c.from} → ${c.to})`,
    conflict: () => "its files were changed during the run, and nothing was overwritten",
    kept: (r) =>
      `**Your result was already good: ${r.readers} gave it ${r.first} of ${FULL} points${r.harder > 0 ? `, and on ${r.harder} harder ${r.harder === 1 ? "task" : "tasks"} of the same kind the Agent lost next to nothing either` : ""}. The Agent stays at version ${r.agent.from}.**`,
    rolled_back: (r) =>
      `**No gain could be confirmed ${r.minutes ? `within ${r.minutes} minutes` : "in this run"}, so the Agent stays at version ${r.agent.from}.** ${r.best > r.from ? `The best of ${r.rounds} rounds scored ${r.best} against ${r.from}, but two fresh judges did not both find it better.${r.kept ? "" : " It is the one above."}` : `None of ${r.rounds} rounds scored higher than the first result.`} You can have it go on, or say what the standard missed.`,
    change: (b) => `- **${b.what}:** ${b.before} → ${b.after}`,
    key: (r) =>
      `The key conclusion was worked out from ${r.own ? "your words" : "the words of the task"} alone, before anybody opened a result, by two subagents${r.third ? " and a third who settled where they differed" : " who agreed"}: ${r.key.map((k) => `${k.what}: ${k.value}`).join("; ")}.${r.right ? "" : " **The result above says something else there, so do not rely on it.**"}`,
    open: (names) =>
      `This could not be settled from the words of the task and earned no points: ${names.join("; ")}.`,
    changed: (names) =>
      `Before anything was scored the standard was corrected, because it did not ask for exactly what the task asks for: ${names.join(", ")}.`,
    measured: (names) =>
      `Measured by running the result, on trials no round was chosen by: ${names.join(", ")}.`,
    others: (some) => `The ${some ? "other " : ""}points are the judges' opinion.`,
    lessonSkill: (l) => `What worked is saved as the Skill \`${l.name}\`.`,
    lessonAgents: () => "What worked is saved in AGENTS.md.",
    effect: (r) =>
      `New conversations use version ${r.agent.to} from now on; this one does after its context is next compacted.`,
    left: (files) => `Not overwritten, because you changed them meanwhile: ${files.join(", ")}.`,
    lost: ({ from, to }) => `Scored ${to}, against ${from} before it`,
    notConfirmed: () => "Two fresh judges did not both find it better",
    asked: (list) =>
      `Two fresh judges at a time looked into a gain ${list.length} ${list.length === 1 ? "time" : "times"} in this run: ${list.map((a) => `${a.name} ${a.passed ? "was confirmed" : "was not confirmed"} (${a.from} → ${a.to})`).join(", ")}.`,
    of: (name, title) => `${name} of “${title}”`,
    ofOwn: (name) => `${name} of your own task`,
    unchanged: () => "Handed back what was there already",
    missedLabel: "Add to the standard",
    missed: "The standard missed: ",
    onLabel: "Keep improving",
    on: "Keep looking for an improvement",
    undo: "Undo this upgrade",
    which: (r) => ` (v${r.agent.from} → v${r.agent.to}, ${r.run})`,
    join: " ",
    list: "; ",
  },
  zh: {
    standard: "评分标准",
    criterion: "标准",
    points: "分值",
    basis: "计划依据",
    run: "测试",
    judgement: "评委",
    must: "必须满足",
    started: "第一版正在后台进行，用户可以继续聊别的。",
    shown: (at) =>
      `这是第一版结果，还没有人核对过，请先不要据此行动。后台正在检查和改进它，最终的一版稍后随报告一起给出。${at ? `它的文件暂时在 ${at}，最终的文件会放进 Workspace。` : ""}`,
    stands: (files) =>
      `上面给出的第一版结果就是最终结果。${files.length > 0 ? `它的文件已放进你的 Workspace：${files.join("、")}。` : ""}`,
    first: ({ total, causes }) =>
      `第一版得 ${total} 分（满分 ${FULL}）。失分主要因为：${causes}。现在开始改进。`,
    already: ({ total }) =>
      `第一版得 ${total} 分（满分 ${FULL}），几乎没有可以再提高的地方，现在换一道更难的同类题来考这个智能体。`,
    harder: ({ total, title }) =>
      `在更难的同类题「${title}」上，智能体得 ${total} 分（满分 ${FULL}），接下来就在这里改进。`,
    helped: ({ n, from, to }) => `第 ${n} 轮：${from} 分 → ${to} 分。`,
    noGain: ({ n, best, refused }) =>
      `第 ${n} 轮没有提高，${refused ? `目前分数最高的一版（${best} 分）没有得到新评委确认` : `目前最好的一版仍是 ${best} 分`}，下一轮换一种做法。`,
    refuted: () => "两名新评委没有一致认为改进后的更好，换一种做法继续找。",
    confirmed: ({ from, to }) =>
      `两名新评委确认了提高：${from} 分 → ${to} 分。正在把有效的做法写成经验，并拿另一道题检验。`,
    readers: (judged) => (judged ? "把它与改进稿对比过的评委" : "两位复核者"),
    title: "总分",
    label: (n) => (n === 0 ? "初版" : `第 ${n} 轮`),
    improved: (r) =>
      `**${r.own ? `你的结果从 ${r.from} 分提高到 ${r.to} 分（满分 ${FULL}）` : r.elsewhere}，智能体从版本 ${r.agent.from} 升级到版本 ${r.agent.to}。**`,
    elsewhere: (r) =>
      `你自己的这份结果本来就很好，${r.readers}给了 ${r.first} 分（满分 ${FULL}）。在更难的同类题「${r.title}」上，智能体从 ${r.from} 分提高到 ${r.to} 分（满分 ${FULL}）`,
    better: (r) =>
      `**${r.own ? `你的结果从 ${r.from} 分提高到 ${r.to} 分（满分 ${FULL}）` : r.elsewhere}。智能体保持版本 ${r.agent.from}：${r.why}。**`,
    harm: (c) => `这次有效的做法放到另一道同类题上没有帮助（${c.from} → ${c.to}）`,
    conflict: () => "相关文件在运行期间被改动过，没有覆盖任何内容",
    kept: (r) =>
      `**你的结果本来就很好，${r.readers}给了 ${r.first} 分（满分 ${FULL}）${r.harder > 0 ? `，在 ${r.harder} 道更难的同类题上智能体也几乎没有失分` : ""}。智能体保持版本 ${r.agent.from}。**`,
    rolled_back: (r) =>
      `**${r.minutes ? `${r.minutes} 分钟内` : "这次运行"}没有能确认的提高，智能体保持版本 ${r.agent.from}。**${r.best > r.from ? `${r.rounds} 轮里最好的一版得 ${r.best} 分，初版 ${r.from} 分，但两名新评委没有一致认为它更好${r.kept ? "" : "，上面给出的就是这一版"}。` : `${r.rounds} 轮里没有哪一版得分高于初版。`}你可以让它继续，或者说说评分标准漏了什么。`,
    change: (b) => `- **${b.what}**：${b.before} → ${b.after}`,
    key: (r) =>
      `关键结论在任何人打开结果之前，只凭${r.own ? "你的原话" : "题目原文"}由两个子智能体各自算出${r.third ? "，不同之处由第三个裁定" : "，两者一致"}：${r.key.map((k) => `${k.what}：${k.value}`).join("；")}。${r.right ? "" : "**上面的结果在这一点上给出的是另一个结论，请不要采用。**"}`,
    open: (names) => `以下结论凭题目原文无法确定，没有计分：${names.join("；")}。`,
    changed: (names) =>
      `评分标准在打分之前作过更正，因为它问的与题目不完全一致：${names.join("、")}。`,
    measured: (names) =>
      `以下标准靠实际运行来衡量，用的测试没有参与过任何一轮的挑选：${names.join("、")}。`,
    others: (some) => `${some ? "其余" : ""}得分是评委的判断。`,
    lessonSkill: (l) => `有效的做法已保存为 Skill \`${l.name}\`。`,
    lessonAgents: () => "有效的做法已保存到 AGENTS.md。",
    effect: (r) => `新对话从现在起使用版本 ${r.agent.to}；本对话在下一次压缩上下文之后使用。`,
    left: (files) => `以下文件你在此期间改过，没有覆盖：${files.join("、")}。`,
    lost: ({ from, to }) => `得 ${to} 分，此前最好的是 ${from} 分`,
    notConfirmed: () => "两名新评委没有一致认为它更好",
    asked: (list) =>
      `这次运行共 ${list.length} 次请两名新评委确认提高：${list.map((a) => `${a.name}${a.passed ? "得到确认" : "没有得到确认"}（${a.from} → ${a.to}）`).join("，")}。`,
    of: (name, title) => `「${title}」的${name}`,
    ofOwn: (name) => `你自己的任务的${name}`,
    unchanged: () => "交回的就是已有的一版",
    missedLabel: "补充评分标准",
    missed: "评分标准漏了：",
    onLabel: "继续改进",
    on: "继续找可以提高的地方",
    undo: "撤销这次升级",
    which: (r) => `（v${r.agent.from} → v${r.agent.to}，${r.run}）`,
    join: "",
    list: "；",
  },
};

const RUN_ID = /\d{8}-\d{6}-[0-9a-f]{8}/;

/**
 * The messages the report's buttons put in the composer, recognised in either language. `undo` is
 * the run whose upgrade is meant, or "" when the message names none; `on` asks the last run to go on.
 */
export function readRequest(prompt) {
  const text = prompt.trim();
  for (const t of Object.values(TEXT)) {
    if (text.replace(/[。.!！]$/, "").toLowerCase() === t.on.toLowerCase()) return { on: true };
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

/** The frozen standard as the user gets it before the work. */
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

/** Where the user can open the first result's files while the run goes on; the Workspace gets the final ones. */
export const firstFiles = (run) => path.join(runDir(run), "first");

/** What there is to tell the user by now, in order, each piece under an id of its own. */
export function newsOf(run) {
  const t = TEXT[run.language];
  const news = [{ id: "started", text: t.started }];
  if (doneJob(run, "base")) {
    const files = listFiles(firstFiles(run)).length > 0;
    news.push({
      id: "result",
      text: t.shown(files ? visiblePath(firstFiles(run)) : null),
      result: answerOf(run, "base"),
    });
  }
  run.cases.forEach((c, k) => {
    if (!c.first) return;
    const { total } = c.first.score;
    const causes = c.first.causes.slice(0, 2).map((x) => x.replace(/[.。]$/, ""));
    if (FULL - total <= LITTLE) {
      if (k === 0) news.push({ id: "already", text: t.already({ total }) });
    } else if (k === 0)
      news.push({ id: "first", text: t.first({ total, causes: causes.join(t.list) }) });
    else news.push({ id: `first-${k}`, text: t.harder({ total, title: c.title }) });
    for (const r of c.rounds ?? []) {
      if (!r.scored) continue;
      const id = `round-${k}-${r.n}`;
      if (r.refuted && c.limit) continue;
      if (r.refuted) news.push({ id: `${id}-refuted`, text: t.refuted() });
      else if (r.helped)
        news.push({ id, text: t.helped({ n: r.n, from: r.from_total, to: r.total }) });
      else
        news.push({
          id,
          text: t.noGain({
            n: r.n,
            best: c.best.score.total,
            refused: c.refuted?.includes(c.best.step),
          }),
        });
    }
    if (c.full && k === 0)
      news.push({ id: "already", text: t.already({ total: c.best.score.total }) });
    if (c.gain)
      news.push({
        id: `confirmed-${k}`,
        text: t.confirmed({ from: c.gain.from.total, to: c.gain.to.total }),
      });
  });
  return news;
}

/** Where a run stands, for whoever asks. */
export const phaseOf = (run) =>
  newsOf(run)
    .filter((n) => !n.result)
    .at(-1).text;

const attr = (name, value) =>
  value === undefined
    ? []
    : [
        `  ${name}=${typeof value === "string" ? JSON.stringify(value) : `{${JSON.stringify(value)}}`}`,
      ];

/** The case a run is about in the end: the one it improved the Agent on. */
const caseIn = (run) => {
  const c = run.outcome === "kept" ? null : run.cases[run.at ?? 0];
  return c?.first ? c : run.cases[0];
};

/**
 * The points of the chart: the first result and one for every round, also for one that brought
 * nothing. The judges who confirmed the gain have scored all of them on one sheet; a round they
 * did not see has the score of the judge of that round.
 */
function pointsOf(c) {
  const seen = c.confirmed?.scores ?? {};
  const first = seen[c.base] ?? c.start_score ?? c.first.score;
  const at = { [c.base]: first };
  const points = [{ n: 0, step: c.base, score: first }];
  for (const r of c.rounds ?? []) {
    if (!r.scored || r.lost) continue;
    const score = seen[r.step] ?? (r.unchanged ? at[r.same_as ?? r.from] : r.score);
    at[r.step] = score;
    points.push({ n: r.n, step: r.step, score, round: r });
  }
  return points;
}

/** The result of a case that counts in the end; for the user's own task the one he is given. */
const handed = (run, c) => c.gain?.step ?? (c === run.cases[0] && run.best ? run.best : c.base);

/** What is known of a run as the props of the `<Evolution>` block; what is not known is left out. */
export function evolutionOf(run) {
  const t = TEXT[run.language];
  const c = caseIn(run);
  const done = run.status === "done";
  const agent = run.agent ?? { from: run.baseline_version, to: run.baseline_version };
  if (!done || !c.first) return { phase: PHASES[run.phase] ?? "optimize", agent };
  const points = pointsOf(c);
  const { criteria } = measureOf(c, Boolean(c.confirmed));
  const values = (of) => points.map((p) => of(p.score));
  const measured = criteria.flatMap((k, i) => (k.trials ? [{ k, i }] : []));
  const rejected = points.flatMap(({ n, round: r }) =>
    !r || (r.helped && !r.refuted)
      ? []
      : [
          {
            version: t.label(n),
            reason: r.unchanged
              ? t.unchanged()
              : r.refuted
                ? t.notConfirmed()
                : t.lost({ from: r.from_total, to: r.total }),
          },
        ],
  );
  return {
    phase: "done",
    outcome: run.outcome,
    agent,
    versions: points.map((p) => t.label(p.n)),
    best: t.label(points.find((p) => p.step === handed(run, c)).n),
    task: c.title,
    scores: [
      { name: t.title, values: values((s) => s.total), max: FULL, total: true },
      ...criteria.map((k, i) => ({
        name: k.name,
        values: values((s) => s.points[i]),
        max: k.points,
        ...(k.trials ? { measured: true } : { judged: true }),
        ...(c.open?.includes(k.name) ? { unverified: true } : {}),
      })),
    ],
    trials:
      measured.length > 0
        ? {
            passed: values((s) =>
              measured.reduce((n, { k, i }) => n + trialsPassed(k, s.points[i]), 0),
            ),
            total: measured.reduce((n, { k }) => n + k.trials.length, 0),
          }
        : undefined,
    rejected: rejected.length > 0 ? rejected : undefined,
    check: run.check
      ? {
          ...(run.check.name ? { name: run.check.name } : {}),
          from: run.check.from,
          to: run.check.to,
          max: FULL,
          kind: run.check.kind,
        }
      : undefined,
    causes: (c.causes ?? c.first.causes).slice(0, 4),
    lesson: run.outcome === "improved" ? run.adopted.lesson : undefined,
    untested: run.untested_edits > 0 ? run.untested_edits : undefined,
  };
}
const PHASES = { baseline: "baseline", review: "review", harder: "review", try: "verify" };

/** The `<Evolution>` block. */
export function evolutionBlock(run) {
  const props = Object.entries(evolutionOf(run)).flatMap(([name, value]) => attr(name, value));
  return ["<Evolution", ...props, "/>"].join("\n");
}

const button = (label, send, more = "") =>
  `<Button label=${JSON.stringify(label)} send=${JSON.stringify(send)}${more} />`;

/** What the points of a finished run rest on: what was run, what was settled beforehand, what is opinion. */
function basisOf(run, c, t) {
  const { conclusions = [], changed = [] } = c.key ?? {};
  const settled = conclusions.filter((k) => !k.open);
  const open = conclusions.filter((k) => k.open).map((k) => k.what);
  const { criteria } = measureOf(c, Boolean(c.confirmed));
  const ran = criteria.filter((k) => k.trials).map((k) => k.name);
  const own = c === run.cases[0];
  const result = pointsOf(c).find((p) => p.step === handed(run, c)).score;
  return [
    ran.length > 0 && t.measured(ran),
    settled.length > 0 &&
      t.key({
        own,
        key: settled,
        third: settled.some((k) => k.by === "third"),
        right: !own || result.key !== false,
      }),
    open.length > 0 && t.open(open),
    changed.length > 0 && t.changed(changed),
    ran.length < criteria.length && t.others(ran.length + settled.length > 0),
  ]
    .filter(Boolean)
    .join(t.join);
}

/** Every time a gain was to be confirmed, also the times it was refused; empty when it was one yes. */
function askedOf(run, c) {
  const t = TEXT[run.language];
  const list = run.cases.flatMap((k) =>
    (k.confirmations ?? []).map(({ step, passed, scores }) => {
      const name = t.label(k.rounds.find((r) => r.step === step).n);
      const [from, to] = [scores[k.base].total, scores[step].total];
      return {
        name: k === c ? name : k.title ? t.of(name, k.title) : t.ofOwn(name),
        passed,
        from,
        to,
      };
    }),
  );
  return list.some((a) => !a.passed) ? list : [];
}

function headline(run, c, t) {
  const points = pointsOf(c);
  const from = points[0].score.total;
  const best = Math.max(...points.map((p) => p.score.total));
  const own = c === run.cases[0];
  const facts = { agent: run.agent, own, title: c.title, from, to: c.gain?.to.total, best };
  const first = run.cases[0];
  facts.readers = t.readers(first.full);
  facts.first = (first.full ? first.best : first.first).score.total;
  facts.elsewhere = t.elsewhere(facts);
  if (run.outcome === "improved") return t.improved(facts);
  if (c.gain) return t.better({ ...facts, why: run.conflict ? t.conflict() : t.harm(run.check) });
  if (run.outcome === "kept")
    return t.kept({ ...facts, harder: run.cases.filter((k, i) => i > 0 && k.first).length });
  return t.rolled_back({
    ...facts,
    kept: handed(run, c) === c.base,
    rounds: points.length - 1,
    minutes: run.duration_s > run.limit.minutes * 60 ? run.limit.minutes : 0,
  });
}

/** The finished report: what changed for the user first, then the card and the buttons. */
export function reportText(run) {
  const t = TEXT[run.language];
  const c = caseIn(run);
  const lines = [headline(run, c, t)];
  if (c.gain && run.better) lines.push(run.better.map(t.change).join("\n"));
  lines.push(basisOf(run, c, t));
  const asked = askedOf(run, c);
  if (asked.length > 0) lines.push(t.asked(asked));
  if (run.outcome === "improved") {
    const { lesson } = run.adopted;
    lines.push(
      `${lesson.kind === "skill" ? t.lessonSkill(lesson) : t.lessonAgents()}${t.join}${t.effect(run)}`,
    );
  }
  if (run.delivered?.left.length > 0) lines.push(t.left(run.delivered.left));
  const buttons = [
    ...(run.outcome === "rolled_back" && !c.gain ? [button(t.onLabel, t.on)] : []),
    button(t.missedLabel, t.missed),
    // `anytime`: it names its run, so it stays right when the conversation has moved on.
    ...(run.outcome === "improved" ? [button(t.undo, t.undo + t.which(run), " anytime")] : []),
  ];
  return [lines.join("\n\n"), evolutionBlock(run), ...buttons].join("\n\n");
}

const answerOf = (run, step) => readText(path.join(frozenDir(run, step), "answer.md")).trim();

/** The result for the last message; one the user has read already is not shown again. */
export const answerText = (run) =>
  run.best === "base" && run.told?.includes("result")
    ? TEXT[run.language].stands(run.delivered.files)
    : answerOf(run, run.best);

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
  const base = run.jobs?.find((j) => j.step === "base" && j.state === "done");
  const best = base
    ? `: ${visiblePath(path.join(base.dir, "answer.md"))}`
    : ": do the task yourself";
  return `Self-evolution run: it ended without a result: ${run.reason}. ${over} Tell the user this in one or two plain sentences, and give them the best answer there is${best}.`;
}
