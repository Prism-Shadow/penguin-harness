// Whether a text is in the script the user writes in: what is kept or told is for them to read, and
// the background agent falls into another language after reading pages or older habits. The script is
// what can be told from the letters; that an English text is not German it cannot tell.
const SCRIPTS = [
  /\p{Script=Latin}/gu,
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu,
  /\p{Script=Hangul}/gu,
  /\p{Script=Cyrillic}/gu,
  /\p{Script=Arabic}/gu,
  /\p{Script=Devanagari}/gu,
  /\p{Script=Thai}/gu,
];
/** A word of Latin letters is as long as about four characters of the others. */
const LATIN = 4;

const count = (text) =>
  SCRIPTS.map((re, i) => (text.match(re)?.length ?? 0) / (i === 0 ? LATIN : 1));

/**
 * Names and code are in Latin letters in every language, so a text for a user of another script only
 * has to have some of theirs, and one for a user of Latin letters no script that they did not use.
 */
export function inTheirScript(text, messages) {
  const said = count(messages.map((m) => m.text).join("\n"));
  const most = Math.max(...said);
  const theirs = said.indexOf(most);
  const has = count(text);
  if (most === 0) return true;
  return theirs === 0 ? has.every((n, i) => n === 0 || said[i] > 0) : has[theirs] > 0;
}
