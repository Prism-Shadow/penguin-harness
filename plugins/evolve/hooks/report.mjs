// What the user gets to read of a run, as finished facts for the main Agent to pass on: the
// standard, a line for every new score, and the report with its `<Evolution>` block. The figures
// are the script's own. Chinese for a Chinese request, English otherwise.
import path from "node:path";
import { readJson, readText } from "./files.mjs";
import { isMeasured, wishesFor } from "./cases.mjs";
import { AHEAD, FULL, LITTLE, trialsPassed } from "./score.mjs";
import { hasProgram } from "./lines.mjs";
import { LONG } from "./jobs.mjs";
import { grew, percent, SIZE } from "./size.mjs";
import { sizeTold } from "./try-size.mjs";
import { wrongIn } from "./mend.mjs";
import { programAnswer } from "./shown.mjs";
import { doneJob, frozenDir, frozenWork, resultOf, runDir } from "./steps.mjs";
import { proven } from "./tally.mjs";
import { countIn, limitsIn, shortWishes } from "./wishes.mjs";

const UNITS_ZH = { lines: "行", words: "个词", characters: "个字符" };
/** How long the programs of another task got, as `sizeTold` gives it. */
const tooLong = {
  en: ({ from, to, longest, what, most }) =>
    !longest
      ? `the programs for another task had ${to} characters on average instead of ${from}, white space not counted`
      : what === SIZE
        ? `one of the programs for another task had ${longest} characters, white space not counted, where the limit leaves room for ${most}`
        : `one of the programs for another task had ${longest} ${what}`,
  zh: ({ from, to, longest, what, most }) =>
    !longest
      ? `另一道题的程序平均从 ${from} 个字符变成 ${to} 个字符（不计空白）`
      : what === SIZE
        ? `另一道题的一个程序有 ${longest} 个字符（不计空白），而按这个上限最多 ${most} 个`
        : `另一道题的一个程序有 ${longest} ${UNITS_ZH[what]}`,
};
/** How long a version of the user's own result was, as `tooLongIn` gives it. */
const sentBack = {
  en: ({ first, now, most, what, ordinary }) =>
    ordinary
      ? `it had ${now} characters, white space not counted, where so many ordinary lines have ${most}`
      : what === SIZE && now > first
        ? `it was ${percent(now, first)}% longer than the first result (${first} → ${now} characters, white space not counted)`
        : `it had ${now} ${what}`,
  zh: ({ first, now, most, what, ordinary }) =>
    ordinary
      ? `有 ${now} 个字符（不计空白），而这么多行平常写法的代码只有 ${most} 个`
      : what === SIZE && now > first
        ? `比初版长 ${percent(now, first)}%（${first} → ${now} 个字符，不计空白）`
        : `有 ${now} ${UNITS_ZH[what]}`,
};

const TEXT = {
  en: {
    standard: "How it will be scored",
    criterion: "Criterion",
    points: "Points",
    basis: "Planned basis",
    run: "tests",
    judgement: "judges",
    must: "must hold",
    shown: ({ files, taken }) =>
      `This is the first result, and nobody has checked it yet, so please do not act on it. It is being checked and improved in the background; the final one follows with a report in a while.${taken ? " Its files come to your Workspace with the final result." : files.length > 0 ? ` Its files are in your Workspace already, just as unchecked: ${files.join(", ")}. The final ones will replace them, unless you change them before.` : ""}`,
    stands: (files) =>
      `The first result I showed you above stands.${files.length > 0 ? ` Its files are in your Workspace: ${files.join(", ")}.` : ""}`,
    started:
      "RSI Loop has started: the first try is being done in the background, then it is scored, improved and tested again. This may take more than half an hour and costs many times a normal answer. You can keep talking, or stop it at any time.",
    goesOn: () => "The run goes on where it ended.",
    /** Below a card or a line that came out wrong in the message before. */
    replaces: () => "This card replaces the one above.",
    ignore: (lines) =>
      `Please ignore this in the message above, it does not come from the run: ${lines.map((l) => `“${l}”`).join(" ")}`,
    again: (lines) =>
      `This stands in the message above more than once and counts once: ${lines.map((l) => `“${l}”`).join(" ")}`,
    instead: (lines) =>
      `In the message above this came out wrong. It should read: ${lines.join(" ")}`,
    /** Where the report itself cannot be written. */
    noReport: (from, to) =>
      from === to
        ? "The run ended early through a fault of its own, and the Agent was not changed."
        : `The run is over and the Agent is at version ${to} now, but the report could not be written, through a fault of its own.`,
    keepsBetter: () => "You keep the better result above.",
    wishes: (list) =>
      `What you asked of the form comes before any gain: ${list.map((w) => `“${w}”`).join(", ")}.`,
    first: ({ total, causes, begins }) =>
      `The first result scored ${total} of ${FULL}.${causes ? ` Points were lost mainly because: ${causes}.` : ""}${begins ? " It is being improved now." : ""}`,
    already: ({ total }) =>
      `The first result scored ${total} of ${FULL}, so there is next to nothing to win on it. The Agent is now being tried on a harder task of the same kind.`,
    harder: ({ total, title }) =>
      `On the harder task “${title}” the Agent scored ${total} of ${FULL}. That is where it is being improved now.`,
    helped: ({ n, from, to }) => `Round ${n}: ${from} → ${to} points.`,
    noGain: ({ n, best, refused }) =>
      `Round ${n} brought no gain; ${refused ? `the result with the most points so far (${best}) is still the one the fresh judges did not confirm` : `the best result so far stays at ${best} points`}. The next round goes about it in another way.`,
    refuted: () =>
      "Two fresh judges did not both find the improved result better, so the search goes on in another way.",
    refutedWrong: () =>
      "The improved result still says something that was found to be wrong, so it does not count, and the search goes on.",
    refutedByWish: (words) =>
      `Two fresh judges found that the improved result keeps to “${words}” less well than the first one, so it does not count, and the search goes on.`,
    refutedByTests: (n) =>
      `On ${n.of} new test inputs the improved result got ${n.won} right that the first got wrong, and ${n.lost} wrong that the first got right. That is not enough for a gain, so the search goes on.`,
    /** What the sealed trials say, for a sentence that goes on after it. */
    counted: (n) =>
      `; on ${n.of} new test inputs it gets ${n.won} right that the first got wrong, and ${n.lost} wrong that the first got right`,
    unproven: (n) =>
      `On ${n.of} new test inputs it got ${n.won} right that the first got wrong, and ${n.lost} the other way round, too few for a gain`,
    confirmed: ({ from, to, own }) =>
      `The retest confirms the gain: ${from} → ${to} points.${own ? " The better result is yours." : ""} What worked is now tried on another task; that decides whether the Agent upgrades.`,
    title: "Total",
    label: (n) => (n === 0 ? "First try" : `Round ${n}`),
    improved: (r) =>
      r.own
        ? `**Your result went from ${r.from} to ${r.to} of ${FULL} points, and the Agent from version ${r.agent.from} to version ${r.agent.to}${r.counted}.**`
        : `**Your own result was already good (${r.first} of ${FULL} points); on a harder task of the same kind the Agent went from ${r.from} to ${r.to} points, and from version ${r.agent.from} to version ${r.agent.to}.**`,
    better: (r) =>
      r.own
        ? `**Your result went from ${r.from} to ${r.to} of ${FULL} points; the Agent stays at version ${r.agent.from}, because ${r.why}${r.counted}.**`
        : `**Your own result was already good (${r.first} of ${FULL} points); the Agent stays at version ${r.agent.from}, because ${r.why}.**`,
    handover: (r) =>
      `**Your result went from ${r.from} to ${r.to} of ${FULL} points${r.counted}.**`,
    placed: (files) => `In your Workspace now: ${files.join(", ")}.`,
    held: () => "Its files come to your Workspace as soon as nobody works there any more.",
    /** Above the second card, which itself says that the version stays and what the check gave. */
    keeps: (v, c) =>
      `The Agent stays at version ${v}: with what worked here, ${c.kind === "retest" ? "the same task done again" : "another task"} did not come out ${c.missed ? "right on its main point as often as without" : `at least ${AHEAD} points better`} (${c.from} → ${c.to}). You keep the better result above.`,
    keepsFew: (v) =>
      `The Agent stays at version ${v}: too few tests of the other task held up to tell whether what worked here helps. You keep the better result above.`,
    keepsLonger: (v, l) =>
      `The Agent stays at version ${v}: with what worked here, answers to another task only got longer (${l.from} → ${l.to} characters). You keep the better result above.`,
    keepsTooLong: (v, l) =>
      `The Agent stays at version ${v}: with what worked here, ${tooLong.en(l)}, and you had asked: “${l.asked}”. You keep the better result above.`,
    keepsUnkept: (v, why) =>
      `The Agent stays at version ${v}: the better program could not be kept as a Skill${why === "private" ? " without something private in it" : ""}. You keep the better result above.`,
    /** What an example holds of the user's, where it is, and that it is his to delete. */
    keptAs: (name, own) =>
      `Kept in this Agent, as the Skill \`${name}\`: ${own ? "your request" : "a practice task"}, the better program and some of its tests. You can delete it in the Agent's settings at any time.`,
    unkept: (why) =>
      `the better program could not be kept as a Skill${why === "private" ? " without something private in it" : ""}`,
    keepsAfterConflict: () =>
      "The Agent's files were changed during the run and not overwritten; you keep the better result above.",
    keepsAfterFault: (v) =>
      `The run ended early through a fault of its own, so the Agent stays at version ${v}; you keep the better result above.`,
    keepsAfterCut: (v) =>
      `What worked here could not be tried to the end, so the Agent stays at version ${v}; you keep the better result above.`,
    keepsAfterStop: () => "You stopped the run; you keep the better result above.",
    /** How a run ended before its time. The user is told what he has, and that nothing more comes. */
    ended: { user: "You stopped the run" },
    endedBy: (why) => `The run ended early, because ${why}`,
    whys: {
      frozen: "what it scores by was changed on disk",
      starts: "its subagents could not be started",
      model: "the model could not be reached",
      silent: "its subagents stopped responding",
      idle: "nobody had been at work on it for some minutes",
      step: "one of its steps came back without a result twice",
      fault: "of a fault of its own",
      taken: "another conversation began to evolve this Agent",
    },
    nothingYet: (how, v) =>
      `${how}, before there was a result. No report follows, and the Agent stays at version ${v}.`,
    firstStands: (how, v) =>
      `${how}, so the first result above stands. Nothing better was confirmed, no report follows, and the Agent stays at version ${v}.`,
    bestTested: (how, v, n) =>
      `${how}, so this is the best result so far (it passes ${n.now} of ${n.of} tests, the first one ${n.first}; the gain is not confirmed). No report follows, and the Agent stays at version ${v}.`,
    bestSoFar: (how, v, from, to) =>
      `${how}, so this is the best result so far (${to} points, the first one had ${from}; the gain is not confirmed). No report follows, and the Agent stays at version ${v}.`,
    filesAt: (files) => `Its files are in your Workspace: ${files.join(", ")}.`,
    takeUp: () => "With “Keep improving” it goes on where it ended.",
    harm: (c) =>
      `what worked here did not bring ${c.missed ? "the main point right as often as without it" : `at least ${AHEAD} points more`} ${c.kind === "retest" ? "when the task was done again from nothing" : "on another task of this kind"} (${c.from} → ${c.to})`,
    few: () => "too few tests of another task held up to tell whether what worked here helps",
    longer: (l) =>
      `with what worked here, answers to another task only got longer (${l.from} → ${l.to} characters)`,
    tooLong: (l) => `with what worked here, ${tooLong.en(l)}, and you had asked for less`,
    conflict: () => "its files were changed during the run, and nothing was overwritten",
    cut: (byUser) =>
      byUser
        ? "you stopped the trial of what worked here"
        : "what worked here could not be tried to the end",
    broken: () => "the run ended early through a fault of its own",
    kept: (r) =>
      `**Your result was already good (${r.first} of ${FULL} points)${r.harder > 0 ? `, and so were the Agent's on ${r.harder} harder ${r.harder === 1 ? "task" : "tasks"} of the same kind` : ""}; the Agent stays at version ${r.agent.from}.**`,
    rolled_back: (r) =>
      `**No better version was confirmed ${r.minutes ? `within ${r.minutes} minutes` : "this time"}, so the Agent stays at version ${r.agent.from}.**`,
    /** Whoever asked for something short hears what the better result costs him there. */
    grown: ({ first, now, words, kept }) =>
      `It is ${percent(now, first)}% longer than the first result (${first} → ${now} characters, white space not counted); ${kept ? `it stays within your “${words}”` : `you had asked: “${words}”`}.`,
    sentBack: (l) =>
      `One version was sent back for its length: ${sentBack.en(l)}; you had asked: “${l.words}”.`,
    /** What the task comes to, in the user's own terms; `right` is whether the result says so, too. */
    comesTo: ({ says, right }) =>
      right
        ? says
        : `**Do not rely on the result above:** worked out separately, it comes to this: ${says}`,
    unsettled: () =>
      "**The main point could not be settled from your message alone, so check it yourself.**",
    details: "How this was checked",
    rounds: (r) =>
      r.best > r.from
        ? `The best of ${r.rounds} rounds scored ${r.best} against ${r.from}, but two fresh judges did not both find it better.${r.kept ? "" : " It is the result above."}`
        : `None of ${r.rounds} rounds scored higher than the first result.`,
    onHarder: (title) => `The scores in the card are for the harder task “${title}”.`,
    key: (r) =>
      `Whether the main point is right: two subagents worked it out ${r.own ? "from your message alone" : "from that task alone"} before anybody had seen an answer${r.third ? "; where they differed, a third decided" : ", and came to the same"}.`,
    open: (names) =>
      `This could not be settled from the message alone, so it earned no points: ${names.join("; ")}.`,
    changed: (names) =>
      `Before the first score, the wording of the scoring was corrected where it asked for something slightly different from what was asked for: ${names.join(", ")}.`,
    tooFew: () =>
      "Too few tests could be agreed on to tell a gain from chance, so none is claimed.",
    chosen: (r) =>
      `The task was done ${r.passed.length} times at once, each on its own. Of ${r.of} tests the first result passed ${r.passed[0]}, the others ${r.passed.slice(1).join(", ")}; the improvement began with ${r.first ? "the first" : "the best of them"}${r.fit ? ` that keeps to what you asked of the form (${r.fit} of the ${r.passed.length} do)` : ""}.`,
    apart: (r) =>
      `All versions also ran on ${r.of} more inputs. Where they did not print the same, somebody else worked out what is right, without knowing which version had printed what. That gave ${r.kept} more ${r.kept === 1 ? "test" : "tests"}, ${r.wrong} of which the chosen version failed; it was improved on them, too, and they do not count in the scores.`,
    measured: (names) =>
      `The result was run on test inputs written for this run, by others than those it was improved on. These points are the share of them it got right, no promise for every other input: ${names.join(", ")}.`,
    others: (some) =>
      `${some ? "All other points" : "The points"} are the opinion of judges who did not know which version they were reading.`,
    effect: () =>
      "New conversations use the new version from now on, this one after its next compaction.",
    left: (files) => `Not overwritten, because you changed them meanwhile: ${files.join(", ")}.`,
    lost: ({ from, to }) =>
      to < from
        ? `Scored ${to}, against ${from} before it`
        : "The judge of that round did not find it better than the one before it",
    notConfirmed: () => "Two fresh judges did not both find it better",
    keptWorse: (words) => `Both judges found that it keeps to “${words}” less well`,
    stillWrong: () => "Something in it was found to be wrong and was not put right in this run",
    corrected: (n) =>
      `In the better result ${n === 1 ? "one statement was" : `${n} statements were`} found to be wrong. ${n === 1 ? "It was" : "They were"} corrected or taken out, and another reader checked what was changed. The scores are those from before the correction.`,
    upheld: (n) =>
      `One judge held ${n === 1 ? "a statement" : `${n} statements`} in the better result for wrong; a third reader checked ${n === 1 ? "it and found it" : "them and found them"} right.`,
    firstWrong: (list) =>
      `Both judges found ${list.length === 1 ? "this statement" : "these statements"} in the first result to be wrong: ${list.map((s) => `"${s}"`).join(", ")}.`,
    firstDoubted: (list) =>
      `One of two reviewers doubted ${list.length === 1 ? "this statement" : "these statements"} in the first result: ${list.map((s) => `"${s}"`).join(", ")}.`,
    again: () =>
      "The scores in the card are those of the two judges who confirmed the gain. They scored every version anew, so the figures differ from the ones told after each round.",
    asked: (list) =>
      `Two fresh judges at a time looked into a gain ${list.length} ${list.length === 1 ? "time" : "times"} in this run, each pair with scores of its own: ${list.map((a) => `${a.name} ${a.passed ? "was confirmed" : a.small ? "was better, but by too little to stop there" : "was not confirmed"} (${a.from} → ${a.to})`).join(", ")}.${list.at(-1).passed ? ` The gain was confirmed at the ${ordinal(list.length)} check.` : ""}`,
    of: (name, title) => `${name} of “${title}”`,
    ofOwn: (name) => `${name} of your own task`,
    unchanged: () => "Handed back what was there already",
    missedLabel: "Add to the standard",
    missed: "The standard missed: ",
    onLabel: "Keep improving",
    on: "Keep looking for an improvement",
    undo: "Undo this upgrade",
    which: (r) => ` (v${r.agent.from} → v${r.agent.to}, ${r.run})`,
    point: (k) => `${k.what}: ${k.value}`,
    cause: ({ cause, tests, right }) =>
      `${cause} (in ${tests} test ${tests === 1 ? "input" : "inputs"}${right === undefined ? "" : `; ${tests === 1 ? (right ? "it comes" : "it does not come") : right === 0 ? "none of them comes" : `${right} of them ${right === 1 ? "comes" : "come"}`} out right now`})`,
    elsewhere: "Other wordings of the same thing can still fail.",
    kinds: {
      several: "with several different things at once",
      later: "where something said before is changed or completed",
      limit: "right at a limit or where two rules meet",
      plain: "of the ordinary kind",
    },
    inKind: ({ of, kind }) => `In the ${of} test inputs${kind ? ` ${kind}` : ""}`,
    right: (n) => `${n} right`,
    stop: ".",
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
    started:
      "RSI Loop（自进化）已经开始：初版正在后台做，之后打分、改进、重考。可能要半小时以上，花费是普通回答的许多倍。你可以继续聊别的，也可以随时停止。",
    goesOn: () => "这次运行从停下的地方接着做。",
    replaces: () => "以这张卡片为准，它替换上面那张。",
    ignore: (lines) =>
      `请忽略上一条消息里的这些内容，它们不是这次运行给出的：${lines.map((l) => `「${l}」`).join("")}`,
    again: (lines) =>
      `上一条消息里这些话重复了，只算一次：${lines.map((l) => `「${l}」`).join("")}`,
    instead: (lines) => `上一条消息里有一处写错了，正确的是：${lines.join(" ")}`,
    noReport: (from, to) =>
      from === to
        ? "这次运行自己出了故障，提前结束了，Agent 没有改动。"
        : `这次运行已经结束，Agent 现在是版本 ${to}，但报告因为它自己的故障没能写出来。`,
    keepsBetter: () => "上面更好的结果归你。",
    wishes: (list) => `你对形式的要求优先于任何提高：${list.map((w) => `「${w}」`).join("、")}。`,
    shown: ({ files, taken }) =>
      `这是初版结果，还没有人核对过，请先不要据此行动。后台正在检查和改进它，最终的一版稍后随报告一起给出。${taken ? "它的文件会随最终结果放进你的 Workspace。" : files.length > 0 ? `它的文件已经在你的 Workspace 里，同样没有人核对过：${files.join("、")}。最终的文件会替换它们，除非你在此之前改动过。` : ""}`,
    stands: (files) =>
      `上面给出的初版结果就是最终结果。${files.length > 0 ? `它的文件在你的 Workspace 里：${files.join("、")}。` : ""}`,
    first: ({ total, causes, begins }) =>
      `初版得 ${total} 分（满分 ${FULL}）。${causes ? `失分主要因为：${causes}。` : ""}${begins ? "现在开始改进。" : ""}`,
    already: ({ total }) =>
      `初版得 ${total} 分（满分 ${FULL}），几乎没有可以再提高的地方，现在换一道更难的同类题来考这个 Agent。`,
    harder: ({ total, title }) =>
      `在更难的同类题「${title}」上，Agent 得 ${total} 分（满分 ${FULL}），接下来就在这里改进。`,
    helped: ({ n, from, to }) => `第 ${n} 轮：${from} 分 → ${to} 分。`,
    noGain: ({ n, best, refused }) =>
      `第 ${n} 轮没有提高，${refused ? `目前分数最高的一版（${best} 分）没有得到新评委确认` : `目前最好的一版仍是 ${best} 分`}，下一轮换一种做法。`,
    refuted: () => "两名新评委没有一致认为改进后的更好，换一种做法继续找。",
    refutedWrong: () => "改进后的结果里还有一处经核查是错的说法，所以不算提高，继续改进。",
    refutedByWish: (words) =>
      `两名新评委都认为，改进后的结果不如初版符合你的要求「${words}」，所以不算提高，继续改进。`,
    refutedByTests: (n) =>
      `在 ${n.of} 道新的测试输入上，改进后的结果做对了 ${n.won} 道初版做错的，也做错了 ${n.lost} 道初版做对的，还不足以算提高，继续改进。`,
    counted: (n) =>
      `；在 ${n.of} 道新的测试输入上，它做对了 ${n.won} 道初版做错的，做错了 ${n.lost} 道初版做对的`,
    unproven: (n) =>
      `在 ${n.of} 道新的测试输入上，做对了 ${n.won} 道初版做错的，做错了 ${n.lost} 道初版做对的，不足以算提高`,
    confirmed: ({ from, to, own }) =>
      `重考通过：${from} 分 → ${to} 分。${own ? "更好的结果归你。" : ""}接下来拿另一道题检验这次的做法，再决定 Agent 要不要升级。`,
    title: "总分",
    label: (n) => (n === 0 ? "初版" : `第 ${n} 轮`),
    // The full stop stands outside: `。**` with a letter behind it does not close the bold.
    improved: (r) =>
      r.own
        ? `**你的结果从 ${r.from} 分提高到 ${r.to} 分（满分 ${FULL}），Agent 从版本 ${r.agent.from} 升级到版本 ${r.agent.to}${r.counted}**。`
        : `**你自己的结果本来就很好（${r.first} 分，满分 ${FULL}）；在更难的同类题上，Agent 从 ${r.from} 分提高到 ${r.to} 分，从版本 ${r.agent.from} 升级到版本 ${r.agent.to}**。`,
    better: (r) =>
      r.own
        ? `**你的结果从 ${r.from} 分提高到 ${r.to} 分（满分 ${FULL}）；Agent 保持版本 ${r.agent.from}，因为${r.why}${r.counted}**。`
        : `**你自己的结果本来就很好（${r.first} 分，满分 ${FULL}）；Agent 保持版本 ${r.agent.from}，因为${r.why}**。`,
    handover: (r) => `**你的结果从 ${r.from} 分提高到 ${r.to} 分（满分 ${FULL}）${r.counted}**。`,
    placed: (files) => `已放进你的 Workspace：${files.join("、")}。`,
    held: () => "它的文件要等后台不再有人在你的 Workspace 里工作时才放进去。",
    keeps: (v, c) =>
      `Agent 保持版本 ${v}：用上这次的做法，${c.kind === "retest" ? "同一道题重做一遍" : "另一道题"}${c.missed ? "答对关键结论的次数反而少了" : `没有提高 ${AHEAD} 分以上`}（${c.from} → ${c.to}）。上面更好的结果归你。`,
    keepsFew: (v) =>
      `Agent 保持版本 ${v}：另一道题站得住脚的测试太少，看不出这次的做法有没有帮助。上面更好的结果归你。`,
    keepsLonger: (v, l) =>
      `Agent 保持版本 ${v}：用上这次的做法，另一道题的答案只是变长了（${l.from} → ${l.to} 字）。上面更好的结果归你。`,
    keepsTooLong: (v, l) =>
      `Agent 保持版本 ${v}：用上这次的做法，${tooLong.zh(l)}，而你要求过「${l.asked}」。上面更好的结果归你。`,
    keepsUnkept: (v, why) =>
      `Agent 保持版本 ${v}：更好的程序没能留成 Skill${why === "private" ? "，因为去不掉其中的私人信息" : ""}。上面更好的结果归你。`,
    keptAs: (name, own) =>
      `留在这个 Agent 里的 Skill \`${name}\`：${own ? "你的要求" : "一道练习题"}、更好的程序和一部分试题。随时可以在 Agent 设置里删除。`,
    unkept: (why) => `更好的程序没能留成 Skill${why === "private" ? "，去不掉其中的私人信息" : ""}`,
    keepsAfterConflict: () => "Agent 的文件在运行期间被改动过，没有覆盖；上面更好的结果归你使用。",
    keepsAfterFault: (v) =>
      `这次运行自己出了故障，提前结束了，所以 Agent 保持版本 ${v}；上面更好的结果归你使用。`,
    keepsAfterCut: (v) =>
      `对这次做法的检验没有能做完，所以 Agent 保持版本 ${v}；上面更好的结果归你使用。`,
    keepsAfterStop: () => "你停止了这次运行，上面更好的结果归你使用。",
    ended: { user: "你停止了这次运行" },
    endedBy: (why) => `这次运行提前结束了，因为${why}`,
    whys: {
      frozen: "磁盘上的评分依据被改动过",
      starts: "子 Agent 启动不了",
      model: "模型一直连不上",
      silent: "子 Agent 一个接一个没有了回应",
      idle: "已经有几分钟没有任何子 Agent 在工作",
      step: "有一步连续两次没有交回结果",
      fault: "它自己出了故障",
      taken: "另一个对话开始让这个 Agent 进化",
    },
    nothingYet: (how, v) => `${how}，当时还没有得出结果。之后不会再有报告，Agent 保持版本 ${v}。`,
    firstStands: (how, v) =>
      `${how}，以上面的初版结果为准。没有确认更好的结果，之后也不会再有报告，Agent 保持版本 ${v}。`,
    bestTested: (how, v, n) =>
      `${how}，这是目前最好的一版（通过 ${n.of} 道测试中的 ${n.now} 道，初版 ${n.first} 道，提高还没有得到确认）。之后不会再有报告，Agent 保持版本 ${v}。`,
    bestSoFar: (how, v, from, to) =>
      `${how}，这是到目前为止最好的结果（${to} 分，初版 ${from} 分，提高还没有得到确认）。之后不会再有报告，Agent 保持版本 ${v}。`,
    filesAt: (files) => `它的文件在你的 Workspace 里：${files.join("、")}。`,
    takeUp: () => "点「继续改进」可以从停下的地方接着做。",
    longer: (l) => `用上这次的做法，另一道题的答案只是变长了（${l.from} → ${l.to} 字）`,
    tooLong: (l) => `用上这次的做法，${tooLong.zh(l)}，超出了你的要求`,
    harm: (c) =>
      `这次有效的做法${c.kind === "retest" ? "从头重做一遍时" : "放到另一道同类题上"}${c.missed ? "答对关键结论的次数反而少了" : `没有提高 ${AHEAD} 分以上`}（${c.from} → ${c.to}）`,
    few: () => "另一道题站得住脚的测试太少，看不出这次的做法有没有帮助",
    conflict: () => "它的文件在运行期间被改动过，没有覆盖任何内容",
    cut: (byUser) => (byUser ? "你停止了对这次做法的检验" : "对这次做法的检验没有能做完"),
    broken: () => "这次运行自己出了故障，提前结束了",
    kept: (r) =>
      `**你的结果本来就很好（${r.first} 分，满分 ${FULL}）${r.harder > 0 ? `，Agent 在 ${r.harder} 道更难的同类题上也做得一样好` : ""}；Agent 保持版本 ${r.agent.from}**。`,
    rolled_back: (r) =>
      `**${r.minutes ? `${r.minutes} 分钟内` : "这次"}没有确认更好的版本，Agent 保持版本 ${r.agent.from}**。`,
    grown: ({ first, now, words, kept }) =>
      `它比初版长 ${percent(now, first)}%（${first} → ${now} 个字符，不计空白），${kept ? `仍在你要求的「${words}」之内` : `而你要求过「${words}」`}。`,
    sentBack: (l) => `有一版因为太长被退回：${sentBack.zh(l)}，而你要求过「${l.words}」。`,
    comesTo: ({ says, right }) =>
      right ? says : `**请不要采用上面的结果：** 另外独立算出来的是：${says}`,
    unsettled: () => "**只凭你的消息无法确定最关键的结论，请自己核对一下。**",
    details: "这是怎么核对的",
    rounds: (r) =>
      r.best > r.from
        ? `${r.rounds} 轮里最好的一版得 ${r.best} 分，初版 ${r.from} 分，但两名新评委没有一致认为它更好。${r.kept ? "" : "上面给出的就是这一版。"}`
        : `${r.rounds} 轮里没有哪一版得分高于初版。`,
    onHarder: (title) => `卡片里的得分是在更难的同类题「${title}」上得到的。`,
    key: (r) =>
      `最关键的结论对不对：在任何人看到答案之前，两个子 Agent 只看${r.own ? "你的消息" : "那道题"}各算了一遍，${r.third ? "不同的地方由第三个裁定" : "结果一致"}。`,
    open: (names) => `以下几点只凭消息无法确定，所以没有给分：${names.join("；")}。`,
    changed: (names) =>
      `第一次打分之前，改正了评分标准里与你所问略有出入的说法：${names.join("、")}。`,
    tooFew: () => "各方都认可的测试太少，分不清是提高还是碰巧，所以不算提高。",
    chosen: (r) =>
      `同一个任务同时独立做了 ${r.passed.length} 遍。${r.of} 道测试里，初版通过 ${r.passed[0]} 道，其他几版通过 ${r.passed.slice(1).join("、")} 道；改进从${r.first ? "初版" : r.fit ? "其中符合你对形式的要求、又" : "其中"}${r.first ? "" : "最好的一版"}开始${r.fit ? `（${r.passed.length} 版里有 ${r.fit} 版符合）` : ""}。`,
    apart: (r) =>
      `各版还在另外 ${r.of} 份输入上运行过。凡是输出不同的，由别人算出哪种是对的，他们不知道哪一版输出了什么。由此多了 ${r.kept} 道测试，其中 ${r.wrong} 道选中的那版做错了；它们也用来改进，不计入得分。`,
    measured: (names) =>
      `结果在为这次运行新写的测试输入上实际运行过，出题的人与改进时所用测试的不同。以下得分只是这些测试里答对的比例，不保证其他输入：${names.join("、")}。`,
    others: (some) => `${some ? "其余的" : ""}得分是评委的看法，他们不知道自己读的是哪一版。`,
    effect: () => "新对话现在就使用新版本，这个对话在下一次压缩上下文之后使用。",
    left: (files) => `以下文件你在此期间改过，没有覆盖：${files.join("、")}。`,
    lost: ({ from, to }) =>
      to < from ? `得 ${to} 分，此前最好的是 ${from} 分` : "那一轮的评委没有认为它比此前最好的更好",
    notConfirmed: () => "两名新评委没有一致认为它更好",
    keptWorse: (words) => `两名评委都认为它不如初版符合「${words}」`,
    stillWrong: () => "其中一处说法经核查是错的，这次运行没能改对",
    corrected: (n) =>
      `更好的结果里有 ${n} 处说法经核查是错的，已经改正或删去，并由另一人核对了改动的地方。得分是改正之前打的。`,
    upheld: (n) => `更好的结果里有 ${n} 处说法被一名评委认为是错的，第三人核查后认为是对的。`,
    firstWrong: (list) =>
      `两名评委都认为初版里${list.length === 1 ? "这句话" : "这几句话"}是错的：${list.map((s) => `“${s}”`).join("，")}。`,
    firstDoubted: (list) =>
      `两名评委中有一名对初版里的${list.length === 1 ? "这句话" : "这几句话"}存疑：${list.map((s) => `“${s}”`).join("，")}。`,
    again: () =>
      "卡片里的得分由确认提高的两名新评委重新给出，每一版都重新打过，所以与每轮之后报告的分数不同。",
    asked: (list) =>
      `这次运行共 ${list.length} 次请两名新评委确认提高，每次的分数由当次的评委给出：${list.map((a) => `${a.name}${a.passed ? "得到确认" : a.small ? "更好，但提高太小，继续改进" : "没有得到确认"}（${a.from} → ${a.to}）`).join("，")}。${list.at(-1).passed ? `提高是在第 ${list.length} 次确认时得到确认的。` : ""}`,
    of: (name, title) => `「${title}」的${name}`,
    ofOwn: (name) => `你自己的任务的${name}`,
    unchanged: () => "交回的就是已有的一版",
    missedLabel: "补充评分标准",
    missed: "评分标准漏了：",
    onLabel: "继续改进",
    on: "继续找可以提高的地方",
    undo: "撤销这次升级",
    which: (r) => `（v${r.agent.from} → v${r.agent.to}，${r.run}）`,
    point: (k) => `${k.what}：${k.value}`,
    cause: ({ cause, tests, right }) =>
      `${cause}（${tests} 道测试输入${right === undefined ? "" : `，现在做对了 ${right} 道`}）`,
    elsewhere: "同一件事换一种说法，仍有可能出错。",
    kinds: {
      several: "一次说到几件不同事情",
      later: "后来改口或补充",
      limit: "刚好在界限上或几条规则同时起作用",
      plain: "普通",
    },
    inKind: ({ of, kind }) => `在 ${of} 道${kind ? `${kind}的` : ""}测试输入里`,
    right: (n) => `做对 ${n} 道`,
    stop: "。",
    join: "",
    list: "；",
  },
};

/** 1st, 2nd, 3rd, 4th; a run has far fewer than 21 checks. */
const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][n] ?? "th"}`;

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
  const wishes = wishesFor(run, run.cases[0]);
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
    ...(wishes.length > 0 ? ["", t.wishes(wishes.map((w) => w.words))] : []),
  ].join("\n");
}

/**
 * What there is to tell the user by now, in order, each piece under an id of its own. A result and
 * a new score are worth a message of their own (`wakes`); the rest goes along with the next one.
 */
export function newsOf(run) {
  const t = TEXT[run.language];
  const news = [{ id: "started", text: t.started }];
  if (doneJob(run, "base") && run.first)
    news.push({
      id: "result",
      wakes: true,
      text: t.shown(run.first),
      result: wordsOf(run, "base") || run.first.files.join(", "),
    });
  run.cases.forEach((c, k) => {
    if (!c.first) return;
    const { total } = c.first.score;
    const causes = causesOf(c, t).slice(0, 2).map(bare);
    if (FULL - total <= LITTLE) {
      if (k === 0) news.push({ id: "already", wakes: true, text: t.already({ total }) });
    } else if (k === 0)
      news.push({
        id: "first",
        wakes: true,
        // Told together with the first round it is no news that the improving begins.
        text: t.first({
          total,
          causes: causes.join(t.list),
          begins: !c.rounds?.some((r) => r.scored),
        }),
      });
    else
      news.push({
        id: `first-${k}`,
        wakes: true,
        text: t.harder({ total, title: c.title }),
      });
    for (const r of c.rounds ?? []) {
      if (!r.scored) continue;
      const id = `round-${k}-${r.n}`;
      if (r.refuted && c.limit) continue;
      const { tally, left, worse } = c.confirmations?.find((x) => x.step === r.step) ?? {};
      // Where nobody has scored a round before the two judges, what they say is news.
      const lost = r.refuted && r.at_once && r.total <= r.from_total;
      if (r.refuted && !lost)
        news.push({
          id: `${id}-refuted`,
          ...(r.at_once || tally ? { wakes: true } : {}),
          text: left
            ? t.refutedWrong()
            : tally && !proven(tally)
              ? t.refutedByTests(tally)
              : worse?.[r.step]
                ? t.refutedByWish(worse[r.step][0].words)
                : t.refuted(),
        });
      // Where those who score a round also confirm its gain, that is told below.
      else if (r.helped && (tally || (r.at_once && c.gain?.step === r.step))) continue;
      else if (r.helped)
        news.push({ id, wakes: true, text: t.helped({ n: r.n, from: r.from_total, to: r.total }) });
      else
        news.push({
          id,
          wakes: true,
          text: t.noGain({
            n: r.n,
            // While a program's next round is confirmed the best one has no score of its own.
            best: (c.best.score ?? c.first.score).total,
            refused: c.refuted?.includes(c.best.step),
          }),
        });
    }
    if (c.full && k === 0)
      news.push({
        id: "already",
        wakes: true,
        text: t.already({ total: c.best.score.total }),
      });
    // The better result for the user's own task is his at once. What is better about it is in the
    // words of whoever wrote the lesson.
    const handover = k === 0 && Boolean(run.better);
    if (c.gain)
      news.push({
        id: handover ? "handover" : `confirmed-${k}`,
        text: t.confirmed({ from: c.gain.from.total, to: c.gain.to.total, own: k === 0 }),
        ...(handover ? { wakes: true, handover } : {}),
      });
  });
  return news;
}

/** Where a run stands, for whoever asks. */
export const phaseOf = (run) =>
  newsOf(run)
    .filter((n) => !n.result)
    .at(-1).text;

const bare = (sentence) => sentence.replace(/[.。]$/, "");
/** Why the first result lost points; of one that was run only what tests show. */
const causesOf = (c, t) => c.first.told.map((row) => causeText(row, t));
const causeText = ({ cause, ...row }, t) =>
  row.tests ? t.cause({ cause: bare(cause), ...row }) : cause;
/**
 * The same behind a gain, with what became of it: how many of the tests behind each cause the better
 * result gets right, as its author's last check ran them. A test that somebody else has since
 * corrected or thrown out says nothing about the first result either.
 */
function outcomes(run, c) {
  const right = c.gain && isMeasured(c) ? resultOf(run, c.gain.step)?.passed : null;
  if (!right || !c.first.behind) return null;
  return c.first.told.flatMap((row, i) => {
    const stood = c.first.behind[i].filter((id) => !c.ruled?.[id] || c.ruled[id].stands);
    if (stood.length === 0) return [];
    const now = stood.filter((id) => right.includes(id)).length;
    return [{ ...row, tests: stood.length, right: now }];
  });
}

/** The fewest test inputs of a kind that are told as a kind of their own. */
const KIND = 5;
/** What is better: of a program the kinds of test input it gets more of right, else in words. */
function betterOf(run, c, t) {
  const { kinds } = c.confirmations?.findLast((x) => x.step === c.gain.step) ?? {};
  if (!kinds) return run.better;
  const only = Object.keys(kinds).length === 1;
  return Object.entries(kinds)
    .filter(([, k]) => k.of >= KIND && k.after > k.before)
    .sort(([, a], [, b]) => b.after - b.before - (a.after - a.before))
    .slice(0, 3)
    .map(([kind, { of, before, after }]) => ({
      what: t.inKind({ of, kind: only ? "" : t.kinds[kind] }),
      before: t.right(before),
      after: t.right(after),
    }));
}
const orNone = (list) => (list?.length > 0 ? list : undefined);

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

/**
 * What the user reads of a finished run is one message, or two: `handover`, with the better result
 * as soon as its gain is confirmed, and `after`, with what became of the version. `whole` is both.
 */
export const partsOf = (run) => (run.handover?.shown ? ["handover", "after"] : ["whole"]);
const lastPart = (run) => partsOf(run).at(-1);

/** What is known of a run as the props of the `<Evolution>` block; what is not known is left out. */
export function evolutionOf(run, part = "whole") {
  const t = TEXT[run.language];
  const c = caseIn(run);
  const handover = part === "handover";
  const done = run.status === "done" || handover;
  const still = { from: run.baseline_version, to: run.baseline_version };
  const agent = handover ? still : (run.agent ?? still);
  if (!done || !c.first) return { phase: PHASES[run.phase] ?? "optimize", agent };
  const points = pointsOf(c);
  const versions = points.map((p) => t.label(p.n));
  const best = t.label(points.find((p) => p.step === handed(run, c)).n);
  const verdict = {
    // Where too few of its tests held up there is no figure for either side.
    check:
      run.check && !run.check.few
        ? {
            ...(run.check.name ? { name: run.check.name } : {}),
            from: run.check.from,
            to: run.check.to,
            max: FULL,
            kind: run.check.kind,
          }
        : undefined,
    lesson: run.outcome === "improved" ? learnedOf(run.adopted.lesson) : undefined,
    untested: run.untested_edits > 0 ? run.untested_edits : undefined,
  };
  // The scores and what is better stand in the message before this one.
  if (part === "after")
    return { phase: "done", outcome: run.outcome, agent, versions, best, ...verdict };
  const criteria = c.confirmed?.criteria ?? c.standard;
  const values = (of) => points.map((p) => of(p.score));
  const measured = criteria.flatMap((k, i) => (k.trials ? [{ k, i }] : []));
  // The figures of a reason are the chart's, not those of the round's own judge.
  const shown = Object.fromEntries(points.map((p) => [p.step, p.score.total]));
  const rejected = points.flatMap(({ n, step, round: r }) =>
    !r || (r.helped && !r.refuted)
      ? []
      : [
          {
            version: t.label(n),
            reason: r.unchanged
              ? t.unchanged()
              : r.refuted
                ? whyRefused(c, step, t)
                : t.lost({ from: shown[r.from], to: shown[step] }),
          },
        ],
  );
  return {
    phase: handover ? "verify" : "done",
    outcome: handover ? undefined : run.outcome,
    agent,
    versions,
    best,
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
    better: c.gain ? orNone(betterOf(run, c, t)) : undefined,
    causes: orNone(
      (c.causes ?? outcomes(run, c)?.map((row) => causeText(row, t)) ?? causesOf(c, t)).slice(0, 4),
    ),
    ...(handover ? {} : verdict),
  };
}
const PHASES = {
  baseline: "baseline",
  review: "review",
  harder: "review",
  confirm: "verify",
  lesson: "verify",
  try: "verify",
};

/** What the card says of a lesson; that it came with an example stands beside the card. */
const learnedOf = ({ example: _, ...lesson }) => lesson;

/** The `<Evolution>` block. */
export function evolutionBlock(run, part) {
  return ["<Evolution", ...evolutionProps(run, part).map(({ prop }) => prop), "/>"].join("\n");
}
export const evolutionProps = (run, part = lastPart(run)) =>
  Object.entries(evolutionOf(run, part)).flatMap(([name, value]) =>
    attr(name, value).map((prop) => ({ name, prop })),
  );

/** A button is labelled in the reader's own language; what it sends is in the run's. */
const button = (label, send, more = "") =>
  `<Button label={${JSON.stringify({ en: TEXT.en[label], zh: TEXT.zh[label] })}} send=${JSON.stringify(send)}${more} />`;

/** Where the files of a better result lie; the first result's own message says so for those. */
const placedText = (run, t) =>
  run.delivered?.held
    ? t.held()
    : run.best !== "base" && run.delivered?.files.length > 0
      ? t.placed(run.delivered.files)
      : "";

/**
 * The one or two sentences above the card: what came of the run, and what the task comes to. A
 * result that comes to nothing in particular is a thing to use, so its files are named instead.
 */
function above(run, c, t, part) {
  const own = run.cases[0];
  const settled = (own.key?.conclusions ?? []).filter((k) => !k.open);
  const right = pointsOf(own).find((p) => p.step === handed(run, own)).score.key !== false;
  const says = own.key?.says ?? settled.map((k) => t.point(k)).join(t.list);
  const main =
    settled.length > 0
      ? t.comesTo({ says: /[.!?。！？]$/.test(says) ? says : `${says}${t.stop}`, right })
      : own.key?.conclusions?.length > 0
        ? t.unsettled()
        : "";
  return [headline(run, c, t, part), lengthText(run, t), main || placedText(run, t)]
    .filter(Boolean)
    .join(t.join);
}

/**
 * What there is to say of the length to a user who asked for something short: by how much the result
 * he is given grew, where he feels it; or that a version was sent back for it, where nothing better
 * came of the run.
 */
function lengthText(run, t) {
  const [own] = run.cases;
  const step = handed(run, own);
  if (step !== own.base) {
    const short = shortWishes(wishesFor(run, own));
    const limits = limitsIn(short);
    const row = (limits.length > 0 ? limits : short)
      .map(({ words, count }) => {
        const size = { what: SIZE, ...(count.in ? { in: count.in } : {}) };
        const [first, now] = [own.base, step].map((s) => countIn(frozenDir(run, s), size));
        const kept = countIn(frozenDir(run, step), count) <= (count.most ?? 0);
        return { words, first, now, kept };
      })
      .find(({ first, now }) => first > 0 && grew(now, first));
    return row ? t.grown(row) : "";
  }
  if (own.gain) return "";
  const steps = (own.rounds ?? []).map((r) => r.step);
  const long = run.jobs
    .filter((j) => steps.includes(j.step))
    .map((j) => readJson(path.join(runDir(run), LONG, `${j.id}.json`)))
    .findLast(Boolean);
  return long ? t.sentBack(long) : "";
}

/** Where the points come from and what the run went through, for whoever wants to know. */
function detailsOf(run, c, t, part) {
  const { conclusions = [], changed = [] } = c.key ?? {};
  const settled = conclusions.filter((k) => !k.open);
  const open = conclusions.filter((k) => k.open).map((k) => k.what);
  const criteria = c.confirmed?.criteria ?? c.standard;
  const ran = criteria.filter((k) => k.trials).map((k) => k.name);
  const own = c === run.cases[0];
  const asked = askedOf(run, c);
  const points = pointsOf(c);
  return [
    !own && t.onHarder(c.title),
    settled.length > 0 && t.key({ own, third: settled.some((k) => k.by === "third") }),
    open.length > 0 && t.open(open),
    changed.length > 0 && t.changed(changed),
    settled.length > 0 && placedText(run, t),
    c.chosen?.passed.length > 1 && t.chosen({ ...c.chosen, first: c.chosen.step === c.base }),
    c.found?.kept > 0 && t.apart(c.found),
    c.short && !c.gain && t.tooFew(),
    ...settledIn(c, t),
    ran.length > 0 && t.measured(ran),
    ran.length < criteria.length && t.others(ran.length + settled.length > 0),
    run.outcome === "rolled_back" &&
      !c.gain &&
      !c.chosen &&
      t.rounds({
        rounds: points.length - 1,
        from: points[0].score.total,
        best: Math.max(...points.map((p) => p.score.total)),
        kept: handed(run, c) === c.base,
      }),
    asked.length > 0 ? t.asked(asked) : c.gain && t.again(),
    part === "whole" && run.outcome === "improved" && effectOf(run, t),
  ].filter(Boolean);
}

/** What was found wrong in the better result, and what became of it. */
function settledIn(c, t) {
  if (!c.gain) return [];
  const { wrong, upheld } = c.confirmations.findLast((x) => x.step === c.gain.step);
  return [wrong > 0 && t.corrected(wrong), upheld > 0 && t.upheld(upheld)];
}

/**
 * The user has had the first result before anybody read it. Where it is what he keeps, he is told
 * what judges found wrong in it: `{ wrong }`, the sentences both of a pair marked, and `{ doubted }`,
 * those only one of them did and nobody has looked at since. No judge is asked again about them.
 */
function marksOnFirst(run) {
  const [own] = run.cases;
  if (run.best !== own.base || !own.standard || isMeasured(own)) return { wrong: [], doubted: [] };
  const places = (own.confirmations ?? []).flatMap((answer) => wrongIn(run, answer, own.base));
  const quoted = (list) => [
    ...new Set(
      list
        .flatMap(({ sentences, marks }) => (sentences.length > 0 ? sentences : [marks[0].part]))
        .map((sentence) => sentence.trim().replace(/^([-*+]|\d+[.)])\s+/, "")),
    ),
  ];
  const wrong = quoted(places.filter((p) => p.both));
  const doubted = quoted(places.filter((p) => !p.both)).filter((s) => !wrong.includes(s));
  return { wrong, doubted };
}
/** `said` of a first result the user keeps, with what was found wrong in it; doubts stand apart. */
function firstStands(run, t, said) {
  const { wrong, doubted } = marksOnFirst(run);
  const line = [said, wrong.length > 0 && t.firstWrong(wrong)].filter(Boolean).join(t.join);
  return [line, doubted.length > 0 && t.firstDoubted(doubted)].filter(Boolean).join("\n\n");
}

/** Every time a gain was to be confirmed, also the times it was refused; empty when it was one yes. */
function askedOf(run, c) {
  const t = TEXT[run.language];
  const list = run.cases.flatMap((k) =>
    (k.confirmations ?? []).map(({ step, passed, small, scores }) => {
      const name = t.label(k.rounds.find((r) => r.step === step).n);
      const [from, to] = [scores[k.base].total, scores[step].total];
      return {
        name: k === c ? name : k.title ? t.of(name, k.title) : t.ofOwn(name),
        passed,
        small,
        from,
        to,
      };
    }),
  );
  return list.some((a) => !a.passed) ? list : [];
}

/** Whether the user ended the run before its time, so that he can also have it go on. */
export const stoppedByUser = (run) => /^the user/.test(run.cut?.reason ?? run.reason);

/** Why the version stays although a gain was confirmed. */
function whyStays(run, t) {
  if (run.conflict) return t.conflict();
  if (run.broken) return t.broken();
  if (run.cut) return t.cut(stoppedByUser(run));
  if (run.unkept) return t.unkept(run.unkept);
  if (run.check.longer) return t.longer(run.check.length);
  if (run.check.too_long) return t.tooLong(sizeTold(run.check.size));
  return run.check.few ? t.few() : t.harm(run.check);
}

function headline(run, c, t, part) {
  const [first] = run.cases;
  const facts = {
    agent: run.agent,
    own: c === first,
    first: (first.full ? first.best : first.first).score.total,
    from: pointsOf(c)[0].score.total,
    to: c.gain?.to.total,
  };
  const { tally } = c.confirmations?.at(-1) ?? {};
  facts.counted = c.gain && tally ? t.counted(tally) : "";
  if (part === "handover") return t.handover(facts);
  if (run.outcome === "improved") return t.improved(facts);
  if (c.gain) return t.better({ ...facts, why: whyStays(run, t) });
  if (run.outcome === "kept")
    return t.kept({ ...facts, harder: run.cases.filter((k, i) => i > 0 && k.first).length });
  return t.rolled_back({ ...facts, minutes: c.late ? Math.ceil(run.duration_s / 60) : 0 });
}

/** From when the new version is used, and what of the user's task the Agent has kept. */
function effectOf(run, t) {
  const { example, name } = run.adopted.lesson;
  const own = caseIn(run) === run.cases[0];
  return [t.effect(), example && t.keptAs(name, own)].filter(Boolean).join(t.join);
}

/** What the second card cannot say: from when the new version is used, or why there is none. */
function besideCard(run, t) {
  if (run.outcome === "improved") return effectOf(run, t);
  if (run.conflict) return t.keepsAfterConflict();
  if (run.broken) return t.keepsAfterFault(run.agent.from);
  if (stoppedByUser(run)) return t.keepsAfterStop();
  const { from } = run.agent;
  if (run.unkept) return t.keepsUnkept(from, run.unkept);
  if (!run.check) return t.keepsAfterCut(from);
  if (run.check.longer) return t.keepsLonger(from, run.check.length);
  if (run.check.too_long) return t.keepsTooLong(from, sizeTold(run.check.size));
  return run.check.few ? t.keepsFew(from) : t.keeps(from, run.check);
}

/**
 * The report, or a part of it: what the user has from the run in two sentences, the card, and
 * behind a fold how it was checked. Whoever reads it knows nothing of baselines, keys and rounds.
 */
export function reportParts(run, part = lastPart(run)) {
  const t = TEXT[run.language];
  const c = caseIn(run);
  const after = part === "after";
  const { left = [] } = run.delivered ?? {};
  const title = JSON.stringify({ en: TEXT.en.details, zh: TEXT.zh.details });
  const details = after ? [] : detailsOf(run, c, t, part).map((line) => `- ${line}`);
  // While the run goes on there is nothing to press: the next message has the buttons.
  const buttons =
    part === "handover"
      ? []
      : [
          ...(run.outcome === "rolled_back" && (!c.gain || run.cut)
            ? [button("onLabel", t.on)]
            : []),
          button("missedLabel", t.missed),
          // `anytime`: it names its run, so it stays right when the conversation has moved on.
          ...(run.outcome === "improved"
            ? [button("undo", t.undo + t.which(run), " anytime")]
            : []),
        ];
  return [
    after
      ? [besideCard(run, t), run.delivered.late && placedText(run, t)].filter(Boolean).join(t.join)
      : above(run, c, t, part),
    // What follows the block without a break belongs to the card, so nothing else may stand there.
    ...(left.length > 0 && (!after || run.delivered.late) ? [t.left(left)] : []),
    evolutionBlock(run, part),
    // Tests show what they show: that the inputs behind a cause come out right is no promise for all.
    ...(!after && outcomes(run, c)?.length > 0 ? [t.elsewhere] : []),
    ...(details.length > 0
      ? [[`<Details title={${title}}>`, "", ...details, "", "</Details>"].join("\n")]
      : []),
    ...buttons,
  ];
}
export const reportText = (run, part) => reportParts(run, part).join("\n\n");

/** The words around a message that has to be sent again, or that nobody was to read. */
export const goesOnText = (run) => TEXT[run.language].goesOn();
export const replacesText = (run) => TEXT[run.language].replaces();
export const ignoreText = (run, lines) => TEXT[run.language].ignore(lines);
export const againText = (run, lines) => TEXT[run.language].again(lines);
export const insteadText = (run, lines) => TEXT[run.language].instead(lines);
/** The last words of a run whose report cannot be written; they rest on as little as can be. */
export function noReportText(run) {
  const t = TEXT[run.language] ?? TEXT.en;
  const { from, to } = run.agent ?? {};
  return [t.noReport(from, to), run.handover?.shown && t.keepsBetter()]
    .filter(Boolean)
    .join(t.join);
}

/** What spoke against a gain: the sealed trials where a program did not get enough more of them right, else the judges. */
function whyRefused(c, step, t) {
  const { tally, left, worse } = c.confirmations.find((x) => x.step === step);
  if (left) return t.stillWrong();
  if (tally && !proven(tally)) return t.unproven(tally);
  return worse?.[step] ? t.keptWorse(worse[step][0].words) : t.notConfirmed();
}

/**
 * Whether a run that ended early can be taken up again. One that came to no result by itself is
 * not: the main Agent does that task the normal way.
 */
export const canTakeUp = (run) =>
  Boolean(run.cases) && run.why !== "frozen" && (Boolean(run.delivered) || stoppedByUser(run));

/** The words for a run that ended before a gain was confirmed, below the result the user has from it. */
export function endedText(run) {
  const t = TEXT[run.language];
  const c = run.cases[0];
  const version = run.baseline_version;
  const how = stoppedByUser(run) ? t.ended.user : t.endedBy(t.whys[run.why] ?? t.whys.fault);
  const again = canTakeUp(run) ? [button("onLabel", t.on)] : [];
  if (!run.delivered) {
    const shown = run.told?.includes("result");
    const said = shown ? t.firstStands(how, version) : t.nothingYet(how, version);
    return [[said, ...(again.length > 0 ? [t.takeUp()] : [])].join(t.join), ...again].join("\n\n");
  }
  // Judges who looked into the gain gave points of their own, to all versions at once.
  const seen = c.confirmed?.scores[run.best] && c.confirmed.scores;
  const [from, to] = seen ? [seen[c.base], seen[run.best]] : [c.start_score, c.best?.score];
  const said =
    run.best === c.base
      ? t.firstStands(how, version)
      : c.best?.open && !seen
        ? t.bestTested(how, version, c.best.open)
        : t.bestSoFar(how, version, from.total, to.total);
  const { files, left } = run.delivered;
  const text = [
    firstStands(run, t, said),
    run.best !== c.base && lengthText(run, t),
    files.length > 0 && (run.best === c.base ? t.filesAt(files) : t.placed(files)),
    left.length > 0 && t.left(left),
    again.length > 0 && t.takeUp(),
  ];
  return [text.filter(Boolean).join(t.join), ...again].join("\n\n");
}

/** A result in its author's words. Of those that come with a program, only what `programAnswer` lets by. */
function wordsOf(run, step, wrong = []) {
  const answer = readText(path.join(frozenDir(run, step), "answer.md")).trim();
  return hasProgram(path.join(frozenWork(run, step), "files"))
    ? programAnswer(answer, wrong)
    : answer;
}

/** The result for a message; one the user has read already is not shown again. */
export function answerText(run) {
  const t = TEXT[run.language];
  if (run.best === "base" && run.told?.includes("result"))
    return firstStands(run, t, t.stands(run.delivered.files));
  const passages = run.cases[0].confirmations?.flatMap((x) => x.doubted[run.best] ?? []) ?? [];
  const wrong = passages.filter((p) => p.wrong);
  return wordsOf(run, run.best, wrong) || t.placed(run.delivered.files);
}
