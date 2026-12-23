// What a run has used and what it may use. The limit is for the whole run: a round starts only
// while there is room for it, for having its gain confirmed, and for the lesson and its trial.
import { addTokens, modelOf, readSession, tokensOf } from "./trace.mjs";

/** Real time and the new Tokens of the subagents, whichever is reached first. */
export const LIMIT = { minutes: 60, tokens: 1_500_000 };

/** How long each kind of job on the way from a new round to a new version takes, in minutes. */
const USUAL = { optimize: 5, judge: 2, work: 5 };
/**
 * That way, one job after the other: the round, its score, the confirmation, the tries, their
 * judges. The lesson is written while the gain is being confirmed.
 */
const AHEAD = ["optimize", "judge", "judge", "work", "judge"];
/** How many subagents it takes: the confirmation, the tries and their judges are two each. */
const SUBAGENTS_AHEAD = 9;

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
export const spentTokens = ({ tokens: { subagents } }) => subagents.cache_write + subagents.output;

/** The longest a kind of job has taken in this run, or what it usually takes when that is more. */
const minutesFor = (run, kind) =>
  Math.max(
    USUAL[kind],
    ...run.jobs
      .filter((j) => j.kind === kind && j.done_at && j.started_at)
      .map((j) => (Date.parse(j.done_at) - Date.parse(j.started_at)) / 60_000),
  );

/** Whether another round still fits, with everything a gain would bring after it. */
export function roundFits(run) {
  const used = usage(run);
  const minutes = AHEAD.reduce((sum, kind) => sum + minutesFor(run, kind), 0);
  const each = used.subagents > 0 ? spentTokens(used) / used.subagents : 0;
  return (
    used.duration_s / 60 + minutes <= run.limit.minutes &&
    spentTokens(used) + each * SUBAGENTS_AHEAD <= run.limit.tokens
  );
}
