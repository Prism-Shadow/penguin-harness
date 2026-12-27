/**
 * When what a program printed gives an expected value. A number has to stand in it as a number of
 * its own that is neither the label of an item ("Ticket 72") nor, where the total is asked for, the
 * figure of one item beside another total. The plugin that improves a result judges by the same
 * rule; `test/fixtures/answer-rule-cases.json` holds the examples that decide what it means.
 */

/** So much of an output is read. */
export const READ = 4000;

const NUMBER = /\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d+(?:\.\d+)?/g;
const TOTAL = /\b(?:totals?|combined|altogether|overall|in all|sum)\b|合计|共计|总|一共/g;
const ONE_ITEM =
  /\b(?:first|second|third|each|every|per|one of)\b|\b(?:ticket|booking|order|item) ?#?[0-9a-c]\b|第.|每/;
const UNIT =
  /^\s?(?:[%$€£¥₹元块圆円角分]|(?:usd|eur|gbp|cny|rmb|dollars?|euros?|pounds?|cents?|kg|g|km|m|cm|mm|h|hours?|min|minutes?|days?|nights?)(?![\p{L}\p{N}])|公斤|千克|克|斤|公里|千米|米|小时|分钟|天|晚)/u;

const folded = (text: string) => text.normalize("NFKC").toLowerCase();
const plain = (text: string) => folded(text).replace(/\s+/g, " ").trim();
const valueOf = (digits: string) => Number(digits.replaceAll(",", ""));

/** What numbers that count up have in common: the word before them, or that they open a line. */
function placeOf(before: string, after: string): string | null {
  if (/(?:^|\n)[ \t]*(?:[-*•][ \t]+)?[([]?$/.test(before) && /^[.)\]、:](?=\s|\p{L})/u.test(after))
    return "\n";
  const word = /(\p{L}+)[ \t]?$/u.exec(before)?.[1];
  if (!word) return null;
  return /\p{Script=Han}$/u.test(word) ? word.at(-1)! : word;
}

/** Where the numbers stand that only number an item. */
function labelsIn(text: string): number[] {
  const labels: number[] = [];
  const rows = new Map<string, { at: number; n: number }[]>();
  for (const { 0: digits, index: at } of text.matchAll(NUMBER)) {
    if (!/^\d+$/.test(digits)) continue;
    const [before, after] = [text.slice(0, at), text.slice(at + digits.length)];
    if (/[#№第]\s?$/.test(before)) labels.push(at);
    else if (!/[$€£¥₹]\s?$/.test(before) && !UNIT.test(after)) {
      const place = placeOf(before, after);
      if (place !== null) rows.set(place, [...(rows.get(place) ?? []), { at, n: Number(digits) }]);
    }
  }
  for (const row of rows.values()) {
    let last = 0;
    row.forEach(({ at, n }, i) => {
      const goesOn = (steps: number) => row[i + steps]?.n === n + steps;
      const begins = goesOn(1) && (n === 1 || goesOn(2));
      if (!begins && (last === 0 || n !== last + 1)) return;
      labels.push(at);
      last = n;
    });
  }
  return labels.sort((a, b) => a - b);
}

/** From each label to where what is said of that item ends. */
function itemsIn(text: string, labels: readonly number[]): [number, number][] {
  return labels.map((from, k) => {
    const end = labels[k + 1] ?? text.length;
    let at = from + /^\d+[)\]]?/.exec(text.slice(from))![0].length;
    for (let depth = 0; at < end; at += 1) {
      const c = text[at]!;
      if ("\n。;".includes(c) || (c === "." && !/\d/.test(text[at + 1] ?? ""))) break;
      if (")]".includes(c) && depth === 0) break;
      depth += Number("([".includes(c)) - Number(")]".includes(c));
    }
    const total = text.slice(from, at).search(TOTAL);
    return [from, total < 0 ? at : from + total];
  });
}

/** Whether an output gives `value` as the answer to `what`; a text has to stand there word for word. */
export function says(output: string, value: string, what = ""): boolean {
  const read = output.trim().slice(0, READ);
  if (!/^\d+(\.\d+)?$/.test(value)) return plain(read).includes(plain(value));
  const text = folded(read);
  const labels = labelsIn(text);
  const found = [...text.matchAll(NUMBER)]
    .filter((m) => Math.abs(valueOf(m[0]) - Number(value)) < 0.005 && !labels.includes(m.index))
    .map((m) => m.index);
  const asked = folded(what);
  if (labels.length < 2 || asked.search(TOTAL) < 0 || ONE_ITEM.test(asked)) return found.length > 0;
  const items = itemsIn(text, labels);
  const outside = (at: number) => !items.some(([from, to]) => from <= at && at < to);
  const ownTotal = [...text.matchAll(TOTAL)].some((m) => {
    const end = m.index + m[0].length;
    return outside(m.index) && text.slice(end, end + 30).search(NUMBER) >= 0;
  });
  return found.some((at) => !ownTotal || outside(at));
}
