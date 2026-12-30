// Whether the trials of a set differ enough to say anything about input nobody has thought of. A
// result can learn the wording of a set instead of the task: it then gains on every trial that is
// put the same way and loses on real input. So the script compares how the inputs are put, with the
// figures taken out, before a set counts: within what one author hands in, within what is sealed,
// and between what is sealed and what is open. It looks at inputs only, never at a result.

/** Two inputs are put in the same form from here on; two are nearly the same from there on. */
const SAME_FORM = 0.3;
const NEARLY_SAME = 0.5;
/**
 * The most trials of a set that may share one form, or that may nearly repeat another one: the
 * most there was in the sets of twelve runs that told a better result from one that was not (0.21
 * and 0.11), rounded up. Nothing in a run may move it.
 */
const MOST_ALIKE = 0.25;
/** Below that many words an input is a value, and values may well look alike. */
const FEWEST_WORDS = 4;

const FIGURE =
  /\d+(?:[.,:/]\d+)*|[一两二三四五六七八九十百千半]+|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|half)\b/g;
/** What stands in data and in commands, where every correct input has the same form. */
const DATA = /[{}[\]<>=;|\t]|,\S*,\S*,/;

const isHan = (word) => /\p{Script=Han}/u.test(word);
const wordsOf = (text) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(FIGURE, " # ")
    .match(/#|\p{Script=Han}|\p{L}[\p{L}\p{M}_'’-]*/gu) ?? [];

/** How an input is put, as the set of its short sequences of words; null for data. */
function formOf({ stdin }) {
  const text = stdin.join(" ");
  const words = wordsOf(text);
  if (DATA.test(text) || words.filter((w) => w !== "#").length < FEWEST_WORDS) return null;
  const n = words.filter(isHan).length * 2 > words.length ? 3 : 2;
  const form = new Set();
  for (let i = 0; i === 0 || i + n <= words.length; i++) form.add(words.slice(i, i + n).join(" "));
  return form;
}

function likeness(a, b) {
  if (!a || !b) return 0;
  let shared = 0;
  for (const part of a) if (b.has(part)) shared += 1;
  return shared / (a.size + b.size - shared);
}

/** For every trial, the places of those it is alike to at least `from`, itself left out. */
const likeEach = (forms, from) =>
  forms.map((a, i) => forms.flatMap((b, k) => (k !== i && likeness(a, b) >= from ? [k] : [])));
const mostOf = (count) => Math.max(3, Math.floor(count * MOST_ALIKE));

/**
 * What is wrong with the forms of a set, for its author: `{ alike }`, some inputs as they came, or
 * null when it is varied enough.
 */
export function alikeIn(trials) {
  const forms = trials.map(formOf);
  const most = mostOf(trials.length);
  const same = likeEach(forms, SAME_FORM);
  const biggest = same.reduce((a, b, i) => (b.length + 1 > a.length ? [i, ...b] : a), []);
  if (biggest.length > most) return { alike: biggest.map((i) => trials[i].stdin.join(" / ")) };
  const twins = likeEach(forms, NEARLY_SAME).flatMap((others, i) => (others.length > 0 ? [i] : []));
  return twins.length > most ? { alike: twins.map((i) => trials[i].stdin.join(" / ")) } : null;
}

/** A set without the trials that nearly repeat one before them or one of `open`. */
export function distinct(trials, open = []) {
  const known = open.map(formOf);
  return trials.filter((t) => {
    const form = formOf(t);
    if (known.some((k) => likeness(form, k) >= NEARLY_SAME)) return false;
    known.push(form);
    return true;
  });
}

/** A set in which no form has more than its share: the latest of the biggest group go first. */
export function balanced(trials) {
  const kept = [...trials];
  for (;;) {
    const same = likeEach(kept.map(formOf), SAME_FORM);
    const biggest = same.reduce((a, b, i) => (b.length + 1 > a.length ? [i, ...b] : a), []);
    if (biggest.length <= mostOf(kept.length)) return kept;
    kept.splice(Math.max(...biggest), 1);
  }
}
