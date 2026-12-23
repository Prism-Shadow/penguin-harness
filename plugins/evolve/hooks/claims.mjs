// What an improved answer adds has to stand on something, and what it leaves out must not be the
// way to its main figure. The script cannot judge a claim. It can say which statements the answers
// under comparison do not share, have each looked at, and make a wrong one cost more than a gap.
import { lengthOf } from "./files.mjs";

/** How many levels of its criterion a claim costs: one without a source, and one that is wrong. */
export const UNSUPPORTED = { open: 3, wrong: 4 };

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
