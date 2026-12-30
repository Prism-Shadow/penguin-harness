// What must not stay in something the Agent keeps from a task of the user's. A script knows contact
// data, keys, numbers of accounts, addresses inside a network and paths of a computer by their
// form; names it does not, so two subagents look for those. A place found is replaced everywhere at
// once, and the tests then show whether the program still does what it did.

/** Forms that are private wherever they stand. */
const ANYWHERE = [
  /[\w.+-]+@(?!example\.|\S*\.example\b)[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi,
  /(?<![\d.])(?:\+?86[- ]?)?1[3-9]\d[- ]?\d{4}[- ]?\d{4}(?![\d.])/g,
  /(?<![\d.])(?:\+\d{1,3}[- ])?\(?[2-9]\d{2}\)?[- ](?!555-01)\d{3}-\d{4}(?![\d.])/g,
  /\b(?:sk|pk|rk|ghp|gho|ghs|xox[abprs]|AKIA|AIza)[-_]?[\w-]{16,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  /(?:api[_-]?key|access[_-]?token|secret|password|passwd|密码|口令)["']?\s*[:=：]\s*["']?[^\s"',;]{6,}/gi,
  /(?<![\d.])(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})(?![\d.])/g,
  /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:internal|intranet|corp|lan|local)\b(?!\s*\()/gi,
  /\/(?:home|Users)\/(?!user\b|you\b|name\b)[^\s/"'`<>:]+[^\s"'`<>:]*/g,
  /\b[A-Z]:\\+Users\\+[^\s\\"'`<>]+[^\s"'`<>]*/gi,
];
/** Numbers of cards, accounts and people; in a program a long number is a constant. */
const IN_WORDS = [/(?<![\d.])\d(?:[ -]?\d){11,18}[\dXx]?(?![\d.])/g];

/** Every private thing in a text a script can tell by its form, each once. */
export const privateIn = (text, program = false) => [
  ...new Set(
    [...ANYWHERE, ...(program ? [] : IN_WORDS)].flatMap((form) =>
      [...text.matchAll(form)].map(([found]) => found),
    ),
  ),
];

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A name of letters is replaced where it stands as a word: "Li" is no part of "List". */
const asWord = (words) => {
  const before = /^[A-Za-z0-9]/.test(words) ? "(?<![A-Za-z0-9])" : "";
  const after = /[A-Za-z0-9]$/.test(words) ? "(?![A-Za-z0-9])" : "";
  return new RegExp(`${before}${escaped(words)}${after}`, "g");
};
/** Whether something stands in a text the way `replaced` would find it. */
export const standsIn = (text, words) => asWord(words).test(text);
/**
 * A text with every private thing of a list `[{ words, instead }]` replaced, one after the other:
 * somebody later in it saw what those before him had put in.
 */
export const replaced = (text, list) =>
  list.reduce((clean, { words, instead }) => clean.replace(asWord(words), () => instead), text);
/** A whole name goes before a part of it. */
export const longestFirst = (list) => [...list].sort((a, b) => b.words.length - a.words.length);

/** Reads what a subagent named as private: `{ list }`, or `{ errors }` for him to act on. */
export function readPrivate(value, text, file) {
  if (!Array.isArray(value))
    return { errors: [`${file} needs a list \`private\`, empty when there is nothing private`] };
  const errors = value.flatMap(({ words, instead } = {}, i) => {
    const at = `${file}: private[${i}]`;
    if (typeof words !== "string" || words.trim().length < 2)
      return [`${at}.words must be what is private, copied exactly`];
    if (typeof instead !== "string" || instead.trim() === "" || standsIn(instead, words))
      return [`${at}.instead must be something neutral of the same kind`];
    return standsIn(text, words) ? [] : [`${at}.words do not stand in the Skill`];
  });
  return errors.length > 0
    ? { errors }
    : { list: longestFirst(value.map(({ words, instead }) => ({ words, instead }))) };
}
