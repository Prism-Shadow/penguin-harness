// How a run is kept from standing still. The hook has a turn whenever a subagent ends, but nobody
// calls it when none does: the model cannot be reached, a start was refused with nobody else at
// work, or a subagent hangs. So every answer says after how many seconds the hook wants to be asked
// again (`wake_after_s`), and a run with nobody at work for some minutes is over.
import path from "node:path";
import { dueAt, lastSignOf, SILENT_MS, unstaffed, working } from "./crew.mjs";
import { readJson } from "./files.mjs";
import { settledAt } from "./steps.mjs";

/** With nobody at work for so long a run ends; an outage of the model gets longer to pass. */
const IDLE_MS = 5 * 60_000;
const OUTAGE_MS = 15 * 60_000;
const mostIdle = (run) => (run.unreached_at ? OUTAGE_MS : IDLE_MS);
/** The shortest and the longest time between two looks, in seconds. */
const [SHORTEST_S, LONGEST_S] = [10, 300];
/** A sign within the first so many ms belongs to the start; one who works is quiet no longer than the second. */
const [STARTED_MS, QUIET_MS] = [30_000, 3 * 60_000];
/** Asked so much later than it wanted, the hook was not there to see what happened. */
const AWAY_MS = 90_000;

/**
 * Notes that the run is looked at. After a sleep of the machine, a restart of the server or a long
 * turn of the main Agent everybody looks silent, so the time is counted from here on.
 */
export function wakeUp(run) {
  if (Date.now() - Date.parse(run.look_at) > AWAY_MS) run.awake_from = new Date().toISOString();
}

/** When somebody last went to work or came home, in ms. */
const lastMove = (run) =>
  Math.max(
    ...[run.awake_from, run.went_on_at, run.started_at].map((at) => Date.parse(at) || 0),
    ...(run.crew ?? [])
      .filter((w) => w.subagent)
      .flatMap((w) => [w.at, w.home_at])
      .map((at) => Date.parse(at) || 0),
  );

/**
 * Whether nobody has been at work for so long that nothing will come any more. An outage ends a run
 * only with a try that failed after its time: the model may have come back since the one before.
 */
export const standsStill = (run) =>
  working(run).length === 0 &&
  (run.unreached_at ? Date.parse(run.unreached_at) : Date.now()) - lastMove(run) > mostIdle(run);

/** When something was last handed in, in ms. */
const lastGain = (run) =>
  Math.max(
    ...[run.awake_from, run.went_on_at, ...run.jobs.map((j) => j.done_at)].map(
      (at) => Date.parse(at) || 0,
    ),
  );

/** The same for the subagents' own requests, counted from when the model last answered. */
export function outOfReach(run) {
  if (working(run).length > 0) return false;
  const answers = [run.answered_at, ...run.jobs.map((j) => j.answered_at)];
  const since = Math.max(lastGain(run), ...answers.map((at) => Date.parse(at) || 0));
  const lost = run.jobs.map((j) => Date.parse(j.offline)).filter((at) => at > since);
  return Math.max(...lost) - Math.min(...lost) > OUTAGE_MS;
}

/** Whether somebody at work has shown lately that he gets on: more than the start of his Trace. */
const getsOn = (run) =>
  working(run).some((w) => {
    const sign = lastSignOf(run, w);
    return sign - Date.parse(w.at) > STARTED_MS && Date.now() - sign < QUIET_MS;
  });

/**
 * Whether subagents hang one after the other: somebody fell silent who was started after another one
 * had, nobody handed in anything in between, and nobody gets on beside them. More tries would only
 * make the user wait.
 */
export function allHang(run) {
  if (getsOn(run)) return false;
  const since = lastGain(run);
  const lost = (run.crew ?? []).filter((w) => w.lost && !w.away && Date.parse(w.home_at) > since);
  const first = Math.min(...lost.map((w) => Date.parse(w.home_at)));
  return lost.some((w) => Date.parse(w.at) >= first);
}

/** When a job was handed in by somebody whose turn goes on, it counts a little later. */
function countsAt(run, w) {
  const job = run.jobs.find((j) => j.id === w.job && j.state === "started");
  const at = job && readJson(path.join(job.dir, "passed.json"))?.at;
  return at ? settledAt(run, at) : Infinity;
}

/** After how many seconds something may be due that no end of a subagent announces. */
export function nextLook(run) {
  const now = Date.now();
  const crew = working(run);
  const times = [
    ...unstaffed(run)
      .map((job) => dueAt(run, job))
      .filter((at) => at > now),
    ...crew.flatMap((w) => [lastSignOf(run, w) + SILENT_MS, countsAt(run, w)]),
    ...(crew.length === 0 ? [lastMove(run) + mostIdle(run)] : []),
  ];
  const seconds = Math.ceil((Math.min(...times) - now) / 1000) + 1;
  const after = Math.min(Math.max(seconds, SHORTEST_S), LONGEST_S);
  run.look_at = new Date(now + 1000 * after).toISOString();
  return after;
}
