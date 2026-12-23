/**
 * How the settings search reads a query. It is read as written first. Only when that names no row is
 * it read for what it is about: what is to be done ("修改密码", "check for updates") says nothing
 * about where, so those words are set aside, and every word that is left has to be the row's. A query
 * that still names nothing is read loosely, by a whole word at either end of it, and at last as
 * mistyped. Each reading counts only when the one before it found nothing, so a guess never stands
 * beside an answer.
 */

/** What is to be done, and how one asks for it. The longest first: "更改" before "改". */
const ACTIONS =
  "怎么样 怎么 怎样 如何 切换到 切换成 切换为 更换成 更换为 修改成 修改为 更改成 更改为 设置成 设置为 调整到 调整为 改成 改为 换成 换到 调成 调到 设成 设为 修改 更改 改变 更换 切换 变更 设置 设定 配置 调整 调节 打开 开启 启用 关闭 关掉 禁用 停用 取消 添加 新增 增加 新建 创建 删除 移除 清除 清空 清理 查看 检查 管理 选择 忘记 找回 重设 我的 改 换 开 关 加 删 设 查 看 选 调".split(
    " ",
  );
/** What ends a query without narrowing it. */
const ENDINGS = "在哪里 在哪儿 在哪 设置 选项 开关 功能 方式 界面 页面 管理 一下".split(" ");
/** The same two, in English, wherever they stand. */
const ASIDES = new Set(
  (
    "a an the my to for of on off in and how do does i can where is " +
    "change set setup configure edit switch turn open close enable disable add new create delete " +
    "remove check view see show hide choose select find forgot forget manage use " +
    "setting settings option options page"
  ).split(" "),
);

const HAN = /\p{Script=Han}/u;
const PARTS = /\p{Script=Han}+|[^\p{Script=Han}\P{L}]+|\p{N}+/gu;

const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/帐/g, "账");

/** Without case, spaces, hyphens and underscores: "Log out", "log-out" and "logout" are one word. */
export const fold = (text: string) => plain(text).replace(/[\s_-]+/g, "");

/** An English word without its plural. */
const stem = (word: string) => (word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word);

/** The runs of Chinese and the single words of anything else. */
const partsOf = (text: string) => (plain(text).match(PARTS) ?? []).map(stem);

/** A Chinese phrase without what is to be done at its start and what ends it; two characters stay. */
function subject(phrase: string): string {
  let rest = phrase;
  for (;;) {
    const long = (word: string) => rest.length - word.length >= 2;
    const start = ACTIONS.find((word) => rest.startsWith(word) && long(word));
    const end = start ?? ENDINGS.find((word) => rest.endsWith(word) && long(word));
    if (end === undefined) return rest;
    rest = start !== undefined ? rest.slice(start.length) : rest.slice(0, -end.length);
  }
}

/** What the query is about, word by word. Of words that all say what to do, all stay. */
export function aboutOf(query: string): readonly string[] {
  const parts = plain(query).match(PARTS) ?? [];
  const about = parts.filter((part) => !ASIDES.has(part));
  return (about.length > 0 ? about : parts).map((part) =>
    HAN.test(part) ? subject(part) : stem(part),
  );
}

/** A name's words, apart. */
export type Phrase = readonly string[];
export const phraseOf = (text: string): Phrase => plain(text).split(/[\s_-]+/);
/** Whether a name holds a folded query: within one of its words, or in several from the start of one. */
export const phraseHolds = (phrase: Phrase, query: string) =>
  phrase.some((word, i) => word.includes(query) || phrase.slice(i).join("").startsWith(query));

/** A row's own words, and those of the place it is on. */
export interface Vocabulary {
  /** Each name and synonym, by its words. */
  phrases: readonly Phrase[];
  /** Their single words. */
  words: ReadonlySet<string>;
  around: ReadonlySet<string>;
}

export function vocabularyOf(own: readonly string[], place: readonly string[]): Vocabulary {
  return {
    phrases: own.map(phraseOf),
    words: new Set(own.flatMap(partsOf)),
    around: new Set(place.flatMap(partsOf)),
  };
}

const holds = (words: ReadonlySet<string>, part: string) =>
  [...words].some((word) => (HAN.test(part) ? word.includes(part) : word.startsWith(part)));

/** Whether every part is the row's, or its place's, and one at least its own. */
export const isAbout = (row: Vocabulary, about: readonly string[]) =>
  about.some((part) => holds(row.words, part)) &&
  about.every((part) => holds(row.words, part) || holds(row.around, part));

/**
 * How long a word of the row's stands at either end of what the query is about, 0 for none. What it
 * leaves is a word of its own: "通知声音" is about 通知, "机器人" is not about 机器. An English word
 * counts whole, from four letters.
 */
export function looselyAbout(row: Vocabulary, about: readonly string[]): number {
  let longest = 0;
  for (const part of about)
    for (const word of row.words) {
      const fits = HAN.test(part)
        ? HAN.test(word) &&
          word.length >= 2 &&
          part.length - word.length >= 2 &&
          (part.startsWith(word) || part.endsWith(word))
        : part.length >= 4 && part === word;
      if (fits) longest = Math.max(longest, word.length);
    }
  return longest;
}

/** One letter missing, too many, wrong, or two in each other's place. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  const rest = (s: string, from: number) => s.slice(from);
  return (
    rest(a, at + 1) === rest(b, at + 1) ||
    rest(a, at + 1) === rest(b, at) ||
    rest(a, at) === rest(b, at + 1) ||
    (a[at] === b[at + 1] && a[at + 1] === b[at] && rest(a, at + 2) === rest(b, at + 2))
  );
}

/**
 * Whether the query is the row's words mistyped: an English word of five letters or more with one
 * slip, or Chinese of the same sound (`initials`) with one character another ("快捷健", "通之").
 */
export function mistyped(
  row: Vocabulary,
  about: readonly string[],
  initials: (text: string) => string,
): boolean {
  const near = (part: string, word: string) => {
    if (!HAN.test(part)) return part.length >= 5 && !HAN.test(word) && oneSlip(part, word);
    if (part.length < 2 || part.length !== word.length) return false;
    const other = [...part].filter((ch, i) => ch !== word[i]).length;
    return other === 1 && initials(part) === initials(word);
  };
  return about.length > 0 && about.every((part) => [...row.words].some((word) => near(part, word)));
}
