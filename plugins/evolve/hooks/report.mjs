// What the user reads of a run. Every figure comes from the sealed checks, first and final version
// marked in one sitting, so there is one scale from start to end.
import { placesOf, passOf } from "./run.mjs";
import { answerOf } from "./work.mjs";

const SHOWN = 3;
/** A little more than the longest measured run took from the user's message to the last word: 5 to 22. */
const ABOUT_MINUTES = 25;
const TEXT = {
  en: {
    opening: `You get a first version now. After that a better one is worked on in the background, for up to about ${ABOUT_MINUTES} minutes; this uses noticeably more of your model quota than a normal answer. You can go on writing meanwhile.`,
    first: "First version",
    second: "Better version",
    tried: "Second version",
    total: "Hidden checks passed, in %",
    checked:
      "Somebody else has just looked through this result for mistakes and found none. That was one quick check and is no proof.",
    unchecked: "The quick check of this result did not come to an end.",
    better: (v) =>
      `**The better version passes ${v.to.passed} of ${v.to.of} hidden checks, the first one ${v.from.passed}.** Two others wrote them from your message alone; what they do not ask, nobody has checked.`,
    lost: (n) => ` ${n} that the first one passed, it does not.`,
    placed: (files) => `It is in your Workspace: ${files.join(", ")}.`,
    beside: (files, folder) =>
      `You have changed files since, so it lies beside yours in \`${folder}/\`: ${files.join(", ")}.`,
    declined: "It was not put into your Workspace, because that was not allowed.",
    remains: (n) => `What it still gets wrong${n ? ` (and ${n} more)` : ""}:`,
    good: (v) =>
      `**Your first version is good: it passes ${v.from.passed} of ${v.from.of} hidden checks,** and another try to better it did no better (${v.to.passed}). Two others wrote the checks from your message alone; what they do not ask, nobody has checked.`,
    noGain: (v) =>
      `The first version stays. A second one passed ${v.to.passed} of ${v.to.of} hidden checks, the first version ${v.from.passed}${v.wishLost ? "; it lost something you had asked for, so it was not handed over" : ": that is no gain"}.`,
    thrown: ({ left, of }) =>
      `The first version stays. Whether a second one is better could not be found out: whoever graded them threw out ${of - left} of the ${of} checks as mistaken.`,
    kept: "The first version stays.",
    why: "Why the first version lost points:",
    still: (n) =>
      `Checks found these mistakes in the first version${n ? ` (and ${n} more)` : ""}; whoever marked them can be wrong himself:`,
    row: (r) => `- ${r.tried} Came out: ${r.came || "something else"}. Now right: ${r.right}`,
    fault: (r) => `- ${r.tried} Came out: ${r.came || "something else"}. Right: ${r.right}`,
    testing:
      "Whether the Agent has learned something from it is now tried on a similar task that tests the same weak points.",
    stays: (n) => `The Agent stays at version ${n}`,
    ends: {
      upgraded: (r, p) =>
        `**The Agent is now at version ${r.agent.to}** (before: ${r.agent.from}). On a similar task that tests the same weak points, “${p.proof.title}”, four tries with what it learned passed ${p.proof.to}% of that task's checks on average, four without it ${p.proof.from}%. It is kept as the Skill \`${r.lesson.name}\`${p.program ? ", with the program and some of the checks" : ""}; you can delete it in the Agent's settings. New conversations use it at once.`,
      lesson: (r, p) =>
        `on a similar task that tests the same weak points, “${p.proof.title}”, what it learned did not clearly help (four tries without it passed ${p.proof.from}% of that task's checks on average, four with it ${p.proof.to}%).`,
      "no lesson": () => "nothing was written down that would help with other tasks.",
      limit: () => "there was no time left to try what it learned on a similar task.",
      changed: () => "its Skills or its version were changed meanwhile.",
      declined: () => "the change to its Skills was not allowed.",
    },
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
    opening: `现在先给你一个初版。之后会在后台继续做更好的版本，最多大约 ${ABOUT_MINUTES} 分钟，用掉的模型额度明显多于一次普通回答。这期间你可以照常继续对话。`,
    first: "初版",
    second: "更好的版本",
    tried: "第二版",
    total: "保密检查题通过率（%）",
    checked:
      "刚才另有一方把这份结果查了一遍，专门找错，没有找到。这只是快速复核一遍，不能保证没有错。",
    unchecked: "对这份结果的快速复核没有做完。",
    better: (v) =>
      `**保密检查题共 ${v.to.of} 道，更好的版本通过 ${v.to.passed} 道，初版通过 ${v.from.passed} 道。**题目由另外两方只看你的那条消息出的；没有问到的地方，没有人检查过。`,
    lost: (n) => `有 ${n} 道初版通过了，它没有通过。`,
    placed: (files) => `已放进你的 Workspace：${files.join("、")}。`,
    beside: (files, folder) =>
      `你后来改过文件，所以它放在旁边的 \`${folder}/\` 里：${files.join("、")}。`,
    declined: "没有放进你的 Workspace，因为这一步没有获得允许。",
    remains: (n) => `它还有这些错${n ? `（另外还有 ${n} 处）` : ""}：`,
    good: (v) =>
      `**你的初版很好：保密检查题共 ${v.from.of} 道，它通过 ${v.from.passed} 道。**又试着改进了一版，没有更好（通过 ${v.to.passed} 道）。题目由另外两方只看你的那条消息出的；没有问到的地方，没有人检查过。`,
    noGain: (v) =>
      `保留初版。保密检查题共 ${v.to.of} 道，第二版通过 ${v.to.passed} 道，初版通过 ${v.from.passed} 道，${v.wishLost ? "但第二版丢掉了你提出的一项要求，所以没有交给你" : "没有提高"}。`,
    thrown: ({ left, of }) =>
      `保留初版。第二版是不是更好，没能查清：评分的一方认为 ${of} 道检查题里有 ${of - left} 道本身出错了。`,
    kept: "保留初版。",
    why: "初版为什么丢分：",
    still: (n) =>
      `检查发现初版有这些错${n ? `（另外还有 ${n} 处）` : ""}，但检查的一方也可能弄错：`,
    row: (r) => `- ${r.tried} 当时的结果：${r.came || "不对"}。现在是对的：${r.right}`,
    fault: (r) => `- ${r.tried} 当时的结果：${r.came || "不对"}。正确的是：${r.right}`,
    testing: "Agent 有没有从中学到东西，正在一道考同样弱点的类似任务上试。",
    stays: (n) => `Agent 保持版本 ${n}`,
    ends: {
      upgraded: (r, p) =>
        `**Agent 升级到版本 ${r.agent.to}**（之前是 ${r.agent.from}）。在一道考同样弱点的类似任务「${p.proof.title}」上，带着学到的经验做 4 遍，平均通过那道任务 ${p.proof.to}% 的检查题；不带经验做 4 遍，平均通过 ${p.proof.from}%。经验保存为 Skill \`${r.lesson.name}\`${p.program ? "，里面有这个程序和一部分检查题" : ""}，可以在 Agent 设置里删除。新对话现在就会用到。`,
      lesson: (r, p) =>
        `在一道考同样弱点的类似任务「${p.proof.title}」上，学到的经验没有明显帮助（各做 4 遍，不带经验平均通过 ${p.proof.from}% 的检查题，带着经验 ${p.proof.to}%）。`,
      "no lesson": () => "这次没有写下对其他任务有用的经验。",
      limit: () => "剩下的时间不够在类似的任务上验证学到的经验。",
      changed: () => "它的 Skill 或版本在这期间被改动过。",
      declined: () => "修改 Skill 没有获得允许。",
    },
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

/** What he is told before anything else: what comes when, and what it costs him. */
export const openingText = (language) => TEXT[language].opening;

/** Which upgrade a message asks to take back: its run, "" when it names none, undefined for others. */
export function undoIn(prompt) {
  if (!Object.values(TEXT).some((t) => prompt.trim().startsWith(t.undo))) return undefined;
  return /\d{8}-\d{6}-[0-9a-f]{8}/.exec(prompt)?.[0] ?? "";
}

/**
 * The app takes a card for genuine when it came from here. So nothing that somebody else wrote may
 * bring one along: its opening bracket is another character then.
 */
export const withoutCard = (text) => text.replace(/<(?=[\s/]*Evolution)/gi, "‹");

/** A check as the user reads it: what was tried is a sentence, the rest goes into one of ours. */
const told = ({ tried, right }, came = "") => {
  const bare = (text) => text.trim().replace(/[.。;；]+$/u, "");
  const end = /[?？!！]$/u.test(tried.trim()) ? "" : /\p{Script=Han}/u.test(tried) ? "。" : ".";
  return { tried: bare(tried) + end, right: bare(right), came: bare(came) };
};
/** A few of the rows with their headline, or "" when there is none; `whose` came out wrong. */
function listOf(rows, whose, line, head) {
  if (rows.length === 0) return "";
  const shown = rows.slice(0, SHOWN).map((r) => line(told(r, r[whose].came)));
  return [head(rows.length - shown.length), ...shown].join("\n");
}
const wrongIn = (v, whose) => v.rows.filter((r) => !r.void && !r[whose].right);

/** A part of a message that has to arrive; a main Agent likes to leave the end of one out. */
const must = (text) => ({ must: text.trimEnd() });

/** The card. `scores` is left out where a message before it has shown them. */
function card(run, p, t, { scores, done }) {
  const v = p.verdict;
  const names = [t.first, v.gain ? t.second : t.tried];
  const proof = done && p.proof;
  const props = {
    phase: done ? "done" : "verify",
    outcome: done ? (run.outcome === "kept" ? "rolled_back" : run.outcome) : undefined,
    agent: run.agent ?? { from: run.baseline_version, to: run.baseline_version },
    versions: names,
    best: v.gain ? names[1] : names[0],
    ...(scores
      ? {
          scores: [{ name: t.total, values: [v.from.points, v.to.points], max: 100, total: true }],
          trials: { passed: [v.from.passed, v.to.passed], total: v.to.of },
        }
      : {}),
    check: proof
      ? { name: proof.title, from: proof.from, to: proof.to, max: 100, kind: "sibling" }
      : undefined,
    lesson: done ? run.lesson : undefined,
  };
  const attrs = Object.entries(props).flatMap(([name, value]) => {
    if (value === undefined) return [];
    const json = withoutCard(JSON.stringify(value));
    return [`  ${name}=${typeof value === "string" ? json : `{${json}}`}`];
  });
  return ["<Evolution", ...attrs, "/>"].join("\n");
}

function betterText(run, p, t) {
  const v = p.verdict;
  const at = placesOf(run, p);
  const { files = [], folder, declined } = p.delivered ?? {};
  const words = answerOf(at.final);
  const placed = folder ? t.beside(files, folder) : files.length ? t.placed(files) : "";
  const where = declined ? t.declined : placed;
  const won = v.rows.filter((r) => v.won.includes(r.n));
  // What the first one had right comes before the rest.
  const left = wrongIn(v, "final").sort((a, b) => v.lost.includes(b.n) - v.lost.includes(a.n));
  return [
    `${t.better(v)}${v.lost.length ? t.lost(v.lost.length) : ""}${where && run.language !== "zh" ? " " : ""}${where}`,
    words === answerOf(at.first) ? "" : words,
    listOf(won, "first", t.row, () => t.why),
    listOf(left, "final", t.fault, t.remains),
  ];
}

/** That the first version stays, and why. */
function keptText(run, v, t) {
  if (!v) return [t.kept];
  if (v.thrown) return [t.thrown(v.thrown)];
  const head = run.reason === "good" ? t.good : t.noGain;
  return [head(v), listOf(wrongIn(v, "first"), "first", t.fault, t.still)];
}

/** Whether there is a score to show. */
const hasScore = ({ verdict }) => Boolean(verdict) && !verdict.thrown;

/** Whether the news holds a card. A main Agent who hears of a card where there is none makes one up. */
export function tellsCard(run) {
  // An upgrade that is still to be carried out ends a run well, even one the model had failed.
  const well = run.status !== "failed" || run.pending === "upgrade";
  return run.tell.includes("better") || (run.tell.includes("end") && well && hasScore(passOf(run)));
}

function endText(run, t) {
  const p = passOf(run);
  const v = p.verdict;
  const told = run.told?.includes("better");
  if (p.kind === "check") {
    if (run.reason === "mistakes") return [];
    return [must(run.reason === "checked" ? t.checked : t.unchecked)];
  }
  const stays = t.stays(run.baseline_version);
  if (run.status === "failed") {
    const why = t.failed[run.reason.split(":")[0]] ?? t.failed.lost;
    const untold = v?.gain && !told;
    return [
      ...(untold ? betterText(run, p, t) : []),
      must(`${t.early}${t.because}${why}${t.end}${untold ? "" : `${t.keeps} `}${stays}${t.end}`),
    ];
  }
  const parts = v?.gain ? (told ? [] : betterText(run, p, t)) : keptText(run, v, t);
  const why = t.ends[run.reason]?.(run, p);
  parts.push(must(run.outcome === "improved" ? why : stays + (why ? t.because + why : t.end)));
  if (hasScore(p)) parts.push(must(card(run, p, t, { scores: !told, done: true })));
  if (run.agent) {
    const label = JSON.stringify({ en: TEXT.en.undo, zh: TEXT.zh.undo });
    const send = `${t.undo} (v${run.agent.from} → v${run.agent.to}, ${run.run})`;
    parts.push(must(`<Button label={${label}} send=${JSON.stringify(send)} anytime />`));
  }
  return parts;
}

function tellText(run, what) {
  const t = TEXT[run.language];
  const p = passOf(run);
  if (what === "end") return endText(run, t);
  return [...betterText(run, p, t), t.testing, must(card(run, p, t, { scores: true }))];
}

/** Everything the user has not been told yet, as one message. */
export function takeNews(run) {
  const own = (text) => (text.startsWith("<Evolution\n") ? text : withoutCard(text));
  const parts = run.tell
    .flatMap((what) => tellText(run, what))
    .filter(Boolean)
    .map((part) => (part.must ? must(own(part.must)) : withoutCard(part)));
  run.must = parts.flatMap((part) => part.must ?? []);
  run.told = [...(run.told ?? []), ...run.tell];
  run.telling = run.tell;
  run.tell = [];
  return parts.map((part) => part.must ?? part).join("\n\n");
}
/** What has to reach the user and is not in the message that went out: the card, the version. */
export function leftOut(run, said) {
  const bare = (text) => text.replace(/\s+/g, "");
  return (run.must ?? []).filter((part) => !bare(said).includes(bare(part)));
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
