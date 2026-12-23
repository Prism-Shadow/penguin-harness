// The arithmetic of a run: what a valid rubric is, what a sheet of yes/no verdicts is worth, and
// whether the new version is really better. Pure functions; no model decides any of this.

export const MIN_CRITERIA = 3;
export const MAX_CRITERIA = 6;
export const MAX_CHECKS = 5;
export const FULL = 100;
/** A name is a row of the report's chart, not the rule itself. */
const LONGEST_NAME = 48;

const isText = (value) => typeof value === "string" && value.trim() !== "";

/** The figures of a text that say something about a result: two digits or more. 4.8万 is 48000. */
export function figures(text) {
  const found = new Set();
  for (const [, raw, unit] of text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(万|亿|k\b)?/gi)) {
    const factor = { 万: 1e4, 亿: 1e8, k: 1e3 }[unit?.toLowerCase()] ?? 1;
    const value = Number(raw.replaceAll(",", ""));
    if (value >= 10 || !Number.isInteger(value)) found.add(value).add(value * factor);
  }
  return found;
}

/**
 * Checks the criteria of a rubric and returns them normalised, or the list of what is wrong.
 * `given`, when there is one, is all the user has said: a check that names a figure which is not
 * in there names a result its author worked out before anybody had looked into the task, and
 * every later step would be measured against that guess.
 * `{ name, points, checks: [yes/no statement…], mandatory?, judged?, run? }`: `judged` marks a
 * criterion that is the judge's opinion and cannot be checked against a fact, `run` one that shows
 * when the result is run, and is worth the share of trials passed (trials.mjs).
 */
export function readCriteria(value, given) {
  const errors = [];
  if (!Array.isArray(value)) return { errors: ["`criteria` must be a list"] };
  if (value.length < MIN_CRITERIA || value.length > MAX_CRITERIA) {
    errors.push(
      `\`criteria\` needs ${MIN_CRITERIA} to ${MAX_CRITERIA} entries, found ${value.length}`,
    );
  }
  const criteria = value.map((entry, i) => {
    const at = `criteria[${i}]`;
    const e = entry ?? {};
    if (!isText(e.name)) errors.push(`${at}.name is missing`);
    else if (e.name.trim().length > LONGEST_NAME)
      errors.push(
        `${at}.name is a heading of a few words, ${LONGEST_NAME} characters at most; the details belong in \`checks\``,
      );
    if (!Number.isInteger(e.points) || e.points <= 0) {
      errors.push(`${at}.points must be a whole number above 0`);
    }
    const checks = Array.isArray(e.checks) ? e.checks : [];
    if (checks.length < 1 || checks.length > MAX_CHECKS || !checks.every(isText)) {
      errors.push(`${at}.checks needs 1 to ${MAX_CHECKS} yes/no statements`);
    }
    return {
      name: isText(e.name) ? e.name.trim() : "",
      points: e.points,
      checks: checks.map((c) => String(c).trim()),
      ...(e.mandatory === true ? { mandatory: true } : {}),
      ...(e.judged === true ? { judged: true } : e.run === true ? { run: true } : {}),
    };
  });
  if (given !== undefined) {
    const known = figures(given);
    criteria.forEach((c, i) => {
      const own = c.checks.flatMap((text) => [...figures(text)].filter((f) => !known.has(f)));
      if (own.length === 0) return;
      errors.push(
        `criteria[${i}].checks name ${own.join(", ")}, which the user never said: that is your own guess at the result. Name WHAT must be right ("the total payable is correct"), not its value`,
      );
    });
  }
  const names = new Set(criteria.map((c) => c.name));
  if (names.size !== criteria.length) errors.push("every criterion needs a name of its own");
  const sum = criteria.reduce((n, c) => n + (Number.isInteger(c.points) ? c.points : 0), 0);
  if (sum !== FULL) errors.push(`the points must add up to ${FULL}, found ${sum}`);
  return errors.length > 0 ? { errors } : { criteria };
}

/**
 * The checks somebody has to decide, each under a short id: criterion 2, check 1 is `2a`. A
 * criterion with trials has none: it is measured.
 */
export const checkList = (criteria) =>
  criteria.flatMap((c, i) =>
    c.trials
      ? []
      : c.checks.map((text, k) => ({ id: `${i + 1}${"abcde"[k]}`, criterion: i, text })),
  );

const round = (n) => Math.round(n * 10) / 10;

/**
 * A sheet of verdicts (`{ "1a": true, … }`) as points per criterion and their total. A check in
 * `open` earns nothing whatever its verdict: nobody could hold it against anything.
 */
export function score(criteria, verdicts, open = []) {
  const points = criteria.map((c, i) => {
    const ids = c.trials ?? c.checks.map((_, k) => `${i + 1}${"abcde"[k]}`);
    const passed = ids.filter((id) => verdicts[id] === true && !open.includes(id)).length;
    return round((c.points * passed) / ids.length);
  });
  return { points, total: round(points.reduce((n, p) => n + p, 0)) };
}

/** How many of a criterion's trials its points stand for. */
export const trialsPassed = (c, points) => Math.round((points / c.points) * c.trials.length);

/** The mean of the scores several judges gave the same work. */
export function mean(scores) {
  const points = scores[0].points.map((_, i) =>
    round(scores.reduce((n, s) => n + s.points[i], 0) / scores.length),
  );
  return { points, total: round(points.reduce((n, p) => n + p, 0)) };
}

const best = (scores) => scores.reduce((a, b) => (b.total > a.total ? b : a));
const worst = (scores) => scores.reduce((a, b) => (b.total < a.total ? b : a));

/**
 * The verdict on one candidate. `task` holds one entry per judge, `{ old: [score…], new: [score…] }`,
 * one score per try; `check` the same for the check task, `[{ old: score, new: score }…]`, or null
 * when the task has no sibling and the tries themselves are the check.
 *
 * Better means: both judges put the new version's WEAKER try strictly above the old version's
 * BETTER one, no mandatory criterion lost points, and neither judge put the new version lower on
 * the check. With two tries each, a lesson that changes nothing wins the first part at most one
 * time in six.
 */
export function decide(criteria, task, check) {
  const failed = [];
  const higher = task.map((judge) => worst(judge.new).total > best(judge.old).total);
  if (!higher.every(Boolean)) failed.push(higher.some(Boolean) ? "judges_disagree" : "not_higher");
  const lost = criteria
    .filter(
      (c, i) =>
        c.mandatory &&
        task.some(
          (judge) =>
            Math.min(...judge.new.map((s) => s.points[i])) <
            Math.max(...judge.old.map((s) => s.points[i])),
        ),
    )
    .map((c) => c.name);
  if (lost.length > 0) failed.push("mandatory_lost");
  if (check?.some((judge) => judge.new.total < judge.old.total)) failed.push("worse_on_check");
  return { improved: failed.length === 0, failed, lost };
}

/**
 * Which try the user gets, by its step. `tries` maps a step to `{ attempt, total, passed? }`:
 * attempt 0 is the version the Agent was on, `passed` the trials passed. A measured result is the
 * one that passed the most; on a tie the old version's, then that of `adopted`, the attempt that
 * became the new version. A judged one is the adopted attempt's, or else the old version's.
 */
export function pickResult(tries, adopted) {
  const all = Object.entries(tries).map(([step, t]) => ({ step, ...t }));
  const measured = all.every((t) => t.passed !== undefined);
  const open = measured ? all : all.filter((t) => t.attempt === (adopted ?? 0));
  return open.reduce((a, b) =>
    ((b.passed ?? 0) - (a.passed ?? 0) ||
      Number(b.attempt === 0) - Number(a.attempt === 0) ||
      Number(b.attempt === adopted) - Number(a.attempt === adopted) ||
      b.total - a.total) > 0
      ? b
      : a,
  ).step;
}

/** The two tries of one version as the report shows them: the old one's better, the new one's weaker. */
export const shownOld = best;
export const shownNew = worst;
