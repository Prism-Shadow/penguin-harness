// When an output gives an expected value. Whoever checks a run from outside has the same rule in
// code of his own, and both run through the same examples (`test/answer-rule-cases.json`).

/** So much of an output is read and put on record. */
export const READ = 4000;

export const plain = (text) =>
  String(text).normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

const NUMBER = /\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d+(?:\.\d+)?/g;
const toNumber = (raw) => Number(raw.replaceAll(",", ""));
export const numbersIn = (text) => (plain(text).match(NUMBER) ?? []).map(toNumber);

/** A value as a number when it is one, whatever currency or unit stands beside it; else null. */
function asNumber(value) {
  const text = plain(value);
  const found = text.match(NUMBER) ?? [];
  return found.length === 1 &&
    /^[-+$€£¥]*[\d.,]+\s*(%|[a-z]{1,3}|\p{Script=Han}{1,2})?$/u.test(text)
    ? toNumber(found[0])
    : null;
}

const close = (a, b) => Math.abs(a - b) < 0.005;

export const sameValue = (a, b) => {
  const [x, y] = [asNumber(a), asNumber(b)];
  return x !== null && y !== null ? close(x, y) : plain(a) === plain(b);
};

const UNIT =
  /^[^\S\n]*(?:[%‰°$€£¥]|(?:usd|eur|gbp|cny|rmb|yuan|dollars?|euros?|pounds?|cents?|km|cm|mm|m|miles?|mi|kg|g|lbs?|t|ml|l|h|hrs?|hours?|mins?|minutes?|s|secs?|seconds?|days?|weeks?|months?|years?)(?!\p{L})|元|块|角|分|小时|秒|天|日|周|月|年|公里|千米|厘米|毫米|米|公斤|千克|克|斤|吨|升)/u;

/**
 * What a whole number may number, by what stands before it: the same word, the same Chinese
 * character, or nothing at the start of a line. Null for one with a unit, or behind anything else.
 */
function rowOf(before, after) {
  if (UNIT.test(after)) return null;
  if (/(^|\n)\s*[([]?\s*$/.test(before)) return /^[^\S\n]*[.)\]、:]/.test(after) ? "line" : null;
  const [, word] = /(\p{Script=Han}|[^\P{L}\p{Script=Han}]+)[^\S\n]*$/u.exec(before) ?? [];
  return word ? `word ${word}` : null;
}

/** Marks the numbers that count up, 1 and 2 or any three, among those that may number the same. */
function countUp(row) {
  let last = null;
  row.forEach((n, i) => {
    const [one, two] = [row[i + 1]?.value, row[i + 2]?.value];
    const begins = one === n.value + 1 && (n.value === 1 || two === n.value + 2);
    if (last !== null ? n.value === last + 1 || begins : begins) {
      n.label = true;
      last = n.value;
    }
  });
}

/** The numbers of a text with their places; a `label` only numbers an item. */
function placesOf(text) {
  const places = [...text.matchAll(NUMBER)].map(({ 0: raw, index }) => ({
    value: toNumber(raw),
    at: index,
    end: index + raw.length,
    whole: /^\d+$/.test(raw),
  }));
  const rows = {};
  for (const n of places.filter((p) => p.whole)) {
    const before = text.slice(0, n.at);
    if (/[#第][^\S\n]*$/.test(before)) n.label = true;
    else {
      const row = rowOf(before, text.slice(n.end));
      if (row) (rows[row] ??= []).push(n);
    }
  }
  Object.values(rows).forEach(countUp);
  return places;
}

const TOTAL = /\b(?:total|combined|altogether|overall|in all|sum)\b|合计|共计|总|一共/;
const ONE_ITEM =
  /\b(?:first|second|third|each|every|per|one of)\b|\b(?:ticket|order|item|booking|request|number|no\.?)\s*#?\d|第|每/;

/** Where the text about a labelled item ends, `from` behind the label. */
function endOfItem(text, from) {
  const rest = text.slice(from);
  const own = /^[^\S\n]*[.)\]、:]/.exec(rest)?.[0].length ?? 0;
  const word = rest.search(TOTAL);
  const end = word < 0 ? rest.length : word;
  let open = 0;
  for (let i = own; i < end; i += 1) {
    const c = rest[i];
    if (/[\n;。！？!?]/.test(c) || (c === "." && /^\s|^$/.test(rest.slice(i + 1, i + 2))))
      return from + i;
    if (c === "(") open += 1;
    else if (c === ")" && (open -= 1) < 0) return from + i;
  }
  return from + end;
}

/** The parts of a text that are about one item each, where it names a total outside them; else none. */
function itemsBesideTotal(text, places) {
  const labels = places.filter((p) => p.label);
  if (labels.length < 2) return [];
  const items = labels.map(({ at, end }, i) => [
    at,
    Math.min(endOfItem(text, end), labels[i + 1]?.at ?? Infinity),
  ]);
  const inItem = (at) => items.some(([from, to]) => at >= from && at < to);
  const named = [...text.matchAll(new RegExp(TOTAL, "g"))].some(
    ({ 0: word, index }) =>
      !inItem(index) &&
      places.some((p) => {
        const gap = p.at - (index + word.length);
        return !p.label && !inItem(p.at) && gap >= 0 && gap < 30;
      }),
  );
  return named ? items : [];
}

/**
 * Whether an output says a value: a text word for word, a number as a number of its own that does
 * more than number an item. `what` it is matters where the output has several items and a total: the
 * figure of one of them is not the total.
 */
export function says(output, value, what = "") {
  const number = asNumber(value);
  if (number === null) return plain(output).includes(plain(value));
  const text = String(output).replaceAll("№", "#").normalize("NFKC").toLowerCase();
  const places = placesOf(text);
  const asked = plain(what);
  const total = TOTAL.test(asked) && !ONE_ITEM.test(asked);
  const items = total ? itemsBesideTotal(text, places) : [];
  return places.some(
    (p) =>
      !p.label && close(p.value, number) && !items.some(([from, to]) => p.at >= from && p.at < to),
  );
}
