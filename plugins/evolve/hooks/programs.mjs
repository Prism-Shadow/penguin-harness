// How a program gets better. The result is run, so nobody has to think which version is ahead:
// some first versions are made side by side, the open trials choose the best of them, and one
// subagent mends that one, step by step, on what it fails and on the inputs where the versions do
// not print the same (apart.mjs). Whether the outcome is a gain is decided on sealed trials, which have neither chosen nor shaped it (tally.mjs), and by two fresh
// judges for everything a trial does not show. A set that was used is open from then on, so
// another round needs new ones; they are written while it is worked on.
import path from "node:path";
import { found, inputs } from "./apart.mjs";
import { countBrief } from "./briefs.mjs";
import {
  guarded,
  openSets,
  openTrials,
  ruled,
  sealed,
  textOf,
  unseal,
  wishesFor,
  wishRoom,
} from "./cases.mjs";
import { bestOf } from "./compare.mjs";
import { confirm, usedUp } from "./confirm.mjs";
import { lengthOf, writeJson } from "./files.mjs";
import { copyWork, roomFor } from "./jobs.mjs";
import { answerOf, sameWork, taskOf } from "./judges.mjs";
import { lineRoom } from "./lines.mjs";
import { layOpen } from "./open.mjs";
import { programBrief } from "./program-brief.mjs";
import { faultsOf } from "./rounds.mjs";
import { doneJob, frozenWork, givenUp, pending, resultOf, want } from "./steps.mjs";
import { TRIES, wantWork } from "./upgrade.mjs";
import { keepsCount } from "./wishes.mjs";

/** How many more first versions of the user's own task are made beside the one he is shown. */
const MORE = 3;
/** The most rounds on one task before the user is asked whether to go on. */
const MOST_ROUNDS = 7;

/** The first versions of a case beside its baseline. A harder task has more than one try at it anyway. */
export const others = (c) =>
  c.at === ""
    ? Array.from({ length: MORE }, (_, i) => `more-${i + 1}`)
    : Array.from({ length: TRIES - 1 }, (_, i) => `${c.at}without-${i + 2}`);

/** Has them made, in the words the first one is made from; true once all are there or lost. */
export function makeOthers(run, c) {
  const steps = others(c).filter((step) => !givenUp(run, step));
  for (const step of steps) wantWork(run, step, c.task);
  return steps.every((step) => doneJob(run, step) || givenUp(run, step));
}

/** Those who made them write inputs, too, on which the versions are compared. */
export const askInputs = (run, c) => inputs(run, c, others(c).length);

/**
 * The first version to go on from; null while one of them is still being made or counted. Somebody
 * runs the open trials and the inputs on all of them with his check command. The baseline comes first, so that it
 * stays where none is ahead.
 */
function chooseFirst(run, c) {
  if (c.chosen) return c.chosen.step;
  // Both are asked for at once.
  if ([makeOthers(run, c), askInputs(run, c)].includes(false)) return null;
  const each = [c.base, ...others(c).filter((step) => doneJob(run, step))];
  const pick = `${c.at}pick-1`;
  // One that is longer than the user wants it is no start, however much it gets right. The first
  // result is always among those that will do, for it is what the others are held against.
  const room = wishRoom(run, c);
  const fit = each.filter((step) => keepsCount(frozenWork(run, step), room));
  const spec = { trials: `${c.at}trials`, each, inputs: c.inputs.set, fit };
  const known = want(run, pick, "count", spec, (dir, check) =>
    countBrief({ check, lang: run.language }),
  );
  if (pending(run, pick)) return null;
  // Without the count nobody knows of a better one, so the round begins with what the user has.
  const { passed } = known ? resultOf(run, pick) : { passed: { [c.base]: [] } };
  const step = known ? bestOf(passed, fit) : c.base;
  c.chosen = {
    step,
    ...(fit.length < each.length ? { fit: fit.length } : {}),
    of: openTrials(run, c).filter((t) => t.expect).length,
    passed: Object.values(passed).map((ids) => ids.length),
  };
  return step;
}

/**
 * Works on a case until a gain is confirmed (`c.gain`) or the limit is reached (`c.limit`); true
 * once it is over.
 */
export function improveProgram(run, c, atLimit) {
  if (c.gain || c.limit) return true;
  c.rounds ??= [];
  c.best ??= { step: c.base, ...c.first };
  c.start_score ??= c.first.score;
  for (;;) {
    const last = c.rounds.at(-1);
    if (last && !last.scored) {
      const state = finish(run, c, last);
      if (state === null) return false;
      if (state) return true;
    }
    c.late ||= c.rounds.length > 0 && atLimit(run);
    if (c.late || c.short || usedUp(run) || c.rounds.length >= (c.most ??= MOST_ROUNDS)) {
      c.limit = true;
      return true;
    }
    // They take as long as the round does, so they are written from here on.
    sealed(run, c);
    const guard = guarded(run, c);
    const from = c.next ?? chooseFirst(run, c);
    if (!from) return false;
    // A later round has the trials the one before it was held against, and what those showed.
    if (!found(run, c, resultOf(run, `${c.at}pick-1`))) return false;
    if (!guard) return false;
    const n = c.rounds.length + 1;
    c.rounds.push({ n, step: `${c.at}round-${n}`, from });
  }
}

/** Takes a round to its end: true with a confirmed gain, false without one, null while it goes on. */
function finish(run, c, round) {
  if (!wantRound(run, c, round)) {
    Object.assign(round, { scored: true, lost: true });
    return false;
  }
  // Asked at every step, so that what is missing is written while the round is worked on.
  const enough = sealed(run, c);
  if (pending(run, round.step) || !doneJob(run, round.step)) return null;
  const settled = ruled(run, c, round);
  const known = [c.base, ...c.rounds.filter((r) => r !== round && !r.lost).map((r) => r.step)];
  const same_as = [...known, round.from].find((step) => sameWork(run, step, round.step));
  if (same_as) {
    if (settled === null) return null;
    // Nobody is asked about it, so the sealed trials stay sealed. One nobody has scored has no
    // points for the chart.
    Object.assign(round, { scored: true, unchanged: true, same_as });
    if (!known.includes(same_as)) round.lost = true;
    return false;
  }
  if (enough === null) return null;
  if (!enough) {
    // Too few trials to tell a gain from chance: nothing is claimed.
    Object.assign(round, { scored: true, lost: true });
    c.short = true;
    return false;
  }
  c.best = { step: round.step, open: resultOf(run, round.step).open };
  round.confirmed ??= confirm(run, c);
  const state = round.confirmed;
  // What the next round is held against has to be settled first; a gain does not wait for it.
  if (state === null || (!state && settled === null)) return null;
  const { scores, tally } = c.confirmations.at(-1);
  Object.assign(round, {
    scored: true,
    helped: state,
    from_total: scores[c.base].total,
    total: scores[round.step].total,
    score: scores[round.step],
  });
  if (state) {
    c.best.score = scores[round.step];
    return true;
  }
  c.best = { step: c.base, ...c.first };
  // What did not lose is worth going on from, whatever else was against it.
  c.next = tally.won >= tally.lost ? round.step : round.from;
  unseal(c);
  return false;
}

function wantRound(run, c, round) {
  const first_length = lengthOf(answerOf(run, c.base));
  const spec = {
    first_length,
    task_text: textOf(c),
    open: openSets(c),
    ruled: c.ruled,
    guard: c.guard?.set,
    room: wishRoom(run, c),
  };
  return want(run, round.step, "optimize", spec, (dir, check, real) => {
    const best = frozenWork(run, round.from);
    copyWork(best, path.join(real, "best"));
    if (round.from !== c.base) copyWork(frozenWork(run, c.base), path.join(real, "first"));
    copyWork(best, real);
    layOpen(real, openTrials(run, c));
    writeJson(path.join(real, "faults.json"), faultsOf(c, c.first));
    const before = c.rounds.filter((r) => r !== round && !r.lost && !r.unchanged);
    for (const r of before)
      writeJson(path.join(real, "notes", `round-${r.n}.json`), resultOf(run, r.step));
    return programBrief({
      dir,
      check,
      guard: c.guard?.kept,
      again: before.length > 0,
      own: round.from === c.base,
      length: { first: first_length, most: roomFor(first_length) },
      lines: lineRoom(path.join(best, "files")),
      wishes: { asked: wishesFor(run, c), room: spec.room },
      ...taskOf(run, c),
    });
  });
}
