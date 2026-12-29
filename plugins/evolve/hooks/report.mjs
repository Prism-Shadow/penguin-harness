// What the user reads of a run. Every figure comes from the sealed checks, first and final version
// marked in one sitting, so there is one scale from start to end.
import { readJson } from "./files.mjs";
import { passOf, placesOf } from "./run.mjs";
import { answerOf } from "./work.mjs";

const SHOWN = 3;
const titles = ({ tasks }, [open, close], and) =>
  tasks.map((t) => `${open}${t.title}${close}`).join(and);
const similarEn = (proof) =>
  `${proof.tasks.length > 1 ? "two similar tasks that test" : "a similar task that tests"} the same weak points, ${titles(proof, "“”", " and ")}`;
const similarZh = (proof) =>
  `${proof.tasks.length > 1 ? "两道" : "一道"}考同样弱点的类似任务${titles(proof, "「」", "和")}`;
const triesEn = ({ tasks }) => (tasks.length > 1 ? "eight" : "four");
const TEXT = {
  en: {
    first: "First version",
    second: "Better version",
    tried: "Second version",
    total: "Checks passed",
    good: (found, more) =>
      found.length === 0
        ? "Your first version is already good: somebody else's checks found nothing wrong."
        : `Your first version is already good. Somebody else's checks found only this:\n${found.join("\n")}${more ? `\n- And ${more} more of this kind.` : ""}`,
    correcting: "Only that is being corrected now.",
    harder:
      "The Agent now takes on a harder task of the same kind, to find out where it still fails.",
    better: (v) =>
      `**Your result went from ${v.from.points} to ${v.to.points} of 100.** Of ${v.to.of} checks that nobody who worked on it could see, the better version passes ${v.to.passed}, the first one ${v.from.passed}.`,
    lost: (n) => ` ${n} that the first one passed, it does not.`,
    second_go: " An earlier attempt was refused; new checks decided on this one.",
    onHarder: (title, v) =>
      `On the harder task “${title}” the Agent went from ${v.from.points} to ${v.to.points} of 100.`,
    placed: (files) => `It is in your Workspace: ${files.join(", ")}.`,
    beside: (files, folder) =>
      `You have changed files since, so it lies beside yours in \`${folder}/\`: ${files.join(", ")}.`,
    declined: "It was not put into your Workspace, because that was not allowed.",
    remains: (n) => `What it still gets wrong${n ? ` (and ${n} more)` : ""}:`,
    doubt: (r) =>
      `**The main figure or conclusion of what you have is in doubt.** It says: ${r.came}. Worked out anew: ${r.right}. Have it checked before you rely on it.`,
    unfinished: " A further attempt came to nothing.",
    why: "Why the first version lost points:",
    still: "What the first version gets wrong by these checks:",
    row: (r) => `- ${r.tried} Came out: ${r.came || "something else"}. Now right: ${r.right}`,
    fault: (r) => `- ${r.tried} Came out: ${r.came || "something else"}. Right: ${r.right}`,
    testing:
      "Whether the Agent has learned something from it is now tried on a similar task that tests the same weak points.",
    stays: (n) => `The Agent stays at version ${n}`,
    ends: {
      upgraded: (r, p) =>
        `**The Agent is now at version ${r.agent.to}** (before: ${r.agent.from}). On ${similarEn(p.proof)}, ${triesEn(p.proof)} tries with what it learned reached ${p.proof.to} of 100 on average, ${triesEn(p.proof)} without it ${p.proof.from}. It is kept as the Skill \`${r.lesson.name}\`${p.program ? ", with the program and some of the checks" : ""}; you can delete it in the Agent's settings. New conversations use it at once.`,
      lesson: (r, p) =>
        `on ${similarEn(p.proof)}, what it learned did not clearly help (${p.proof.from} to ${p.proof.to} of 100 on average, ${triesEn(p.proof)} tries each).`,
      "no lesson": () => "nothing was written down that would help with other tasks.",
      limit: () => "there was no time left to try what it learned on a similar task.",
      changed: () => "its Skills or its version were changed meanwhile.",
      declined: () => "the change to its Skills was not allowed.",
      good: (r, p) =>
        p.kind === "harder"
          ? `it did the harder task “${p.title}” well, too.`
          : "there was nothing to learn here.",
    },
    same: "The first version stays. The work on it found nothing to change.",
    noGain: (v, twice) =>
      `The first version stays. ${twice ? "Two attempts at a better one were refused. The last" : "A second one"} passed ${v.to.passed} of ${v.to.of} hidden checks, the first version ${v.from.passed}${v.wrongKey ? ", but its main figure or conclusion is wrong, so it was not handed over" : ": that is no clear gain"}.`,
    early: "Self-evolution ended early",
    failed: {
      limit: "it reached its limit of time or Tokens",
      taken: "another conversation took over the Agent",
      model: "the model did not answer (its connection, key or credit)",
      lost: "a subagent did not hand in work that can be used",
    },
    keeps: "What you have stays as it is.",
    undo: "Undo this upgrade",
    undone: (d) => `Undone: the Agent is back at version ${d.to}.`,
    left: (files) =>
      ` You have edited these files since, so they were left alone: ${files.join(", ")}.`,
    notUndone: (why) => `Nothing was undone: ${why}.`,
    end: ". ",
    because: ": ",
  },
  zh: {
    first: "初版",
    second: "更好的版本",
    tried: "第二版",
    total: "通过的检查",
    good: (found, more) =>
      found.length === 0
        ? "你的初版已经很好：别人出的检查题没有发现错误。"
        : `你的初版已经很好，别人出的检查题只发现了这些：\n${found.join("\n")}${more ? `\n- 还有 ${more} 处类似的错误。` : ""}`,
    correcting: "现在只改正这些。",
    harder: "接下来 Agent 会去做一道更难的同类任务，看看自己还有哪里不行。",
    better: (v) =>
      `**你的结果从 ${v.from.points} 分提高到 ${v.to.points} 分（满分 100）。**改进的一方看不到的 ${v.to.of} 道检查题里，更好的版本通过 ${v.to.passed} 道，初版通过 ${v.from.passed} 道。`,
    lost: (n) => `有 ${n} 道初版通过了，它没有通过。`,
    second_go: "在它之前的一次尝试没有通过，这一次由新的检查题决定。",
    onHarder: (title, v) =>
      `在更难的任务「${title}」上，Agent 从 ${v.from.points} 分提高到 ${v.to.points} 分（满分 100）。`,
    placed: (files) => `已放进你的 Workspace：${files.join("、")}。`,
    beside: (files, folder) =>
      `你后来改过文件，所以它放在旁边的 \`${folder}/\` 里：${files.join("、")}。`,
    declined: "没有放进你的 Workspace，因为这一步没有获得允许。",
    remains: (n) => `它还有这些错${n ? `（另外还有 ${n} 处）` : ""}：`,
    doubt: (r) =>
      `**你手上这份结果的主要数字或结论有疑问。**它写的是：${r.came}。重新核算的结果是：${r.right}。请先核实，再据此做决定。`,
    unfinished: "之后又试了一次，也没有结果。",
    why: "初版为什么丢分：",
    still: "按这些检查题，初版还有这些错：",
    row: (r) => `- ${r.tried} 当时的结果：${r.came || "不对"}。现在是对的：${r.right}`,
    fault: (r) => `- ${r.tried} 当时的结果：${r.came || "不对"}。正确的是：${r.right}`,
    testing: "Agent 有没有从中学到东西，正在一道考同样弱点的类似任务上试。",
    stays: (n) => `Agent 保持版本 ${n}`,
    ends: {
      upgraded: (r, p) =>
        `**Agent 升级到版本 ${r.agent.to}**（之前是 ${r.agent.from}）。在${similarZh(p.proof)}上，带着学到的经验做 ${4 * p.proof.tasks.length} 遍，平均 ${p.proof.to} 分；不带经验做 ${4 * p.proof.tasks.length} 遍，平均 ${p.proof.from} 分（满分 100）。经验保存为 Skill \`${r.lesson.name}\`${p.program ? "，里面有这个程序和一部分检查题" : ""}，可以在 Agent 设置里删除。新对话现在就会用到。`,
      lesson: (r, p) =>
        `在${similarZh(p.proof)}上，学到的经验没有明显帮助（各做 ${4 * p.proof.tasks.length} 遍，平均分从 ${p.proof.from} 到 ${p.proof.to}，满分 100）。`,
      "no lesson": () => "这次没有写下对其他任务有用的经验。",
      limit: () => "剩下的时间不够在类似的任务上验证学到的经验。",
      changed: () => "它的 Skill 或版本在这期间被改动过。",
      declined: () => "修改 Skill 没有获得允许。",
      good: (r, p) =>
        p.kind === "harder" ? `更难的任务「${p.title}」它也做得很好。` : "这里没有需要学的东西。",
    },
    same: "保留初版。改进的过程中没有发现需要改的地方。",
    noGain: (v, twice) =>
      `保留初版。${twice ? "两次改进都没有通过，最后一次" : "第二版"}通过了 ${v.to.of} 道保密检查题中的 ${v.to.passed} 道，初版通过 ${v.from.passed} 道，${v.wrongKey ? "但它的主要数字或结论是错的，所以没有交给你" : "算不上明确的提高"}。`,
    early: "自进化提前结束了",
    failed: {
      limit: "达到了时间或 Token 的上限",
      taken: "另一个对话接管了这个 Agent",
      model: "模型没有应答（网络、密钥或余额的问题）",
      lost: "有一个子智能体没有交回可用的结果",
    },
    keeps: "你已有的结果不变。",
    undo: "撤销这次升级",
    undone: (d) => `已撤销：Agent 回到版本 ${d.to}。`,
    left: (files) => `这些文件你后来改过，所以没有动：${files.join("、")}。`,
    notUndone: (why) => `没有撤销：${why}。`,
    end: "。",
    because: "：",
  },
};

/** Which upgrade a message asks to take back: its run, "" when it names none, undefined for others. */
export function undoIn(prompt) {
  if (!Object.values(TEXT).some((t) => prompt.trim().startsWith(t.undo))) return undefined;
  return /\d{8}-\d{6}-[0-9a-f]{8}/.exec(prompt)?.[0] ?? "";
}

/** A check as the user reads it: what was tried is a sentence, the rest goes into one of ours. */
const told = ({ tried, right }, came = "") => {
  const bare = (text) => text.trim().replace(/[.。;；]+$/u, "");
  const end = /[?？!！]$/u.test(tried.trim()) ? "" : /\p{Script=Han}/u.test(tried) ? "。" : ".";
  return { tried: bare(tried) + end, right: bare(right), came: bare(came) };
};

/** The first version's faults the better one is rid of, those of the task itself before the form. */
const wonRows = (v) =>
  keyFirst(v.rows.filter((r) => v.won.includes(r.n))).map((r) =>
    told(r.key ? { ...r, right: r.final.came } : r, r.first.came),
  );
/** What the better version still gets wrong, what the first one had right before the rest. */
function remains(v, t) {
  const rows = v.rows
    .filter((r) => !r.void && !r.final.right)
    .sort((a, b) => v.lost.includes(b.n) - v.lost.includes(a.n));
  if (rows.length === 0) return "";
  const shown = rows.slice(0, SHOWN).map((r) => t.fault(told(r, r.final.came)));
  return [t.remains(rows.length - shown.length), ...shown].join("\n");
}
/** That the main figure of the version he keeps is wrong by those who worked it out anew. */
function doubt(v, t) {
  const row = v.rows.find((r) => r.key && !r.void && !r.first.right);
  return row ? t.doubt(told(row, row.first.came)) : "";
}
/** Without the main figure: which one is right is known only where a version has it. */
const faultsOf = (v) =>
  keyFirst(v.rows.filter((r) => !r.void && !r.key && !r.first.right)).map((r) =>
    told(r, r.first.came),
  );
const keyFirst = (rows) => [...rows].sort((a, b) => !!b.key - !!a.key).slice(0, SHOWN);

/** The card. `scores` is left out where a message before it has shown them. */
function card(run, p, t, { scores, done }) {
  const v = p.verdict;
  const better = v.gain;
  const names = [t.first, better ? t.second : t.tried];
  const props = {
    phase: done ? "done" : "verify",
    outcome: done ? (run.outcome === "kept" && !better ? "rolled_back" : run.outcome) : undefined,
    agent: run.agent ?? { from: run.baseline_version, to: run.baseline_version },
    versions: names,
    best: better ? names[1] : names[0],
    ...(p.kind === "harder" ? { task: p.title } : {}),
    ...(scores
      ? {
          scores: [{ name: t.total, values: [v.from.points, v.to.points], max: 100, total: true }],
          trials: { passed: [v.from.passed, v.to.passed], total: v.to.of },
        }
      : {}),
    ...(p.proof && done
      ? {
          check: {
            name: p.proof.tasks.map((task) => task.title).join(" · "),
            from: p.proof.from,
            to: p.proof.to,
            max: 100,
            kind: "sibling",
          },
        }
      : {}),
    lesson: done ? run.lesson : undefined,
  };
  const attrs = Object.entries(props).flatMap(([name, value]) => {
    if (value === undefined) return [];
    return [
      `  ${name}=${typeof value === "string" ? JSON.stringify(value) : `{${JSON.stringify(value)}}`}`,
    ];
  });
  return ["<Evolution", ...attrs, "/>"].join("\n");
}

function betterText(run, p, t) {
  const v = p.verdict;
  const at = placesOf(run, p);
  const { files = [], folder, declined } = p.delivered ?? {};
  const words = answerOf(at.final);
  const where = declined
    ? t.declined
    : folder
      ? t.beside(files, folder)
      : files.length
        ? t.placed(files)
        : "";
  return [
    `${t.better(v)}${v.lost.length ? t.lost(v.lost.length) : ""}${p.refused ? t.second_go : ""}${where ? ` ${where}` : ""}`,
    words === answerOf(at.first) ? "" : words,
    [t.why, ...wonRows(v).map(t.row)].join("\n"),
    remains(v, t),
  ];
}

function endText(run, t) {
  const p = passOf(run);
  if (run.status === "failed") {
    const why = t.failed[run.reason.split(":")[0]] ?? t.failed.lost;
    const untold = p.verdict?.gain && p.kind === "own" && !run.told?.includes("better");
    return [
      ...(untold ? betterText(run, p, t) : []),
      `${t.early}${t.because}${why}${t.end}${untold ? "" : `${t.keeps} `}${t.stays(run.baseline_version)}${t.end}`,
    ];
  }
  const v = p.verdict;
  const told = run.told?.includes("better");
  const first = [];
  if (v && p.kind === "harder")
    first.push(v.gain ? t.onHarder(p.title, v) : t.noGain(v, p.refused));
  else if (v?.gain && !told) first.push(...betterText(run, p, t));
  else if (v && !v.gain)
    first.push(
      doubt(v, t),
      `${t.noGain(v, p.refused)}${p.cut ? t.unfinished : ""}`,
      faultsOf(v).length ? [t.still, ...faultsOf(v).map(t.fault)].join("\n") : "",
    );
  else if (run.reason === "same") first.push(t.same);
  const why = t.ends[run.reason]?.(run, p);
  const stays = t.stays(run.baseline_version);
  first.push(run.outcome === "improved" ? why : `${stays}${why ? `${t.because}${why}` : t.end}`);
  if (v) first.push(card(run, p, t, { scores: !run.told?.includes("better"), done: true }));
  if (run.agent)
    first.push(
      `<Button label={${JSON.stringify({ en: TEXT.en.undo, zh: TEXT.zh.undo })}} send=${JSON.stringify(`${t.undo} (v${run.agent.from} → v${run.agent.to}, ${run.run})`)} anytime />`,
    );
  return first;
}

/** One message to the user. */
function tellText(run, what) {
  const t = TEXT[run.language];
  const p = what === "good" ? run.passes[0] : passOf(run);
  const parts = {
    better: () => [...betterText(run, p, t), t.testing, card(run, p, t, { scores: true })],
    end: () => endText(run, t),
  };
  if (what !== "good") return parts[what]().filter(Boolean).join("\n\n");
  const { checks, marks, cases } = readJson(placesOf(run, p).open);
  const found = [
    ...checks.flatMap((c, i) =>
      marks[i].void || marks[i].right.first ? [] : [told(c, marks[i].came.first)],
    ),
    ...cases.filter((c) => !c.first).map((c) => told(c, c.came)),
  ].map(t.fault);
  return [
    t.good(found.slice(0, SHOWN), Math.max(0, found.length - SHOWN)),
    p.program ? t.harder : found.length ? t.correcting : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Everything the user has not been told yet, as one message. */
export function takeNews(run) {
  const text = run.tell.map((what) => tellText(run, what)).join("\n\n");
  run.told = [...(run.told ?? []), ...run.tell];
  run.telling = run.tell;
  run.tell = [];
  return text;
}
/** The model failed before the message was out: the user has not been told. */
export function untell(run) {
  const news = run.telling ?? [];
  run.told = (run.told ?? []).filter((what) => !news.includes(what));
  run.tell = [...new Set([...news, ...run.tell])];
  delete run.telling;
}

/** What became of an undo; its reasons are in English, for the main Agent to put into his words. */
export const undoneText = (done, language = "en") => {
  const t = TEXT[language];
  if (done.refused) return t.notUndone(done.refused);
  return `${t.undone(done)}${done.kept.length ? t.left(done.kept) : ""}`;
};
