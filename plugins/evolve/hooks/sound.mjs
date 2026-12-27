// The trials of the task a lesson is tried on, looked at once more. Two people who read a task alike
// can both read it wrong, and a trial can rest on something the task never speaks of; then whoever
// does the task closely fails it, with a lesson and without. So a trial that every try without the
// lesson fails is worked out a third time, from the task alone. It counts only if the same comes out;
// else it is left out, and nothing is put in its place. The tries with the lesson have no part in
// this, so it can favour neither side.
import { asTried, freeze, isMeasured, trialSet, trialsNamed, wantSolve } from "./cases.mjs";
import { countBrief } from "./briefs.mjs";
import { pending, resultOf, want } from "./steps.mjs";
import { agrees, asRuled, LEAST_AGREED, valued } from "./trials.mjs";

/**
 * The case as its tries are scored; null while somebody is at it, `{ few }` when too few trials are
 * left to tell anything. `tries` are the steps without the lesson, all done.
 */
export function sound(run, c, tries) {
  if (!isMeasured(c)) return c;
  const known = (run.sound ??= {})[c.at] ?? look(run, c, tries);
  if (!known) return null;
  run.sound[c.at] = known;
  if (known.few) return { few: true };
  return known.set ? asTried(c, known.set, trialsNamed(run, known.set)) : c;
}

function look(run, c, tries) {
  const set = trialSet(c);
  const count = `${c.at}recount-1`;
  const spec = { trials: set, each: tries };
  const counted = want(run, count, "count", spec, (_dir, check) =>
    countBrief({ check, lang: run.language }),
  );
  if (pending(run, count)) return null;
  // Of the user's own task, done again from nothing, some may have been ruled on.
  const all = asRuled(trialsNamed(run, set), c.ruled);
  // Without the count nobody knows which to look at, and they stand as two have agreed on them.
  const passed = counted ? Object.values(resultOf(run, count).passed).flat() : null;
  const failed = passed ? valued(all).filter((t) => !passed.includes(t.id)) : [];
  const step = `${c.at}rework-1`;
  // One kept from an earlier run has its standard and no more.
  const criteria = c.criteria ?? c.standard.map(({ trials: _, ...k }) => k);
  if (failed.length > 0) wantSolve(run, step, { ...c, criteria }, { trials: failed });
  if (pending(run, step)) return null;
  const again = failed.length > 0 ? resultOf(run, step)?.solved : [];
  const out = again ? failed.filter((t, i) => !agrees(t, again[i])).map((t) => t.id) : [];
  const kept = all.filter((t) => !out.includes(t.id));
  const known = { of: all.length, failed: failed.length, out: out.length };
  if (kept.length < LEAST_AGREED) return { ...known, few: true };
  if (kept.length === trialsNamed(run, set).length) return known;
  freeze(run, `${c.at}sound`, { trials: kept });
  return { ...known, set: `${c.at}sound` };
}
