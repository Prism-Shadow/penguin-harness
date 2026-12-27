// The arithmetic of a run: what a valid rubric is, what a sheet of yes/no verdicts is worth, and
// whether the new version is really better. Pure functions; no model decides any of this.

export const MIN_CRITERIA = 3;
export const MAX_CRITERIA = 6;
export const MAX_CHECKS = 5;
/** How many statements the author of a standard gives a criterion with levels; one more is the script's. */
export const LEVELS = 3;
/** With no more points than this left to win, a result is taken for as good as it gets. */
export const LITTLE = 5;
/** How many criteria with levels a standard has. Fewer would hang too many points on one reading. */
export const WITH_LEVELS = 3;
export const FULL = 100;
/** What must be right is worth this much where it shows in running the result. */
const MEASURED = 70;
/** A name is a row of the report's chart, not the rule itself. */
const LONGEST_NAME = 48;

const isText = (value) => typeof value === "string" && value.trim() !== "";

/** The figures of a text that say something about a result: two digits or more. 4.8万 is 48000. */
export function figures(text) {
  const found = new Set();
  for (const [, raw, unit] of text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(万|亿|k\b)?/gi)) {
    const factor = { 万: 1e4, 亿: 1e8, k: 1e3 }[unit?.toLowerCase()] ?? 1;
    const value = Number(raw.replaceAll(",", ""));
    if (value >= 10 || !Number.isInteger(value)) found.add(value);
    if (value * factor >= 10) found.add(value * factor);
  }
  return found;
}

/**
 * Checks the criteria of a rubric and returns them normalised, or the list of what is wrong.
 * `given`, when there is one, is all the user has said: a check that names a figure which is not
 * in there names a result its author worked out before anybody had looked into the task, and
 * every later step would be measured against that guess.
 * A criterion is `{ name, points, checks: [yes/no statement…], mandatory?, judged?, run?, given? }`
 * or `{ name, points, levels: [statement…] }`. `judged` marks one that is the judge's opinion and
 * cannot be checked against a fact, `run` one that shows when the result is run, and is worth the
 * share of trials passed (trials.mjs), `given` one the user asked for. Levels build on one another
 * and are worth the share reached.
 * The points an author gives are only their weights: what must be right is worth half of all, or
 * more where it is measured, and the criteria with levels share the rest evenly. Only the user's
 * own rules keep theirs.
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
    if (Array.isArray(e.levels) && e.levels.length > 0) {
      if (e.levels.length !== LEVELS || !e.levels.every(isText))
        errors.push(`${at}.levels needs exactly ${LEVELS} statements`);
      return {
        name: isText(e.name) ? e.name.trim() : "",
        points: e.points,
        checks: [],
        levels: e.levels.map((c) => String(c).trim()),
      };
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
      ...(e.given === true ? { given: true } : {}),
    };
  });
  if (given !== undefined) {
    const known = figures(given);
    criteria.forEach((c, i) => {
      const guessed = [...c.checks, ...(c.levels ?? [])].flatMap((text) =>
        [...figures(text)].filter((f) => !known.has(f)),
      );
      if (guessed.length === 0) return;
      errors.push(
        `criteria[${i}].checks name ${guessed.join(", ")}, which the user never said: that is your own guess at the result. Name WHAT must be right ("the total payable is correct"), not its value`,
      );
    });
  }
  const levels = criteria.filter((c) => c.levels);
  const own = criteria.some((c) => c.given);
  if (!own && (levels.length !== WITH_LEVELS || levels.length === criteria.length))
    errors.push(
      `a standard needs ${WITH_LEVELS} criteria with \`levels\`, and 1 to ${MAX_CRITERIA - WITH_LEVELS} with \`checks\` beside them; found ${levels.length} and ${criteria.length - levels.length}`,
    );
  if (errors.length === 0 && !own) {
    const must = criteria.some((c) => c.run) ? MEASURED : FULL / 2;
    share(
      levels.map((c) => Object.assign(c, { points: 1 })),
      FULL - must,
    );
    share(
      criteria.filter((c) => !c.levels),
      must,
    );
  }
  const names = new Set(criteria.map((c) => c.name));
  if (names.size !== criteria.length) errors.push("every criterion needs a name of its own");
  const sum = criteria.reduce((n, c) => n + (Number.isInteger(c.points) ? c.points : 0), 0);
  if (sum !== FULL) errors.push(`the points must add up to ${FULL}, found ${sum}`);
  return errors.length > 0 ? { errors } : { criteria };
}

/** Gives criteria whole points that add up to `sum`, in proportion to the ones they have. */
function share(criteria, sum) {
  const all = criteria.reduce((n, c) => n + c.points, 0);
  let given = 0;
  let weight = 0;
  for (const c of criteria) {
    weight += c.points;
    c.points = Math.round((sum * weight) / all) - given;
    given += c.points;
  }
}

/**
 * The checks somebody has to decide, each under a short id: criterion 2, check 1 is `2a`. A
 * criterion with trials has none: it is measured. A key conclusion (key.mjs) comes first in its
 * criterion, with `key` set: what is right there is settled, only whether the answer says it is not.
 */
export const checkList = (criteria) =>
  criteria.flatMap((c, i) =>
    c.trials
      ? []
      : [
          ...(c.key ?? []).map((k) => ({ ...k, criterion: i, key: true })),
          ...[...c.checks, ...(c.levels ?? [])].map((text, k) => ({
            id: `${i + 1}${"abcde"[k]}`,
            criterion: i,
            text,
            ...(c.levels ? { level: k + 1 } : {}),
          })),
        ],
  );

/** The key conclusions of a criterion that somebody could settle. */
const settledKey = (c) => (c.key ?? []).filter((k) => !k.open);
const keyHolds = (c, verdicts) => settledKey(c).every((k) => verdicts[k.id] === true);
/** Whether a sheet says that the result misses a key conclusion. */
export const keyLost = (criteria, verdicts) => !criteria.every((c) => keyHolds(c, verdicts));

const TOP = {
  en: "An expert who had to answer for this part would change nothing in it that matters to this user.",
  zh: "业内专家若要为这一部分负责，也找不到对这位用户有意义的改动。",
};

/** The standard with the last level of every criterion, which is the same for all of them. */
export const withTop = (criteria, lang) =>
  criteria.map((c) => (c.levels ? { ...c, levels: [...c.levels, TOP[lang]] } : c));

const round = (n) => Math.round(n * 10) / 10;

/**
 * A sheet of verdicts (`{ "1a": true, … }`) as points per criterion and their total. A check in
 * `open` earns nothing whatever its verdict: nobody could hold it against anything. A criterion
 * with a wrong key conclusion earns nothing at all, however good the rest of it is. `key` says
 * whether every key conclusion is right, where there is one.
 */
export function score(criteria, verdicts, open = []) {
  const points = criteria.map((c, i) => {
    if (!keyHolds(c, verdicts)) return 0;
    const unsure = [...open, ...(c.key ?? []).filter((k) => k.open).map((k) => k.id)];
    const ids = c.trials ?? checkList(criteria).flatMap((k) => (k.criterion === i ? [k.id] : []));
    const good = ids.map((id) => verdicts[id] === true && !unsure.includes(id));
    // The last level says that nothing is left to improve, so it stands on all the others.
    if (c.levels && good.slice(0, -1).includes(false)) good[good.length - 1] = false;
    const passed = good.filter(Boolean).length;
    return round((c.points * passed) / ids.length);
  });
  return {
    points,
    total: round(points.reduce((n, p) => n + p, 0)),
    ...(criteria.some((c) => settledKey(c).length > 0)
      ? { key: !keyLost(criteria, verdicts) }
      : {}),
  };
}

/** How many of a criterion's trials its points stand for. */
export const trialsPassed = (c, points) => Math.round((points / c.points) * c.trials.length);

/** The mean of the scores several judges gave the same work. */
export function mean(scores) {
  const points = scores[0].points.map((_, i) =>
    round(scores.reduce((n, s) => n + s.points[i], 0) / scores.length),
  );
  const known = scores.filter((s) => s.key !== undefined);
  return {
    points,
    total: round(points.reduce((n, p) => n + p, 0)),
    ...(known.length > 0 ? { key: known.every((s) => s.key) } : {}),
  };
}

/** What must be right: what the user said must hold, and everything with a key conclusion. */
const musts = (criteria) =>
  criteria.flatMap((c, i) => (c.mandatory || settledKey(c).length > 0 ? [i] : []));

/**
 * Whether one judge finds `fresh` better than `old`: more points, the key conclusion right, the
 * way to the main figure still there, and nothing lost on what must hold, which then is in `lost`.
 */
export function gained(criteria, old, fresh) {
  const lost = musts(criteria)
    .filter((i) => fresh.points[i] < old.points[i])
    .map((i) => criteria[i].name);
  return {
    better:
      fresh.total > old.total &&
      fresh.key !== false &&
      !(old.steps === true && fresh.steps === false) &&
      lost.length === 0,
    lost,
  };
}

/**
 * How much more the tries with a lesson have to be worth than those without. Tries at one task differ
 * by some 8 points of 100 for no reason at all: with four on either side a lesson that changes
 * nothing passes this in about one of five cases, one worth 10 points in four of five. "No worse"
 * let every other useless one pass.
 */
export const AHEAD = 5;
/**
 * Whether a lesson helps on the other task. `judges` holds one entry per judge,
 * `{ without: [score…], with: [score…] }`, one score per try. It does when the tries with it are
 * worth that much more on average and do not miss the key conclusion more often.
 */
export function helpful(judges) {
  const average = (key) => mean(judges.map((j) => mean(j[key]))).total;
  const missed = (key) =>
    judges.reduce((n, j) => n + j[key].filter((s) => s.key === false).length, 0);
  const [from, to] = [average("without"), average("with")];
  const worse = missed("with") > missed("without");
  return {
    helps: round(to - from) >= AHEAD && !worse,
    ...(worse ? { missed: true } : {}),
    from,
    to,
  };
}
