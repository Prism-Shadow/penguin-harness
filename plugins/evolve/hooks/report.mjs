// What the user reads of a run. Every figure comes from the sealed checks, first and final version
// marked in one sitting, so there is one scale from start to end.
import path from "node:path";
import { tally } from "./exam.mjs";
import { readJson, visiblePath } from "./files.mjs";
import { passOf, placesOf } from "./run.mjs";
import { answerOf, filesOf } from "./work.mjs";

const SHOWN = 3;
const TEXT = {
  en: {
    first: "First version",
    second: "Better version",
    tried: "Second version",
    theFirst: "The first version",
    theSecond: "The second version",
    total: "Checks of this exam passed, in %",
    good: (v, found, more) =>
      `Your first version is good already: it passes ${v.passed} of ${v.of} checks somebody else wrote from your message alone.${found.length ? ` This was found all the same:\n${found.join("\n")}` : ""}${more ? `\n- And ${more} more of this kind.` : ""}`,
    harder:
      "The Agent now takes on a harder task of the same kind, to find out where it still fails.",
    better: (v) =>
      `**The better version passes ${v.to.passed} of the ${v.to.of} checks of a hidden exam, the first one ${v.from.passed}.** Somebody wrote them from your message alone; what they do not ask, nobody has checked.`,
    /** The same with the main figure in dispute: what was counted, and no praise. */
    counted: (v) =>
      `The second version passes ${v.to.passed} of the ${v.to.of} checks of a hidden exam, the first one ${v.from.passed}. Somebody wrote them from your message alone; what they do not ask, nobody has checked.`,
    lost: (n) => ` ${n} that the first one passed, it does not.`,
    onHarder: (title, v) =>
      `On the harder task “${title}” the Agent went from ${v.from.passed} to ${v.to.passed} of the ${v.to.of} checks of a hidden exam.`,
    placed: (files) => `It is in your Workspace: ${files.join(", ")}.`,
    beside: (files, folder) =>
      `You have changed files since, so it lies beside yours in \`${folder}/\`: ${files.join(", ")}.`,
    /** It goes with the Session's scratchpad, so it is there as long as the conversation is. */
    back: (folder) =>
      ` It took the place of the first version, which is kept in \`${folder}\`: ask for it and you get it back.`,
    declined: "It was not put into your Workspace, because that was not allowed.",
    remains: (n) => `What it still gets wrong${n ? ` (and ${n} more)` : ""}:`,
    dispute: (d) =>
      `**The main figure or conclusion is in dispute${d.point ? `: ${d.point}` : ""}.** ${d.name} says ${d.mine}; of ${d.of} others who worked it out, ${d.others} came to another: ${d.says.join("; ")}. Nobody here can say for certain who is right, so check this point before you rely on it.${d.exam ? " The score of the hidden exam does not decide this: whoever wrote it had to settle on one answer himself." : ""}`,
    thrown: ({ left, of }) =>
      `Whether your result is right could not be found out: whoever graded it threw out ${of - left} of the ${of} checks of an exam as mistaken, and that is too many to trust either of the two.`,
    why: "Why the first version lost points:",
    still: (n) =>
      `Checks found these faults in the first version${n ? ` (and ${n} more)` : ""}; whoever marked them can be wrong himself:`,
    row: (r) => `- ${r.tried} Came out: ${r.came || "something else"}. Now right: ${r.right}`,
    fault: (r) => `- ${r.tried} Came out: ${r.came || "something else"}. Right: ${r.right}`,
    /** The same where it is a finding and may be wrong itself. */
    byCheck: (r) =>
      `- ${r.tried} Came out: ${r.came || "something else"}. By the check: ${r.right}`,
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
      dispute: (r, p) =>
        p.kind === "harder"
          ? p.verdict.thrown
            ? `the exam of the harder task “${p.title}” was in dispute.`
            : `on the harder task “${p.title}” not everybody who worked out the main figure came to the same.`
          : p.verdict.gain
            ? "nothing is learned from a result that is in dispute."
            : "",
      good: (r, p) =>
        p.kind === "harder"
          ? `it did the harder task “${p.title}” well, too.`
          : "there was nothing to learn here.",
    },
    kept: "The first version stays.",
    same: "The first version stays. The work on it found nothing to change.",
    noGain: (v) =>
      `The first version stays. A second one passed ${v.to.passed} of the ${v.to.of} checks of a hidden exam, the first version ${v.from.passed}${v.broken ? "; everybody who worked it out agrees with the first version's main figure or conclusion and not with the second one's, so it was not handed over" : v.wishLost ? "; it lost something you had asked for, so it was not handed over" : ": that is no gain"}.`,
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
    theFirst: "初版",
    theSecond: "第二版",
    total: "这份检查题的通过率（%）",
    good: (v, found, more) =>
      `你的初版已经很好：别人只看你的那条消息出了 ${v.of} 道检查题，它通过了 ${v.passed} 道。${found.length ? `另外还发现了这些：\n${found.join("\n")}` : ""}${more ? `\n- 还有 ${more} 处类似的错误。` : ""}`,
    harder: "接下来 Agent 会去做一道更难的同类任务，看看自己还有哪里不行。",
    better: (v) =>
      `**一份保密检查题共 ${v.to.of} 道，更好的版本通过 ${v.to.passed} 道，初版通过 ${v.from.passed} 道。**出题的人只看过你的那条消息；题目没有问到的地方，没有人检查过。`,
    counted: (v) =>
      `一份保密检查题共 ${v.to.of} 道，第二版通过 ${v.to.passed} 道，初版通过 ${v.from.passed} 道。出题的人只看过你的那条消息；题目没有问到的地方，没有人检查过。`,
    lost: (n) => `有 ${n} 道初版通过了，它没有通过。`,
    onHarder: (title, v) =>
      `在更难的任务「${title}」上，一份保密检查题共 ${v.to.of} 道，Agent 从通过 ${v.from.passed} 道提高到 ${v.to.passed} 道。`,
    placed: (files) => `已放进你的 Workspace：${files.join("、")}。`,
    beside: (files, folder) =>
      `你后来改过文件，所以它放在旁边的 \`${folder}/\` 里：${files.join("、")}。`,
    back: (folder) => `它替换了初版；初版还保存在 \`${folder}\`，想要回来说一声就行。`,
    declined: "没有放进你的 Workspace，因为这一步没有获得允许。",
    remains: (n) => `它还有这些错${n ? `（另外还有 ${n} 处）` : ""}：`,
    dispute: (d) =>
      `**主要数字或结论有争议${d.point ? `：${d.point}` : ""}。**${d.name}写的是：${d.mine}；另有 ${d.of} 方核算过，其中 ${d.others} 方得出的不一样：${d.says.join("；")}。这里没有人能断定谁对，请先核实这一点，再据此做决定。${d.exam ? "保密检查题的分数不能说明谁对：出题的人自己也只能认定其中一种答案。" : ""}`,
    thrown: ({ left, of }) =>
      `没能查清你的结果对不对：评分的一方认为一份 ${of} 道的检查题里有 ${of - left} 道出错了，数量太多，两边都不能轻信。`,
    why: "初版为什么丢分：",
    still: (n) => `检查发现初版有这些错${n ? `（另外还有 ${n} 处）` : ""}，但检查的人也可能弄错：`,
    row: (r) => `- ${r.tried} 当时的结果：${r.came || "不对"}。现在是对的：${r.right}`,
    fault: (r) => `- ${r.tried} 当时的结果：${r.came || "不对"}。正确的是：${r.right}`,
    byCheck: (r) => `- ${r.tried} 当时的结果：${r.came || "不对"}。检查给出的答案：${r.right}`,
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
      dispute: (r, p) =>
        p.kind === "harder"
          ? p.verdict.thrown
            ? `更难的任务「${p.title}」的检查题本身有争议。`
            : `在更难的任务「${p.title}」上，各方算出的主要数字不一致。`
          : p.verdict.gain
            ? "结果有争议，不从中学经验。"
            : "",
      good: (r, p) =>
        p.kind === "harder" ? `更难的任务「${p.title}」它也做得很好。` : "这里没有需要学的东西。",
    },
    kept: "保留初版。",
    same: "保留初版。改进的过程中没有发现需要改的地方。",
    noGain: (v) =>
      `保留初版。第二版通过了一份 ${v.to.of} 道的保密检查题中的 ${v.to.passed} 道，初版通过 ${v.from.passed} 道，${v.broken ? "但核算过的各方得出的主要数字或结论都和初版一致，和第二版不同，所以没有交给你" : v.wishLost ? "但它丢掉了你提出的一项要求，所以没有交给你" : "没有提高"}。`,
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
  keyFirst(v.rows.filter((r) => v.won.includes(r.n))).map((r) => told(r, r.first.came));
/** What the better version still gets wrong, what the first one had right before the rest. */
function remains(v, t, line) {
  const rows = v.rows
    .filter((r) => !r.void && !r.final.right)
    .sort((a, b) => v.lost.includes(b.n) - v.lost.includes(a.n));
  if (rows.length === 0) return "";
  const shown = rows.slice(0, SHOWN).map((r) => line(told(r, r.final.came)));
  return [t.remains(rows.length - shown.length), ...shown].join("\n");
}
/** Without the main figure, which has a sentence of its own. */
const faultsOf = (v) =>
  v.rows.filter((r) => !r.void && !r.key && !r.first.right).map((r) => told(r, r.first.came));
const keyFirst = (rows) => [...rows].sort((a, b) => !!b.key - !!a.key).slice(0, SHOWN);

/** What the reader who settled the first version found wrong in it, what weighs most first. */
function settledFaults(run, p) {
  const { checks = [], marks, cases = [] } = readJson(placesOf(run, p).open) ?? {};
  if (!marks) return [];
  const failed = checks.flatMap((c, i) =>
    marks[i].void || marks[i].right.first ? [] : [told(c, marks[i].came.first)],
  );
  const wrong = cases.filter((c) => !c.first).map((c) => told(c, c.came));
  // The cases of a text are what everything else in it hangs on, those of a program any input.
  return p.program ? [...failed, ...wrong] : [...wrong, ...failed];
}

/** How much of the shorter of two faults stands in the other one, by words or pairs of characters. */
function alike(a, b) {
  const [x, y] = [a, b].map(({ tried, came }) => {
    const words = `${tried} ${came}`
      .toLowerCase()
      .replace(/(\d)[,，](?=\d{3})/g, "$1")
      .match(/[a-z]+|\d+(\.\d+)?|\p{Script=Han}+/gu);
    return new Set(
      (words ?? []).flatMap((w) =>
        /\p{Script=Han}./u.test(w) ? [...w].slice(1).map((c, i) => w[i] + c) : [w],
      ),
    );
  });
  return x.intersection(y).size / Math.max(1, Math.min(x.size, y.size));
}

/**
 * The faults of the first version that he keeps, by the hidden exam and by the reader. Two that are
 * mostly worded alike are one, and what was found most often comes first: how bad each is, nobody says.
 */
function faultsText(run, p, t) {
  const all = [
    ...(p.verdict && !p.verdict.thrown ? faultsOf(p.verdict) : []),
    ...settledFaults(run, p),
  ];
  const kinds = [];
  for (const fault of all) {
    const same = kinds.find((k) => alike(k.fault, fault) >= 0.5);
    if (same) same.times += 1;
    else kinds.push({ fault, times: 1 });
  }
  if (kinds.length === 0) return "";
  const shown = kinds.sort((a, b) => b.times - a.times).slice(0, SHOWN);
  return [t.still(kinds.length - shown.length), ...shown.map((k) => t.byCheck(k.fault))].join("\n");
}

/** A part of a message that has to arrive; a main Agent likes to leave the end of one out. */
const must = (text) => ({ must: text.trimEnd() });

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
            name: p.proof.title,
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

/** That others came to another main figure than the version the user is left with; empty if nobody. */
const disputeText = (p, t) =>
  p.dispute
    ? must(
        t.dispute({
          ...p.dispute,
          exam: p.verdict,
          name: p.verdict?.gain ? t.theSecond : t.theFirst,
        }),
      )
    : "";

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
        ? `${t.placed(files)}${p.dispute && filesOf(at.first).length > 0 ? t.back(visiblePath(path.join(at.first, "files"))) : ""}`
        : "";
  return [
    disputeText(p, t),
    `${(p.dispute ? t.counted : t.better)(v)}${v.lost.length ? t.lost(v.lost.length) : ""}${where ? `${run.language === "zh" ? "" : " "}${where}` : ""}`,
    words === answerOf(at.first) ? "" : words,
    [t.why, ...wonRows(v).map(p.dispute ? t.byCheck : t.row)].join("\n"),
    remains(v, t, p.dispute ? t.byCheck : t.fault),
  ];
}

/** That the first version stays, and why: a dispute before anything else. */
function keptText(run, p, t) {
  const v = p.verdict;
  const thrown = v ? v.thrown : p.kind === "own" && p.thrown;
  const doubt = [disputeText(p, t), thrown ? t.thrown(thrown) : ""];
  if (run.reason === "good") return [];
  const faults = p.kind === "own" ? faultsText(run, p, t) : "";
  if (!v || v.thrown)
    return [
      ...doubt,
      run.reason === "same" && !thrown && !p.dispute && !faults ? t.same : t.kept,
      faults,
    ];
  return [...doubt, t.noGain(v), faults];
}

/** Where the exam or the main figure is in dispute there is no score to show. */
const hasScore = ({ verdict, dispute }) => Boolean(verdict) && !dispute && !verdict.thrown;

/** Whether the news holds a card. A main Agent who hears of a card where there is none makes one up. */
export function tellsCard(run) {
  // An upgrade that is still to be carried out ends a run well, even one the model had failed.
  const well = run.status !== "failed" || run.pending === "upgrade";
  return run.tell.includes("better") || (run.tell.includes("end") && well && hasScore(passOf(run)));
}

function endText(run, t) {
  const p = passOf(run);
  if (run.status === "failed") {
    const why = t.failed[run.reason.split(":")[0]] ?? t.failed.lost;
    const told = p.kind !== "own" || run.told?.includes("better");
    const untold = p.verdict?.gain && !told;
    return [
      ...(untold ? betterText(run, p, t) : [disputeText(p, t), told ? "" : faultsText(run, p, t)]),
      must(
        `${t.early}${t.because}${why}${t.end}${untold ? "" : `${t.keeps} `}${t.stays(run.baseline_version)}${t.end}`,
      ),
    ];
  }
  const v = p.verdict;
  const told = run.told?.includes("better");
  const first = [];
  if (v && p.kind === "harder")
    first.push(v.gain ? t.onHarder(p.title, v) : v.thrown ? "" : t.noGain(v));
  else if (v?.gain && !told) first.push(...betterText(run, p, t));
  else if (!v?.gain) first.push(...keptText(run, p, t));
  const why = t.ends[run.reason]?.(run, p);
  const stays = t.stays(run.baseline_version);
  first.push(
    must(run.outcome === "improved" ? why : `${stays}${why ? `${t.because}${why}` : t.end}`),
  );
  if (hasScore(p))
    first.push(must(card(run, p, t, { scores: !run.told?.includes("better"), done: true })));
  if (run.agent)
    first.push(
      must(
        `<Button label={${JSON.stringify({ en: TEXT.en.undo, zh: TEXT.zh.undo })}} send=${JSON.stringify(`${t.undo} (v${run.agent.from} → v${run.agent.to}, ${run.run})`)} anytime />`,
      ),
    );
  return first;
}

/** The paragraphs of one message to the user. */
function tellText(run, what) {
  const t = TEXT[run.language];
  const p = what === "good" ? run.passes[0] : passOf(run);
  const parts = {
    better: () => [...betterText(run, p, t), t.testing, must(card(run, p, t, { scores: true }))],
    end: () => endText(run, t),
  };
  if (what !== "good") return parts[what]();
  const score = tally(readJson(placesOf(run, p).open).marks, "first");
  const found = settledFaults(run, p).map(t.fault);
  return [
    t.good(score, found.slice(0, SHOWN), Math.max(0, found.length - SHOWN)),
    p.program ? t.harder : "",
  ];
}

/** Everything the user has not been told yet, as one message. */
export function takeNews(run) {
  const parts = run.tell.flatMap((what) => tellText(run, what)).filter(Boolean);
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
