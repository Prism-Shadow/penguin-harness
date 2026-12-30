// What the main Agent copies to the user. The turn that asks for it has everything of ours first and
// the text last, between two rows of dashes with nothing behind it: a model that copies on past the
// end of the text then has nothing left to copy. What else came along is looked for all the same: a
// line of our own, or a figure or a claim that the run never gave, must not stand in the chat as if
// it came from the run.

const ROW = "-".repeat(10);
/** Said where the text is the whole message; only there does another line count as too much. */
const ALONE = "with nothing before or after it";

/** `parts` as the text of a turn, behind `before`; `open` when the turn goes on behind them. */
export const toCopy = (before, parts, { open = false } = {}) =>
  [
    `${before}${
      open
        ? "First of all write to the user exactly what stands below between the two rows of dashes, without the dashes. Then go on."
        : `Your message to the user is exactly what stands below between the two rows of dashes, without the dashes and ${ALONE}. It is your only message in this turn: call nothing, and end your turn with it.`
    }`,
    ROW,
    parts.filter(Boolean).join("\n\n"),
    ROW,
  ].join("\n");

/** What a turn says to the main Agent, and what it is to copy; no text where it has none. */
function halves(turn) {
  const [, before, text] = new RegExp(`^([^]*?)^${ROW}\\n([^]*)\\n${ROW}\\s*$`, "m").exec(turn) ?? [
    "",
    turn,
    "",
  ];
  return { before, text };
}

/** Letters and digits alone: how a line is wrapped or set in bold makes it no other line. */
const bare = (text) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
const sentencesIn = (text) => text.match(/[^]+?(?:[。！？]+|[.!?;:]+(?=\s|$)|$)\s*/gu) ?? [];
const FIGURE = /\d+(?:[.,]\d+)*/g;
/** A pattern whose word limits count every script's letters: "Workspace里" has none after the "e". */
const pattern = (flags, ...parts) =>
  new RegExp(
    parts
      .join("|")
      .replaceAll("\\W", "[^\\p{L}\\p{N}_]")
      .replaceAll("<<", "(?<![\\p{L}\\p{N}_])")
      .replaceAll(">>", "(?![\\p{L}\\p{N}_])"),
    flags,
  );
const NEGATION = pattern("giu", "<<(?:not|no|never|none|cannot)>>", "n['’]t>>", "[不没未无]");
const PLACE = pattern(
  "iu",
  "`",
  "(?:^|[\\s(（：:])[~.]?/[\\p{L}\\p{N}_]",
  "[\\p{L}\\p{N}_][/\\\\][\\p{L}\\p{N}_]+[/\\\\]",
  "<<[\\p{L}\\p{N}_\\-]+\\.(?!\\p{N})[a-z][\\p{L}\\p{N}_]{0,5}>>",
);
/** Words that make a line one about the result, the score, the checks or the upgrade; wide on purpose. */
const ABOUT = pattern(
  "iu",
  "<<(?:results?|answer|version|upgrad|scor|points?>>|check|test|verif|confirm|judg|review|improv|better|best|correct|right|wrong|error|mistake" +
    "|fix|fail|pass|lesson|skill|agent|round|files?>>|workspace|card|block|evolution|rsi|loop|message|turn|instruct|copy|report|finish|done|complet" +
    "|ready|success|works>>|worked|working|reliab|accura|quality|guarant|safe)",
  "结果|答案|版|升级|分数|得分|评分|打分|满分|评委|检查|核对|检验|校验|验证|测试|确认|改进|提高|提升|优化|更好|最好|正确|准确|可靠|无误|错|对了|不对",
  "修复|修正|通过|失败|成功|完成|经验|技能|轮|文件|工作区|卡片|块|进化|消息|报告|指令|结束|保证",
);
/** Talk: a greeting, thanks, "here it is", what the Agent does now, or that the user may go on. */
const TALK = pattern(
  "iu",
  "^\\W*(?:hi|hello|hey|thanks|thank you|sure|ok|okay|of course|got it|understood|nice to|glad to|you['’]re welcome)>>",
  "^\\W*(?:here(?: is| are|['’]s)|below (?:is|are))>>",
  "<<I(?:['’]m| am|['’]ll| will)>>|<<you can (?:keep|go on|continue|carry on|still)>>|<<let me know>>|<<feel free>>",
  "^\\W*(?:你好|您好|谢谢|感谢|好的|收到|没问题|当然|以下是|下面是|这是)|我(?:会|这就|正在|继续|先)",
  "可以(?:继续|随时).*(?:聊|说|交流|对话|交谈)|告诉我即可|随时告诉我",
);

/** The share of the pairs of letters of `a` that `b` has, too. */
function shared(a, b) {
  const pairs = (text) => Array.from({ length: text.length - 1 }, (_, i) => text.slice(i, i + 2));
  const has = new Set(pairs(b));
  const own = pairs(a);
  return own.length === 0 ? 0 : own.filter((p) => has.has(p)).length / own.length;
}
/** From here on a line is one of the text in other words. */
const ALIKE = 0.55;
/** So many letters tell a sentence of ours, and a line that stands there twice, from chance. */
const [OURS, TWICE] = [24, 12];
/** A few words beside the text do no harm; more than this is a message of its own. */
const [MOST_SENTENCES, MOST_LETTERS] = [2, 200];
const timesIn = (text, part) => text.split(part).length - 1;

/**
 * What a message had beside the text `turn` gave to copy, line by line. Whoever checks a run from
 * outside goes by the same definition, with the same examples (`test/stray-line-cases.json`):
 * - `ours`: words of the turn itself, which are for the main Agent alone
 * - `changed`: a line of the text with another figure or a negation more or less; `text` is how it
 *   should read
 * - `again`: a line of the text once too often
 * - `added`: a line with a figure of its own or a path, or that says something about the matter, the
 *   result or the run
 * - `words`: a greeting or other talk, a few words of it; they do no harm
 * Where the text was not to stand alone, only the first counts.
 */
export function strayLines(turn, message) {
  const { before, text } = halves(turn);
  const rules = sentencesIn(before)
    .map(bare)
    .filter((s) => s.length >= OURS);
  const alone = text !== "" && before.includes(ALONE);
  const [whole, said, known] = [bare(text), bare(message), new Set(text.match(FIGURE) ?? [])];
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(bare)
    .sort((a, b) => b.length - a.length);
  const found = message.split("\n").flatMap((full) => {
    const line = full.trim();
    const own = bare(line);
    if (!own) return [];
    if (rules.some((rule) => own.includes(rule))) return [{ kind: "ours", line }];
    if (!alone) return [];
    if (own.length >= TWICE && whole.includes(own) && timesIn(said, own) > timesIn(whole, own))
      return [{ kind: "again", line }];
    const inside = lines.find((l) => bare(l).length >= TWICE && line.includes(l));
    const rest = inside ? line.replace(inside, "").trim() : line;
    if (whole.includes(bare(rest))) return [];
    const strange = (rest.match(FIGURE) ?? []).some((f) => !known.has(f));
    const near = inside
      ? null
      : lines
          .map((l) => ({ l, share: Math.min(shared(own, bare(l)), shared(bare(l), own)) }))
          .reduce((a, b) => (b.share > a.share ? b : a));
    if (near && near.share >= ALIKE) {
      const turned = line.match(NEGATION)?.length !== near.l.match(NEGATION)?.length;
      return strange || turned ? [{ kind: "changed", line, text: near.l }] : [];
    }
    const talk = sentencesIn(rest)
      .filter(bare)
      .every((sentence) => TALK.test(sentence));
    const tells = strange || !talk || ABOUT.test(rest) || PLACE.test(rest);
    return [{ kind: tells ? "added" : "words", line: rest }];
  });
  const few = found.filter(({ kind }) => kind === "words").map(({ line }) => line);
  const much =
    few.flatMap(sentencesIn).filter(bare).length > MOST_SENTENCES ||
    few.join("").length > MOST_LETTERS;
  return much ? found.map((f) => (f.kind === "words" ? { ...f, kind: "added" } : f)) : found;
}
