// The key conclusion: what a result that cannot be run is held against. Trials do this for a
// result that can be run, and it works the same way: two subagents who see the user's words and
// nothing else each work out what the answer has to conclude, a third settles where they differ,
// and it is frozen before anybody has opened a result. Only then is the standard put beside it,
// because whoever wrote that had not solved the task and may have asked for something else.

/** How many conclusions one task has at most: what the user acts on, not every figure on the way. */
export const MOST_CONCLUSIONS = 3;
const LONGEST = { what: 60, value: 80 };

const isText = (v) => typeof v === "string" && v.trim() !== "";
const squash = (text) =>
  String(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, "");

/** Whether `words` are the user's own, copied and not retold. */
const quoted = (words, given) => squash(words).length >= 2 && squash(given).includes(squash(words));
const quote = (at) => `${at}.words must be copied from the request, word for word`;

const amounts = (text) =>
  new Set(
    [
      ...squash(
        String(text)
          .replace(/(\d),(?=\d{3})/g, "$1")
          .replace(/(\d)\.(?=\d)/g, "$1點"),
      ).matchAll(/(\d+(?:點\d+)?)([万亿])?/g),
    ].map(([, n, unit]) => Number(n.replace("點", ".")) * ({ 万: 1e4, 亿: 1e8 }[unit] ?? 1)),
  );

/** Whether two values cannot be the same: both have figures, and neither has all of the other's. */
export function differ(a, b) {
  const [x, y] = [amounts(a), amounts(b)];
  const within = (p, q) => [...p].every((n) => q.has(n));
  return x.size > 0 && y.size > 0 && !within(x, y) && !within(y, x);
}

function readRow(row, at, given) {
  const errors = [];
  if (!quoted(row?.words ?? "", given)) errors.push(quote(at));
  if (!isText(row?.what) || row.what.trim().length > LONGEST.what)
    errors.push(`${at}.what names the conclusion in at most ${LONGEST.what} characters`);
  if (row?.undecided !== true) {
    if (!isText(String(row?.value ?? "")) || String(row.value).trim().length > LONGEST.value)
      errors.push(
        `${at}.value is the conclusion itself in at most ${LONGEST.value} characters: a figure with its unit, a date, a name, yes or no`,
      );
    if (!isText(row?.how)) errors.push(`${at}.how is missing: the steps that lead to the value`);
  }
  return errors;
}

const tidy = (row) => ({
  words: row.words.trim(),
  what: row.what.trim(),
  value: String(row.value ?? "").trim(),
  how: String(row.how ?? "").trim(),
  source: row.source,
  ref: String(row.ref ?? ""),
  ...(row.live === true ? { live: true } : {}),
});

/** Reads what one subagent worked out: `{ conclusions }`, or `{ none }` for a matter of taste. */
export function readConclusions(value, given, sourceOf) {
  if (isText(value?.none)) return { none: value.none.trim(), conclusions: [] };
  const list = value?.conclusions;
  if (!Array.isArray(list) || list.length < 1 || list.length > MOST_CONCLUSIONS)
    return { errors: [`\`conclusions\` needs 1 to ${MOST_CONCLUSIONS} entries, or give \`none\``] };
  const errors = list.flatMap((row, i) => {
    const at = `conclusions[${i}]`;
    const wrong = sourceOf(row ?? {});
    return [...readRow(row, at, given), ...(wrong ? [`${at}: the source ${wrong}`] : [])];
  });
  return errors.length > 0 ? { errors } : { conclusions: list.map(tidy) };
}

/**
 * Reads how the third subagent put the two lists together. `proposals` is what it was given,
 * `{ A: [conclusion…], B: [conclusion…] }`. A value that neither of the two found is no settlement
 * but a third opinion, so it cannot be the key.
 */
export function readAgreed(value, proposals, given, sourceOf) {
  const list = value?.conclusions;
  if (!Array.isArray(list) || list.length > MOST_CONCLUSIONS)
    return { errors: [`key.json: \`conclusions\` needs a list of at most ${MOST_CONCLUSIONS}`] };
  const errors = [];
  const used = new Set();
  const conclusions = list.map((row, i) => {
    const at = `conclusions[${i}]`;
    errors.push(...readRow(row, at, given));
    const from = Object.entries(row?.from ?? {}).filter(([, n]) => n !== null);
    for (const [who, n] of from) used.add(`${who}${n}`);
    const found = from.map(([who, n]) => proposals[who]?.[n - 1]);
    if (found.length === 0 || !found.every(Boolean)) {
      errors.push(`${at}.from names the proposals it stands for, such as { "A": 1, "B": null }`);
      return null;
    }
    if (row.undecided === true) return { ...tidy(row), value: "", open: true };
    const both = found.length === 2 && !differ(found[0].value, found[1].value);
    const near = found.filter((p) => !differ(p.value, row.value ?? ""));
    if (both ? near.length < 2 : near.length === 0)
      errors.push(
        `${at}.value is not what ${both ? "both" : "either of them"} found; where you cannot follow the proposals, set \`undecided\` to true`,
      );
    if (!both) {
      const wrong = sourceOf(row);
      if (wrong) errors.push(`${at}: the source ${wrong}`);
    }
    const live = found.some((p) => p.live) ? { live: true } : {};
    return { ...tidy(row), ...live, by: both ? "two" : "third" };
  });
  const out = Array.isArray(value.left_out) ? value.left_out : [];
  for (const o of out) if (isText(o?.why)) used.add(String(o.from));
  const missing = Object.entries(proposals)
    .flatMap(([who, rows]) => rows.map((_, i) => `${who}${i + 1}`))
    .filter((id) => !used.has(id));
  if (missing.length > 0)
    errors.push(
      `${missing.join(", ")} is neither in \`conclusions\` nor, with a reason, in \`left_out\``,
    );
  return errors.length > 0 ? { errors } : { conclusions };
}

/** The longest sentence that still stands well under a report's first one. */
const LONGEST_SAYS = 160;

/** The numbers of a text as they are meant: 1.2 万 is 12000 and nothing else. */
const numbers = (text) =>
  [...String(text).matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(万|亿|k\b)?/gi)].map(
    ([, n, unit]) =>
      Number(n.replaceAll(",", "")) * ({ 万: 1e4, 亿: 1e8, k: 1e3 }[unit?.toLowerCase()] ?? 1),
  );

/**
 * What the conclusions come to in one sentence for the user, `{ says }`; `{ wrong }` when it does
 * not carry the values that were settled or names a figure of its own.
 */
export function readSays(says, conclusions, given) {
  const values = conclusions.filter((c) => !c.open).map((c) => numbers(c.value));
  const text = isText(says) ? says.trim().replace(/\s+/g, " ") : "";
  if (text === "" || text.length > LONGEST_SAYS)
    return { wrong: `\`says\` needs one sentence of at most ${LONGEST_SAYS} characters` };
  const told = numbers(text);
  if (values.some((v) => v.length > 0 && !v.some((n) => told.includes(n))))
    return { wrong: "`says` leaves out the value of a conclusion" };
  const known = new Set([...numbers(given), ...values.flat()]);
  const own = told.filter((n) => n >= 10 && !known.has(n));
  return own.length > 0
    ? { wrong: `\`says\` names ${own.join(", ")}, which is no value of a conclusion` }
    : { says: text };
}

/** The sheet on which the standard is held against the key. */
export const standardSheet = (criteria, conclusions, checks) => ({
  key: conclusions.map(({ what, value, open }) => ({
    what,
    value: open ? "(undecided)" : value,
    criterion: null,
  })),
  checks: Object.fromEntries(
    checks.map(({ id, criterion, text }) => [
      id,
      {
        criterion: criteria[criterion].name,
        check: text,
        verdict: "",
        words: "",
        text: "",
        why: "",
      },
    ]),
  ),
});

/** Reads that sheet: where each conclusion belongs, and what becomes of every check. */
export function readStandard(sheet, { criteria, conclusions, checks, given }) {
  const errors = [];
  const open = criteria.flatMap((c, i) => (c.trials || c.levels ? [] : [i + 1]));
  const places = conclusions.map((_, i) => {
    const n = sheet?.key?.[i]?.criterion;
    if (!open.includes(n))
      errors.push(
        `key[${i}].criterion must be the number of the criterion it belongs to: ${open.join(", ")}`,
      );
    return n - 1;
  });
  const changes = {};
  for (const { id } of checks) {
    const { verdict, words, text, why } = sheet?.checks?.[id] ?? {};
    if (!["keep", "rewrite", "drop"].includes(verdict)) {
      errors.push(`checks["${id}"].verdict must be keep, rewrite or drop`);
      continue;
    }
    if (verdict !== "drop" && !quoted(words ?? "", given)) errors.push(quote(`checks["${id}"]`));
    if (verdict === "rewrite" && !isText(text)) errors.push(`checks["${id}"].text is empty`);
    if (verdict !== "keep") {
      if (!isText(why)) errors.push(`checks["${id}"].why is empty`);
      changes[id] = verdict === "drop" ? null : String(text ?? "").trim();
    }
  }
  criteria.forEach((c, i) => {
    const own = checks.filter((k) => k.criterion === i);
    if (own.length > 0 && !places.includes(i) && own.every((k) => changes[k.id] === null))
      errors.push(`every check of "${c.name}" is dropped; rewrite one of them instead`);
  });
  return errors.length > 0 ? { errors } : { places, changes };
}

const SAYS = {
  en: {
    is: (what, value) =>
      `The answer's own conclusion is: ${what}: ${value}. The same value in another form or rounding counts. With another value as its conclusion it fails, even if this one stands beside it as a remark, a step or another case.`,
    live: (at) =>
      ` This rests on data that changes, looked up on ${at}. Another value holds, too, when the answer shows the data it had and the value follows from them, unless it can be shown that they were wrong at the time.`,
    right: (what) => `The answer's own conclusion is right: ${what}.`,
  },
  zh: {
    is: (what, value) =>
      `答案自己的结论是：${what}：${value}。同一个值换一种写法或取整也算。结论给的是另一个值，就不成立，即使旁边以备注、中间步骤或另一种情形的形式提到了这个值。`,
    live: (at) =>
      `这一结论取决于随时变化的数据，查询时间为 ${at}。答案写明了它当时查到的数据、结论也由此得出的，另一个值同样成立，除非能证明那些数据在当时就是错的。`,
    right: (what) => `答案自己的结论正确：${what}。`,
  },
};

/**
 * The standard after the key: checks reworded or dropped, and each conclusion a check of its own
 * in the criterion it belongs to, which then must hold. `checks` are the checks as they were.
 */
export function withKey(criteria, checks, conclusions, { places, changes }, lang) {
  const at = `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const ids = conclusions.map((_, i) => `k${i + 1}`);
  const changed = new Set(checks.filter((k) => k.id in changes).map((k) => k.criterion));
  const next = criteria.map((c, i) => {
    const own = checks.filter((k) => k.criterion === i);
    const texts = own.map((k) => (k.id in changes ? changes[k.id] : k.text)).filter(Boolean);
    const is = ({ what, value, live }) =>
      SAYS[lang].is(what, value) + (live ? SAYS[lang].live(at) : "");
    const key = conclusions.flatMap(({ open, ...row }, k) =>
      places[k] === i
        ? [
            {
              id: ids[k],
              ...(open ? { open } : { value: row.value }),
              text: open ? SAYS[lang].right(row.what) : is(row),
              hidden: SAYS[lang].right(row.what),
            },
          ]
        : [],
    );
    const { judged, ...rest } = c;
    return {
      ...rest,
      ...(judged && key.length === 0 ? { judged } : {}),
      ...(own.length > 0 ? { checks: texts } : {}),
      ...(key.length > 0 ? { key, mandatory: true } : {}),
    };
  });
  return { criteria: next, changed: [...changed].map((i) => criteria[i].name) };
}

/** The standard for somebody who may know what is asked but not what comes out. */
export const hideKey = (criteria) =>
  criteria.map((c) =>
    c.key ? { ...c, key: c.key.map(({ id, hidden }) => ({ id, text: hidden })) } : c,
  );
