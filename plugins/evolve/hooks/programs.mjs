// How a program gets better. The result is run, so nobody has to think which version is ahead:
// some first versions are made side by side, the open trials choose the best of them, and one
// subagent improves that one with those trials before his eyes. Whether the outcome is a gain is
// decided on sealed trials, which have neither chosen nor shaped it (tally.mjs), and by two fresh
// judges for everything a trial does not show. A set that was used is open from then on, so
// another round needs new ones; they are written while it is worked on.
import path from "node:path";
import { METHODS } from "./briefs.mjs";
import { openSets, openTrials, sealed, textOf, unseal } from "./cases.mjs";
import { confirm, usedUp } from "./confirm.mjs";
import { lengthOf, writeJson } from "./files.mjs";
import { copyWork, readOthers, roomFor } from "./jobs.mjs";
import { answerOf, sameWork, taskOf } from "./judges.mjs";
import { layOpen } from "./open.mjs";
import { programBrief } from "./program-brief.mjs";
import { faultsOf } from "./rounds.mjs";
import { doneJob, frozenWork, givenUp, pending, resultOf, runDir, want } from "./steps.mjs";
import { wantWork } from "./upgrade.mjs";

/** How many more first versions of the user's own task are made beside the one he is shown. */
const MORE = 3;
/** The most rounds on one task before the user is asked whether to go on. */
const MOST_ROUNDS = 7;

/** The first versions of a case beside its baseline. A harder task has a second try at it anyway. */
export const others = (c) =>
  c.at === "" ? Array.from({ length: MORE }, (_, i) => `more-${i + 1}`) : [`${c.at}without-2`];

/** Has them made, in the words the first one is made from; true once all are there or lost. */
export function makeOthers(run, c) {
  const steps = others(c).filter((step) => !givenUp(run, step));
  for (const step of steps) wantWork(run, step, c.task);
  return steps.every((step) => doneJob(run, step) || givenUp(run, step));
}

/** The first versions with the trials each passes: the baseline first, so that it stays where none is ahead. */
function chooseFirst(run, c) {
  const passed = Object.entries(readOthers(runDir(run), c.base));
  const [step] = passed.reduce((best, one) => (one[1].length > best[1].length ? one : best));
  c.chosen = {
    step,
    of: openTrials(run, c).filter((t) => t.expect).length,
    passed: passed.map(([, ids]) => ids.length),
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
    const n = c.rounds.length + 1;
    const method = METHODS[Math.min(n - 1, METHODS.length - 1)];
    const from = c.next ?? chooseFirst(run, c);
    c.rounds.push({ n, step: `${c.at}round-${n}`, method: method.id, from });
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
  const known = [c.base, ...c.rounds.filter((r) => r !== round && !r.lost).map((r) => r.step)];
  const same_as = known.find((step) => sameWork(run, step, round.step));
  if (same_as) {
    Object.assign(round, { scored: true, unchanged: true, same_as });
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
  const state = confirm(run, c);
  if (state === null) return null;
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
  const spec = { first_length, task_text: textOf(c), open: openSets(c) };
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
      method: METHODS.find((m) => m.id === round.method),
      again: before.length > 0,
      own: round.from === c.base,
      length: { first: first_length, most: roomFor(first_length) },
      ...taskOf(run, c),
    });
  });
}
