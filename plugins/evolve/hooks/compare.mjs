// Where versions of one program do not print the same. Each was made on its own, so an input on
// which they part is one that at least one of them gets wrong. The comparison knows nothing of the
// task and decides nothing: it only picks the inputs somebody then works out from the user's
// words (apart.mjs). What counts is the numbers a version prints that its input does not hold,
// because two programs put the same result into different words.
import { numbersIn, says, wordsOnly } from "./trials.mjs";

/** The most inputs that are worked out. */
const MOST_RAISED = 30;

/** What one version printed, ready to be compared; a crash says nothing but that it is one. */
function reading({ said, failed }, input) {
  const known = new Set(numbersIn(input));
  const own = failed ? [] : numbersIn(said).filter((n) => !known.has(n));
  return { said, failed, own: new Set(own), words: wordsOnly(said) };
}

/** One version may print more of the way than another, so it is enough that one holds the other. */
function alike(a, b, byWords) {
  if (a.failed || b.failed) return a.failed === b.failed;
  if (byWords) return a.words === b.words;
  if (a.own.size === 0 || b.own.size === 0) return a.own.size === b.own.size;
  const [few, many] = a.own.size <= b.own.size ? [a.own, b.own] : [b.own, a.own];
  return [...few].every((n) => many.has(n));
}

/**
 * How one version stands to the others on an input: null when none prints anything else, else what
 * was printed, each result once, and how much speaks against that version. Most does where more of
 * the others agree with one another than with it, least where only the words differ.
 */
function standing(chosen, others, input) {
  const [mine, ...rest] = [chosen, ...others].map((out) => reading(out, input));
  const byWords = [mine, ...rest].every((r) => r.own.size === 0);
  const against = rest.filter((r) => !alike(mine, r, byWords));
  if (against.length === 0) return null;
  const groups = [];
  for (const r of against) {
    const group = groups.find(([one]) => alike(one, r, byWords));
    if (group) group.push(r);
    else groups.push([r]);
  }
  const most = Math.max(...groups.map((g) => g.length));
  const outvoted = most > 1 + rest.length - against.length;
  return {
    rank: (outvoted ? 0 : against.length > 1 ? 1 : 2) + (byWords ? 3 : 0),
    outvoted,
    printed: [mine, ...groups.map(([one]) => one)].map((r) => r.said),
  };
}

/**
 * The inputs worth working out, the ones with most against the `chosen` version first.
 * `printed[step][id]` is what a version printed: `{ said, failed }`.
 */
export function apart(inputs, printed, chosen) {
  const others = Object.keys(printed).filter((step) => step !== chosen);
  const ran = inputs.filter((t) => printed[chosen][t.id]);
  const found = ran.flatMap((t) => {
    const text = [t.command, ...t.stdin].join("\n");
    const one = standing(
      printed[chosen][t.id],
      others.map((step) => printed[step][t.id]),
      text,
    );
    return one ? [{ ...one, input: { command: t.command, stdin: t.stdin } }] : [];
  });
  return {
    of: ran.length,
    differ: found.length,
    outvoted: found.filter((f) => f.outvoted).length,
    raised: found.sort((a, b) => a.rank - b.rank).slice(0, MOST_RAISED),
  };
}

/** The version that passes the most; the first of them where several do. */
export const bestOf = (passed) =>
  Object.keys(passed).reduce((best, one) =>
    passed[one].length > passed[best].length ? one : best,
  );

// ---------------------------------------------------------------- the sheet of who works them out

const isText = (v) => typeof v === "string" && v.trim() !== "";
const isValue = (v) => isText(v) || (typeof v === "number" && Number.isFinite(v));

/** What was printed stands there in an order that says nothing, and no name beside it. */
export const apartSheet = (raised, mixed) =>
  Object.fromEntries(
    raised.map(({ input, printed }, i) => [
      `${i + 1}`,
      {
        command: input.command,
        ...(input.stdin.length > 0 ? { stdin: input.stdin } : {}),
        printed: mixed(printed),
        expect: [{ what: "", value: "" }],
        because: "",
        ...(input.stdin.length > 1 ? { last_line_only: null } : {}),
        same: false,
        undecided: false,
      },
    ]),
  );

/** Reads the filled-in sheet: for every input `{ expect, because }`, `{ same }` or `{ undecided }`. */
export function readApart(sheet, given) {
  const errors = [];
  const decided = Object.entries(given).map(([id, { command, stdin = [], printed }]) => {
    const row = sheet?.[id];
    if (!row) errors.push(`"${id}" is missing`);
    if (!row || row.undecided === true) return { undecided: true };
    if (row.same === true) return { same: true };
    const expect = Array.isArray(row.expect) ? row.expect : [];
    if (expect.length === 0 || !expect.every((x) => isText(x?.what) && isValue(x.value)))
      errors.push(`"${id}": give \`what\` and \`value\`, or set \`same\` or \`undecided\` to true`);
    else if (!isText(row.because))
      errors.push(`"${id}": \`because\` is empty: the words of the task that decide it`);
    else if (stdin.length > 1 && typeof row.last_line_only !== "boolean")
      errors.push(`"${id}": \`last_line_only\` must be true or false`);
    else if (expect.every((x) => says([command, ...stdin].join("\n"), x.value)))
      errors.push(
        `"${id}": every value already stands in the input, so a program that only repeats it would pass`,
      );
    else if (printed.every((said) => expect.every((x) => says(said, x.value))))
      errors.push(
        `"${id}": all that was printed holds these values. Give the value on which they part, or set \`same\` to true when they say the same in other words`,
      );
    return {
      expect: expect.map((x) => ({ what: String(x?.what), value: String(x?.value) })),
      because: String(row.because ?? "").trim(),
      ...(row.last_line_only === true ? { last_line_only: true } : {}),
    };
  });
  return errors.length > 0 ? { errors } : { decided };
}

/** Whether one of the versions printed what somebody else worked out: then two arrived at it. */
export const confirmed = ({ printed }, { expect }) =>
  printed.some((said) => expect.every((x) => says(said, x.value)));
