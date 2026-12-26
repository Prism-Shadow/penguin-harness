// What an improved answer adds has to stand on something, and what it leaves out must not be the
// way to its main figure. The script cannot judge a claim. It can say which statements the answers
// under comparison do not share, have each looked at, and make a wrong one cost more than a gap.
import { lengthOf } from "./files.mjs";

/** How many levels of its criterion a claim costs: one without a source, and one that is wrong. */
const COST = { open: 3, wrong: 4 };
/**
 * Where the key conclusion is wrong as well, its criteria are lost already, and a wrong claim is
 * mostly what it rests on. So it costs one level then: the same mistake is not paid for twice.
 */
const WITH_KEY_LOST = 1;
export const costOf = (wrong, keyLost) =>
  wrong ? (keyLost ? WITH_KEY_LOST : COST.wrong) : COST.open;

const LEAST = 6;
/** Layout and blanks are no difference between two statements. */
const plain = (text) => text.replace(/[\s*_`#>|-]/g, "").replace(/^\d+[.、)]/, "");

/** The statements of an answer: its lines, cut where a sentence ends. */
const statementsOf = (text) =>
  text
    .split(/\n|(?<=[。！？；])|(?<=[.!?;])\s+/)
    .map((s) => s.trim())
    .filter((s) => lengthOf(plain(s)) >= LEAST);

/** For every answer (`{ A: text, … }`) the statements that do not stand in all of them. */
export function differing(answers) {
  const all = Object.values(answers).map((text) => new Set(statementsOf(text).map(plain)));
  return Object.fromEntries(
    Object.entries(answers).map(([label, text]) => [
      label,
      statementsOf(text).filter((s) => !all.every((set) => set.has(plain(s)))),
    ]),
  );
}

/** Whether the task asks for a figure, which the reader then has to be able to work out again. */
export const asksForFigure = (criteria) =>
  criteria.some((c) => (c.key ?? []).some((k) => /\d/.test(k.value ?? "")));

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";
const monthOf = (name) => MONTHS.split("|").indexOf(name.slice(0, 3).toLowerCase()) + 1;
const NAMED = `(?:${MONTHS})[a-z]*`;
const DATES = [
  [/(?:19|20)\d\d\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?!\d)/g, (m) => [+m[1], +m[2]]],
  [/(\d{1,2})\s*月\s*(\d{1,2})(?!\d)/g, (m) => [+m[1], +m[2]]],
  [
    new RegExp(`\\b(${NAMED})\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b`, "gi"),
    (m) => [monthOf(m[1]), +m[2]],
  ],
  [
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\.? (?:of )?(${NAMED})\\b`, "gi"),
    (m) => [monthOf(m[2]), +m[1]],
  ],
];
/** The days a text names, as `month-day`, whatever way they are written. */
const datesIn = (text) =>
  new Set(
    DATES.flatMap(([form, read]) => [...text.matchAll(form)].map(read))
      .filter(([month, day]) => month >= 1 && month <= 12 && day >= 1 && day <= 31)
      .map((d) => d.join("-")),
  );

/** Days an answer names that nobody gave: in no text of `known` and in no statement of `rows`. */
export function strayDates(rows, answer, known) {
  const given = datesIn(known);
  const claims = rows.map((row) => row?.claim?.trim?.()).filter(Boolean);
  const stray = answer
    .split("\n")
    .filter((line) => !claims.some((claim) => line.includes(claim)))
    .flatMap((line) => [...datesIn(line)].filter((d) => !given.has(d)));
  return [...new Set(stray)];
}

const isText = (v) => typeof v === "string" && v.trim() !== "";

/**
 * What is wrong with the facts an optimiser says it added: each needs its words in the answer and
 * a source `wrongSource` accepts, or the answer itself says that it is open.
 */
export function addedErrors(rows, answer, wrongSource) {
  if (!Array.isArray(rows))
    return [
      "log.json needs a list `added`: every fact that came in with its source, empty when none did",
    ];
  return rows.flatMap((row, i) => {
    const at = `log.json: added[${i}]`;
    if (!isText(row?.claim) || !answer.includes(row.claim.trim()))
      return [
        `${at}.claim must be the first words of the statement, copied exactly from answer.md`,
      ];
    if (row.source === "open") return [];
    if (row.source === "none" || row.source === "opinion")
      return [
        `${at} stands on nothing. Look it up, say in the answer that it is open, or take it out`,
      ];
    const wrong = wrongSource(row);
    return wrong ? [`${at}: its source ${wrong}`] : [];
  });
}
