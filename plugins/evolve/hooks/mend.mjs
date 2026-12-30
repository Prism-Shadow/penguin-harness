// A better answer may still say something false, and the user would act on it. So before a gain
// counts, every place a judge calls wrong is settled: what only one of the two marked is looked at
// by a third; what is wrong is corrected in that place alone, and one more reader looks at the
// correction. Where that does not succeed the gain is not confirmed. An answer nobody marked costs
// nothing here. Of a program the user gets no such sentence at all (`programAnswer`).
import path from "node:path";
import { mendFits } from "./budget.mjs";
import { writeJson } from "./files.mjs";
import { copyWork } from "./jobs.mjs";
import { safeFor, taskOf } from "./judges.mjs";
import { lookBrief, mendBrief, recheckBrief } from "./mend-briefs.mjs";
import { falsePlaces, lookSheet, REST, stands } from "./places.mjs";
import { wordsIn } from "./shown.mjs";
import { doneJob, frozenWork, neutral, resultOf, want } from "./steps.mjs";
import { textOf, wishRoom } from "./cases.mjs";

/** The places judges call wrong in the frozen work of a step, by their marks in a confirmation. */
export const wrongIn = (run, answer, step) =>
  falsePlaces(wordsIn(frozenWork(run, step)), answer.doubted[step] ?? []);

/** Whether a judge calls something in a result false and nobody has settled that. */
export const saysWrong = (c, step) =>
  c.clearing?.step === step ||
  (c.confirmations ?? []).some((x) => x.doubted[step]?.some((m) => m.wrong && !m.upheld)) ||
  (c.best?.step === step && Boolean(c.best.unsupported?.some((m) => m.wrong)));

/** The work a confirmed gain stands for: the corrected one, where something had to be corrected. */
export const workOf = ({ step, mended }) => mended ?? step;

/**
 * Settles what the two judges of a confirmation, number `n`, call wrong in its result. Null while
 * somebody is at it, with `c.clearing` set; then what came of it: `{ wrong, upheld, mended }`, all
 * of them left out where nobody marked anything, and `left` when something wrong still stands there.
 */
export function clear(run, c, n, answer) {
  const { step } = answer;
  const places = wrongIn(run, answer, step).map((place) => ({
    ...place,
    words: place.sentences.length > 0 ? place.sentences.join(" ") : place.marks[0].part,
    whys: place.marks.flatMap((m) => m.why ?? []).filter(safeFor(run, c)),
  }));
  if (places.length === 0) return {};
  const [lone, sure] = [places.filter((p) => !p.both), places.filter((p) => p.both)];
  c.clearing = { n, step, look: lone.length > 0 };
  const over = (what) => {
    delete c.clearing;
    return what;
  };
  let upheld = [];
  if (lone.length > 0) {
    const looked = look(run, c, `${c.at}look-${n}`, lone, step);
    if (looked === null) return null;
    upheld = looked ? lone.filter((_, i) => stands(looked, String(i + 1))) : [];
    for (const { marks } of upheld) for (const m of marks) m.upheld = true;
  }
  const wrong = [...sure, ...lone.filter((p) => !upheld.includes(p))];
  const found = {
    ...(wrong.length > 0 ? { wrong: wrong.length } : {}),
    ...(upheld.length > 0 ? { upheld: upheld.length } : {}),
  };
  if (wrong.length === 0) return over(found);
  const left = { ...found, left: true };
  const mend = `${c.at}mend-${n}`;
  if (!doneJob(run, mend) && !c.mending && !mendFits(run)) return over(left);
  // What was learned from it may rest on what is wrong, so nobody goes on with that.
  c.mending = true;
  const correct = want(run, mend, "mend", specOf(run, c, wrong), (dir, check, real) => {
    copyWork(frozenWork(run, step), path.join(real, "before"));
    copyWork(frozenWork(run, step), real);
    return mendBrief({ dir, check, ...taskOf(run, c), places: named(wrong) });
  });
  if (correct && !doneJob(run, mend)) return null;
  const again = correct && look(run, c, `${c.at}recheck-${n}`, wrong, step, mend);
  if (again === null) return null;
  delete c.mending;
  const right = again && Object.keys(again.looked).every((id) => stands(again, id));
  return over(right ? { ...found, mended: mend } : left);
}

const named = (places) => places.map(({ words, whys }, i) => ({ id: String(i + 1), words, whys }));
const specOf = (run, c, places) => ({
  places: places.map(({ sentences }) => ({ sentences })),
  task_text: textOf(c),
  room: wishRoom(run, c),
});

/**
 * One reader on some places of a result, and on what a correction (`mend`) made of them. Null while
 * he is at it, false when nobody came back with an answer.
 */
function look(run, c, step, places, from, mend) {
  const ids = [...places.map((_, i) => String(i + 1)), ...(mend ? [REST] : [])];
  const asked = want(run, step, "look", { ids }, (dir, check, real) => {
    const copy = (work, to) => copyWork(frozenWork(run, work), path.join(real, to), neutral(run));
    copy(mend ?? from, "work");
    if (mend) copy(from, "before");
    writeJson(path.join(real, "look.json"), lookSheet(ids));
    const common = { dir, check, ...taskOf(run, c), places: named(places) };
    return mend ? recheckBrief({ ...common, changes: resultOf(run, mend) }) : lookBrief(common);
  });
  if (!asked) return false;
  return doneJob(run, step) ? resultOf(run, step) : null;
}
