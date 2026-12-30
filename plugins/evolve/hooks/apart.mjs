// More open trials for whoever improves a program, aimed at what it gets wrong. The first versions
// were made side by side; those who made them also write inputs, without saying what must come
// out. All versions run on them (`count`), the script picks the inputs on which they part
// (compare.mjs), and others work out what is right there from the user's words, without knowing
// which version printed what. A majority of the versions decides nothing. Where somebody's value
// is one that a version printed too, two have arrived at it, and the input joins the open trials.
// Where no version printed it, a third works it out from the input alone: what all of them get
// wrong shows nowhere else.
import path from "node:path";
import { decideBrief, inputsBrief } from "./briefs.mjs";
import { addOpen, briefOf, everSeen, freeze, wantSolve } from "./cases.mjs";
import { apartSheet, confirmed } from "./compare.mjs";
import { writeJson } from "./files.mjs";
import { pending, resultOf, shuffled, want } from "./steps.mjs";
import { agrees, AUTHORS, numbered, onlyAsked } from "./trials.mjs";
import { distinct } from "./variety.mjs";

/** How many share the work of deciding what is right. */
const DECIDERS = 2;

/** Has `count` people write inputs; true once `c.inputs` is there, whatever came of it. */
export function inputs(run, c, count) {
  if (c.inputs) return true;
  const { asked } = AUTHORS.inputs;
  const steps = Array.from({ length: count }, (_, i) => `${c.at}inputs-${i + 1}`);
  steps.forEach((step, i) =>
    want(run, step, "inputs", { asked }, (dir, check) =>
      inputsBrief({ dir, check, author: i + 1, asked, ...briefOf(run, c) }),
    ),
  );
  // Until the open trials are there nobody can say what these would repeat.
  if (!c.opened || steps.some((step) => pending(run, step))) return false;
  const written = steps.flatMap((step) => resultOf(run, step)?.inputs ?? []);
  const known = everSeen(run, c);
  const kept = distinct(numbered(written, known), known);
  c.inputs = { written: written.length, kept: kept.length };
  if (kept.length > 0) {
    c.inputs.set = `${c.at}inputs`;
    freeze(run, c.inputs.set, { trials: kept });
  }
  return true;
}

/** Turns what the versions part on into open trials; null while somebody works out what is right. */
export function found(run, c, counted) {
  if (c.found) return true;
  const { raised = [], ...how } = counted?.apart ?? {};
  const shares = Array.from({ length: DECIDERS }, (_, k) =>
    raised.filter((_, i) => i % DECIDERS === k),
  );
  const steps = shares.map((_, k) => `${c.at}decide-${k + 1}`);
  shares.forEach((share, k) => {
    if (share.length === 0) return;
    const sheet = apartSheet(share, shuffled);
    want(run, steps[k], "decide", { sheet }, (dir, check, real) => {
      writeJson(path.join(real, "decided.json"), sheet);
      return decideBrief({ dir, check, criteria: c.criteria, ...briefOf(run, c) });
    });
  });
  if (steps.some((step) => pending(run, step))) return null;
  const pairs = shares.flatMap((share, k) => {
    const decided = resultOf(run, steps[k])?.decided ?? [];
    return decided.map((d, i) => ({ ...share[i], d }));
  });
  // What they print is about the first thing the standard has run; it is scored nowhere.
  const criterion = c.criteria.findIndex((k) => k.run);
  const settled = pairs.flatMap((p) => {
    const { expect, because, last_line_only } = p.d;
    const how = { ...p.input, ...(last_line_only ? { last_line_only } : {}), expect, because };
    return expect ? [{ ...p, trial: { criterion, ...how }, printed_too: confirmed(p, p.d) }] : [];
  });
  const nobodys = settled.filter((p) => !p.printed_too);
  const third = `${c.at}decide-${DECIDERS + 1}`;
  if (nobodys.length > 0)
    wantSolve(run, third, c, { trials: nobodys.map((p) => p.trial), sorting: true });
  if (pending(run, third)) return null;
  const again = resultOf(run, third)?.solved;
  const agreed = nobodys.flatMap((p, i) => {
    const trial = again && agrees(p.trial, again[i]) && onlyAsked(p.trial, again[i]);
    return trial ? [{ ...p, trial }] : [];
  });
  const good = settled.flatMap((p) => (p.printed_too ? [p] : agreed.filter((q) => q.d === p.d)));
  const known = everSeen(run, c);
  const trials = distinct(
    numbered(
      good.map((p) => p.trial),
      known,
    ),
    known,
  );
  // Two that are put alike count once, here as well, since the user reads both numbers together.
  const same = (t) => JSON.stringify([t.command, t.stdin]);
  const kept = new Set(trials.map(same));
  const failed = good.filter(
    ({ printed, trial }) =>
      kept.has(same(trial)) && !confirmed({ printed: printed.slice(0, 1) }, trial),
  );
  c.found = {
    ...how,
    raised: raised.length,
    same: pairs.filter(({ d }) => d.same).length,
    undecided: pairs.filter(({ d }) => d.undecided).length,
    // Those no version printed, and how many of them the third arrived at as well.
    nobodys: nobodys.length,
    agreed: agreed.length,
    kept: trials.length,
    wrong: failed.length,
  };
  if (trials.length > 0) addOpen(run, c, trials);
  return true;
}
