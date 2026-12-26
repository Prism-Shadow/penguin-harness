// What the user reads of a result that was measured by moments of its use. He hears of "situations":
// how many the first result handles and how many the better one, counted by a script. No points.
import { AHEAD, isGain, MARKERS, OPEN, READERS, SEALED } from "./moment-rule.mjs";

const total = ({ authors, asked }) => authors.length * asked;

const TEXT = {
  en: {
    heading: "How the result will be tested",
    step: "Step",
    what: "What happens",
    steps: [
      [
        "First result",
        `tried in about ${total(OPEN)} situations of its use, which others write from your message and the Workspace before anybody has seen it`,
      ],
      ["Second version", "made only when the first one leaves enough to win"],
      [
        "Comparison",
        `both versions in about ${total(SEALED)} new situations that nobody who worked on them has seen; a small lead counts as a tie`,
      ],
      ["Veto", "a statement that is wrong, or anything you ruled out"],
    ],
    first: ({ right, of, causes, begins }) =>
      `The first result was tried in ${of} situations of its use and handles ${right} of them.${causes ? ` Where it does not: ${causes}.` : ""}${begins ? " It is being worked over now." : ""}`,
    good: ({ right, of }) =>
      `The first result was tried in ${of} situations of its use and handles ${right} of them, so no second version is made. It is only being checked for statements that are wrong.`,
    tie: ({ won, lost, of }) =>
      `In ${of} new situations the second version handles ${won} that the first does not, and fails in ${lost} that the first handles. That is not enough for a gain.`,
    vetoed: () =>
      "The second version handles more situations, but something in it is wrong or was ruled out by you, and it could not be put right. So it does not count.",
    worse: (words) =>
      `The second version handles more situations, but both readers found that it keeps to "${words}" less well than the first one. What you asked of the form comes before any gain, so it does not count.`,
    unchanged: () => "Working the first result over changed nothing in it.",
    lost: () => "The second version did not come about.",
    short: () => "Too few new situations could be written to tell a gain from chance.",
    confirmed: ({ from, to, of }) =>
      `The gain is confirmed: of ${of} new situations the better version handles ${to}, the first one ${from}. The better result is yours. What worked is now tried on another task; that decides whether the Agent upgrades.`,
    gain: ({ from, to, of }) => `Of ${of} situations your result now handles ${to}, before ${from}`,
    improved: (gain, { from, to }) =>
      `**${gain}, and the Agent went from version ${from} to version ${to}.**`,
    better: (gain, { from }, why) =>
      `**${gain}; the Agent stays at version ${from}, because ${why}.**`,
    handover: (gain) => `**${gain}.**`,
    kept: ({ right, of }, { from }, corrected) =>
      `**Your result was already good: it handles ${right} of ${of} situations${corrected > 0 ? `, and ${corrected === 1 ? "one wrong statement in it was" : `${corrected} wrong statements in it were`} corrected` : ""}. The Agent stays at version ${from}.**`,
    rolled_back: ({ from }) =>
      `**No second version was shown to be better, so your first result stands and the Agent stays at version ${from}.**`,
    refused: ({ won, lost }) =>
      `Right in ${won} more situations, wrong in ${lost} that the first gets right: not enough`,
    vetoedShort: () => "Something in it is wrong or was ruled out by you",
    worseShort: (words) => `Both readers found that it keeps to "${words}" less well`,
    conclusionShort: () => "It comes to another conclusion than the one worked out separately",
    unchangedShort: () => "Handed back what was there already",
    how: () =>
      `The situations come from people who had only your message and the Workspace, each with the one thing that is right then. In every one ${READERS} readers who held nothing but the result said what they would do, and ${MARKERS} others said whether that is right. They did not know which version it came from, and a fault counts only when it was found again.`,
    sealed: ({ open }) =>
      `The figures in the card are for new situations. The ${open} from before were used to improve the result.`,
    rule: () =>
      `A gain takes at least ${AHEAD} more situations won than lost, and twice as many won as lost. Less than that also comes about when a text is only put into other words.`,
    promise: () => "They are a sample, and no promise for every other situation.",
    corrected: (n) =>
      `In the better result ${n === 1 ? "one statement was" : `${n} statements were`} found to be wrong or ruled out by you. ${n === 1 ? "It was" : "They were"} corrected or taken out, and another reader checked what was changed. The situations were counted before that.`,
    mended: () =>
      "The situations were counted before anything was corrected, and another reader checked each correction.",
    takenOut: "taken out",
    left: {
      missing:
        "The result does not say it; a result that is good already is only corrected, not extended",
      unclear:
        "The result says it, but it can be read otherwise; only wrong statements were corrected",
      there: "The result says it, but the readers did not find it",
      upheld: "Another reader found the statement in the result to be right, so it was left",
      failed: "The statement in the result is wrong, but no correction of it held up",
    },
    because: (cause, why) => `${cause}. ${why}.`,
  },
  zh: {
    heading: "怎么检验这份结果",
    step: "步骤",
    what: "做什么",
    steps: [
      [
        "初版",
        `放进约 ${total(OPEN)} 个使用情境里检验；情境由别人根据你的消息和 Workspace 写成，写的时候还没有人见过结果`,
      ],
      ["第二版", "只有初版还有足够的提高余地时才做"],
      [
        "比较",
        `两版都放进约 ${total(SEALED)} 个新情境，做结果的人都没有见过这些情境；领先很少时算打平`,
      ],
      ["否决", "有说错的地方，或有你明确不要的内容"],
    ],
    first: ({ right, of, causes, begins }) =>
      `初版放进 ${of} 个使用情境里检验，能应对 ${right} 个。${causes ? `应对不了的例如：${causes}。` : ""}${begins ? "现在开始改进。" : ""}`,
    good: ({ right, of }) =>
      `初版放进 ${of} 个使用情境里检验，能应对 ${right} 个，所以不再做第二版，只检查有没有说错的地方。`,
    tie: ({ won, lost, of }) =>
      `在 ${of} 个新情境里，第二版多应对了 ${won} 个初版应对不了的，也有 ${lost} 个初版能应对、它却应对不了，还不足以算提高。`,
    vetoed: () =>
      "第二版能应对更多情境，但其中有说错的地方，或有你明确不要的内容，而且没能改对，所以不算提高。",
    worse: (words) =>
      `第二版能应对更多情境，但两名读者都认为它不如初版符合你的要求「${words}」。你对形式的要求优先于任何提高，所以不算提高。`,
    unchanged: () => "重新加工之后，初版没有任何改动。",
    lost: () => "第二版没有做出来。",
    short: () => "写出来的新情境太少，分不清是提高还是碰巧。",
    confirmed: ({ from, to, of }) =>
      `提高已确认：${of} 个新情境里，更好的一版能应对 ${to} 个，初版 ${from} 个。更好的结果归你。接下来拿另一道题检验这次的做法，再决定 Agent 要不要升级。`,
    gain: ({ from, to, of }) => `${of} 个情境里，你的结果现在能应对 ${to} 个，初版 ${from} 个`,
    // The full stop stands outside: `。**` with a letter behind it does not close the bold.
    improved: (gain, { from, to }) => `**${gain}，Agent 从版本 ${from} 升级到版本 ${to}**。`,
    better: (gain, { from }, why) => `**${gain}；Agent 保持版本 ${from}，因为${why}**。`,
    handover: (gain) => `**${gain}**。`,
    kept: ({ right, of }, { from }, corrected) =>
      `**你的结果本来就很好：${of} 个情境里能应对 ${right} 个${corrected > 0 ? `，其中 ${corrected} 处说错的地方已经改正` : ""}；Agent 保持版本 ${from}**。`,
    rolled_back: ({ from }) =>
      `**没有哪个第二版被证明更好，所以以初版结果为准，Agent 保持版本 ${from}**。`,
    refused: ({ won, lost }) => `多应对 ${won} 个情境，也有 ${lost} 个初版能应对而它不能，还不够`,
    vetoedShort: () => "其中有说错的地方，或有你明确不要的内容",
    worseShort: (words) => `两名读者都认为它不如初版符合「${words}」`,
    conclusionShort: () => "它得出的结论与另外独立算出的不同",
    unchangedShort: () => "交回的就是已有的一版",
    how: () =>
      `情境由只看过你的消息和 Workspace 的人写成，每个情境都写明了那时唯一正确的做法。每个情境由 ${READERS} 名手里只有结果的读者说出自己会怎么做，再由另外 ${MARKERS} 人判断对不对。他们不知道那句话出自哪一版，被判为错的还要经过复核才算。`,
    sealed: ({ open }) => `卡片里的数字来自新的情境；之前的 ${open} 个已经用来改进结果。`,
    rule: () =>
      `至少要多应对 ${AHEAD} 个情境，而且多应对的至少是少应对的两倍，才算提高。差距比这更小时，只把同一篇文字换个说法也会出现。`,
    promise: () => "这些情境只是抽样，不保证其他情境。",
    corrected: (n) =>
      `更好的结果里有 ${n} 处说错了或是你明确不要的，已经改正或删去，并由另一人核对了改动的地方。情境是改正之前数的。`,
    mended: () => "情境是改正之前数的，每处改正都由另一人核对过。",
    takenOut: "已删去",
    left: {
      missing: "结果里没有写；本来就很好的结果只改错，不增补",
      unclear: "结果里写了，但可能被理解成别的意思；这次只改说错的地方",
      there: "结果里写了，只是读者没有找到",
      upheld: "另一名读者核对后认为结果里的说法没有错，所以没有改",
      failed: "结果里的说法是错的，但没能改对",
    },
    because: (cause, why) => `${cause}。${why}。`,
  },
};

const titles = (moments, read, mark, second, veto) => {
  const steps = {
    moments,
    openread: read,
    sealedread: read,
    openmark: mark,
    sealedmark: mark,
    opensecond: second,
    sealedsecond: second,
    veto,
  };
  return Object.fromEntries(Object.entries(steps).map(([step, title]) => [step, () => title]));
};
/** What the user sees somebody is there for. */
export const MOMENT_TITLES = {
  en: titles(
    "Write situations to try the result in",
    "Use the result in many situations",
    "Check what the readers would do",
    "Look again at what was called wrong",
    "Look for wrong statements",
  ),
  zh: titles(
    "编写检验结果用的情境",
    "在各种情境里使用结果",
    "判断读者的做法对不对",
    "复核被判为错的做法",
    "查找说错的地方",
  ),
};
/** How his own instructions begin; none of them says which version he has before him. */
export const MOMENT_PARTS = {
  en: {
    moments: "Write moments in which the result is used",
    use: "Say what you do, with only this in hand",
    mark: "Say who gets it right",
    second: "Look once more at these sentences",
    veto: "Find what is false or was ruled out",
  },
  zh: {
    moments: "编写会用到这份结果的情境",
    use: "只凭手里的东西，说出你会怎么做",
    mark: "判断谁做得对",
    second: "再看一遍这些句子",
    veto: "找出说错的或用户明确不要的地方",
  },
};

/** What the user is shown before the work, in place of a standard with points. */
export function testPlan(lang) {
  const t = TEXT[lang];
  return [
    `**${t.heading}**`,
    "",
    `| ${t.step} | ${t.what} |`,
    "| --- | --- |",
    ...t.steps.map(([step, what]) => `| ${step} | ${what} |`),
  ].join("\n");
}

/** Why a round did not count, for a message of its own. */
const refusal = (c, round, t) =>
  round.unchanged
    ? t.unchanged()
    : round.lost
      ? c.short
        ? t.short()
        : t.lost()
      : answerOn(c, round).left
        ? t.vetoed()
        : wishLost(c, round)
          ? t.worse(wishLost(c, round))
          : t.tie(round.tally);
const answerOn = (c, { step }) => c.confirmations.find((x) => x.step === step);
/** The wish of the user's a version lost its gain to, in his words. */
const wishLost = (c, { step, tally }) =>
  isGain(tally) ? answerOn(c, { step }).worse?.[step]?.[0].words : undefined;

/** What there is to tell by now of a result measured by moments. `causes` are sentences to choose from. */
export function momentNews(run, c, causes) {
  const t = TEXT[run.language];
  const news = [];
  const { moments } = c.first;
  if (c.then === "correct") news.push({ id: "first", wakes: true, text: t.good(moments) });
  else
    news.push({
      id: "first",
      wakes: true,
      text: t.first({ ...moments, causes, begins: !c.rounds?.some((r) => r.scored) }),
    });
  for (const round of c.rounds ?? [])
    // How the last one ended stands in the report that comes with it.
    if (round.scored && !round.helped && !c.limit)
      news.push({ id: `round-0-${round.n}`, wakes: true, text: refusal(c, round, t) });
  if (c.gain) {
    const handover = Boolean(run.better);
    news.push({
      id: handover ? "handover" : "confirmed-0",
      text: t.confirmed(c.gain.situations),
      ...(handover ? { wakes: true, handover } : {}),
    });
  }
  return news;
}

/** The versions of the chart: the first result and every second version there was. */
export const momentPoints = (c) => [
  { n: 0, step: c.base },
  ...(c.rounds ?? [])
    .filter((r) => r.scored && !r.lost)
    .map((round) => ({ n: round.n, step: round.step, round })),
];

/** How many situations each of them handles; null for one that nobody was tried with. */
export function situationsOf(c) {
  const points = momentPoints(c);
  const counted = (c.rounds ?? []).filter((r) => r.tally);
  const last = counted.find((r) => r.step === c.gain?.step) ?? counted.at(-1);
  if (last)
    return {
      passed: points.map((p) => (p.round ? (p.round.passed?.to ?? null) : last.passed.from)),
      total: last.tally.of,
    };
  const { right, of } = c.first.moments;
  return { passed: points.map(() => right), total: of };
}

/** The versions that did not count, `[n, reason]`. */
export function momentRefusals(c, lang) {
  const t = TEXT[lang];
  return momentPoints(c).flatMap(({ n, round }) => {
    if (!round || round.helped) return [];
    if (round.unchanged) return [[n, t.unchangedShort()]];
    const { left, conclusion } = answerOn(c, round);
    const wish = wishLost(c, round);
    const why = conclusion
      ? t.conclusionShort()
      : left
        ? t.vetoedShort()
        : wish
          ? t.worseShort(wish)
          : t.refused(round.tally);
    return [[n, why]];
  });
}

/** Words of a result as they are quoted: without the marks a list, a table or bold type is made of. */
const quoted = (text) => {
  const plain = text
    .replace(/\*\*|`/g, "")
    .replace(/\s*\|\s*/g, " ")
    .replace(/^\s*([-*+]|\d+[.)]|#+)\s+/, "")
    .trim();
  return plain.length > MOST_QUOTED ? `${plain.slice(0, MOST_QUOTED - 1).trimEnd()}…` : plain;
};
const MOST_QUOTED = 160;

/**
 * What became of the situations a first result that was good already does not handle: each place that
 * was put right with its wording before and after, and every other one with why it was left.
 */
export function momentsLeft(c, lang) {
  const t = TEXT[lang];
  const { corrected = [], left = [] } = c.became ?? {};
  return {
    corrected: corrected.map(({ situation, why, before, after }) => ({
      what: situation ?? why,
      before: quoted(before),
      after: quoted(after) || t.takenOut,
    })),
    left: left.map(({ cause, why }) => t.because(cause, t.left[why])),
  };
}

/** The sentence above the card. `why` says why the version stays although the result is better. */
export function momentHeadline(run, c, part, why) {
  const t = TEXT[run.language];
  if (c.gain) {
    const gain = t.gain(c.gain.situations);
    if (part === "handover") return t.handover(gain);
    return run.outcome === "improved"
      ? t.improved(gain, run.agent)
      : t.better(gain, run.agent, why());
  }
  if (run.outcome === "kept") {
    const { wrong = 0 } = c.confirmations[0];
    return t.kept(c.first.moments, run.agent, c.corrected ? wrong : 0);
  }
  return t.rolled_back(run.agent);
}

/** How it was checked, for the fold below the card. */
export function momentDetails(run, c) {
  const t = TEXT[run.language];
  const counted = (c.rounds ?? []).some((r) => r.tally);
  const last = c.rounds?.at(-1);
  const { wrong } = (c.gain && answerOn(c, c.gain)) || {};
  return [
    t.how(),
    counted && t.sealed({ open: c.first.moments.of }),
    counted && t.rule(),
    !c.gain && last?.lost && refusal(c, last, t),
    wrong > 0 && t.corrected(wrong),
    c.became?.corrected.length > 0 && t.mended(),
    t.promise(),
  ].filter(Boolean);
}
