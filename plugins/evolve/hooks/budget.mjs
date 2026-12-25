// What a run has used and what it may use. The share of the lesson and its trial is kept from the
// start: a further round begins only while there is room for it, for having its gain confirmed,
// and for all that a gain brings after it. So whatever a run finds it can also finish.
import { byMoments, isMeasured } from "./cases.mjs";
import { TRIES } from "./upgrade.mjs";
import { addTokens, modelOf, readSession, tokensOf } from "./trace.mjs";

/** Real time and the new Tokens of the subagents, whichever is reached first. */
const MINUTES = 60;
/** A program is made four times before the first round and eight times to try the lesson. */
const TOKENS = { program: 4_000_000, other: 2_400_000 };
export const limitFor = (criteria) => ({
  minutes: MINUTES,
  tokens: criteria.some((k) => k.run) ? TOKENS.program : TOKENS.other,
});

/** What each kind of job takes as a rule, in minutes and in thousands of new Tokens; in recorded runs. */
const USUAL = {
  program: {
    optimize: [5, 200],
    judge: [2, 80],
    work: [5, 140],
    lesson: [2, 25],
    trials: [3, 33],
    solve: [2, 13],
    read: [1, 10],
  },
  other: {
    optimize: [5, 90],
    judge: [2, 80],
    work: [5, 55],
    lesson: [2, 20],
    read: [1, 10],
    mend: [3, 50],
    look: [2, 40],
    // Not measured yet: reckoned from the size of what each of them reads and writes.
    moments: [4, 35],
    use: [2, 20],
    mark: [4, 45],
    second: [2, 25],
    veto: [3, 60],
  },
};
/** One more round: the work, whoever scores it and confirms its gain, and new sealed trials for a program. */
const ROUND = {
  program: { optimize: 1, judge: 2, trials: 4, solve: 4 },
  other: { optimize: 1, judge: 3 },
  /** The sealed moments and what the first result does in them are there from the round before. */
  moments: { optimize: 1, use: 3, mark: 5, second: 3, veto: 2 },
};
/** What a gain brings: the lesson, whoever reads it, and its trial. The tries without it may be there by then. */
const UPGRADE = {
  program: { lesson: 1, read: 1, work: 4, solve: 1, judge: 2 },
  other: { lesson: 1, read: 1, work: 4, judge: 4 },
};
const triesLeft = (run, c) => {
  const next = `case-${run.cases.indexOf(c) + 1}-without-`;
  return { work: TRIES - run.jobs.filter((j) => j.done_at && j.step.startsWith(next)).length };
};
/** The longest way through both, one job after the other; the lesson is written beside the judges. */
const IN_TURN = {
  program: ["optimize", "judge", "work", "solve", "judge"],
  other: ["optimize", "judge", "judge", "work", "judge"],
  moments: ["optimize", "use", "mark", "second", "lesson", "read", "work", "judge"],
};

/** A place that is wrong is corrected and looked at again, and what is learned is learned anew. */
const MEND = { mend: 1, look: 1, ...UPGRADE.other };
const MEND_IN_TURN = ["mend", "look", "lesson", "read", "work", "judge"];

const sessionsOf = (run) => [...new Set(run.jobs.map((j) => j.session).filter(Boolean))];

/** Real time and Tokens of a run so far: its subagents, and the main Session's share since it began. */
export function usage(run) {
  const since = run.started_at;
  const main = readSession(run.agent_dir, run.session);
  // A subagent can do several jobs in its one Session.
  const workers = sessionsOf(run).reduce(
    (sum, id) => addTokens(sum, tokensOf(readSession(run.agent_dir, id))),
    tokensOf([]),
  );
  const model = modelOf(main);
  return {
    duration_s: Math.round(
      (Date.parse(run.finished_at ?? new Date().toISOString()) - Date.parse(since)) / 1000 -
        (run.idle_s ?? 0),
    ),
    subagents: sessionsOf(run).length,
    tokens: { subagents: workers, main: tokensOf(main, since) },
    ...(model ? { model } : {}),
  };
}

/** The Tokens that make up nearly all of the price: what was read from the cache is left out. */
export const spentTokens = ({ tokens: { subagents } }) => fresh(subagents);

/** The new Tokens each job of a kind has taken in this run. */
function takenBy(run, kind) {
  const spent = [];
  for (const id of sessionsOf(run)) {
    const jobs = run.jobs
      .filter((j) => j.session === id && j.started_at)
      .sort((a, b) => a.started_at.localeCompare(b.started_at));
    if (!jobs.some((j) => j.kind === kind)) continue;
    const records = readSession(run.agent_dir, id);
    // Of a Session that did several jobs, each has what came after its start and before the next.
    const from = [...jobs.map((j) => tokensOf(records, j.started_at)), tokensOf([])];
    jobs.forEach((j, i) => {
      if (j.kind === kind && j.done_at) spent.push(fresh(from[i]) - fresh(from[i + 1]));
    });
  }
  return spent;
}
const fresh = (t) => t.cache_write + t.output;

/** What a kind of job is counted with: what it takes as a rule, or the mean of this run when that is more. */
function costOf(run, kind, [, usual]) {
  const spent = takenBy(run, kind);
  const mean = spent.length > 0 ? spent.reduce((a, b) => a + b, 0) / spent.length : 0;
  return Math.max(usual * 1000, mean);
}
/** The longest a kind of job has taken in this run, or what it takes as a rule when that is more. */
const minutesFor = (run, kind, [usual]) =>
  Math.max(
    usual,
    ...run.jobs
      .filter((j) => j.kind === kind && j.done_at && j.started_at)
      .map((j) => (Date.parse(j.done_at) - Date.parse(j.started_at)) / 60_000),
  );

const needed = (run, usual, jobs, inTurn) => ({
  minutes: inTurn.reduce((sum, kind) => sum + minutesFor(run, kind, usual[kind]), 0),
  tokens: jobs
    .flatMap(Object.entries)
    .reduce((sum, [kind, n]) => sum + n * costOf(run, kind, usual[kind]), 0),
});
/** What has to be left before another round on a case begins, `{ minutes, tokens }`. */
export function neededFor(run, c) {
  const of = isMeasured(c) ? "program" : "other";
  const round = byMoments(c) ? "moments" : of;
  return needed(run, USUAL[of], [ROUND[round], UPGRADE[of], triesLeft(run, c)], IN_TURN[round]);
}

/** Whether another round on a case still fits, with everything a gain would bring after it. */
export const roundFits = (run, c) => fits(run, neededFor(run, c));
/** Whether a wrong place of a better answer can still be corrected, with all that comes after it. */
export const mendFits = (run) => fits(run, needed(run, USUAL.other, [MEND], MEND_IN_TURN));

function fits(run, { minutes, tokens }) {
  const used = usage(run);
  return (
    used.duration_s / 60 + minutes <= run.limit.minutes &&
    spentTokens(used) + tokens <= run.limit.tokens
  );
}
