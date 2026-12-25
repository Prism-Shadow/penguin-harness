// Who does the jobs. Only the main Agent can start subagents, and every time it does it says
// something, so it starts a whole crew at once: enough to get to the next thing worth telling the
// user. A subagent whose job is not due yet runs `next`, which waits without a request and hands it
// the job; one that is done may be handed another, as long as nothing it has seen can sway it.
import fs from "node:fs";
import path from "node:path";
import { authorsOf, batchOf, byMoments, GUARD, isMeasured, needsKey } from "./cases.mjs";
import { randomId, readText, visiblePath, writeJson, writeLauncher, writeText } from "./files.mjs";
import { THEN } from "./jobs.mjs";
import { momentCrew, momentPast } from "./moments.mjs";
import { newsOf } from "./report.mjs";
import { briefOf, doneJob, givenUp } from "./steps.mjs";
import { LEAST_SEALED } from "./tally.mjs";
import { AUTHORS } from "./trials.mjs";
import { TRIES } from "./upgrade.mjs";
import {
  doneNotices,
  nothingRuns,
  refusedStarts,
  startedSubagents,
  stoppedSubagents,
  turnEndedAt,
} from "./trace.mjs";

/** How many subagents the harness lets one conversation have at work. */
const MOST_AT_ONCE = 8;
/** One that waits and has given no sign for so long waits no more: its process died with the server. */
const LOST_MS = 120_000;

const folder = (run, id) => path.join(run.scratchpad, "evolve", "crew", id);
const crewOf = (run) => run.crew ?? [];
const jobOf = (run, w) => run.jobs.find((j) => j.id === w.job);
const busy = (run, w) => Boolean(w.job) && !jobOf(run, w).ended;
/** Those who can still do something; `over` is set as soon as one's own Trace shows its end. */
const alive = (run) => crewOf(run).filter((w) => !w.over);

/** The subagents whose end the main Session has not been told yet. */
export const atWork = (run) => crewOf(run).filter((w) => w.subagent && !w.told);
/** What the main Agent has to do about those who still work on a run that was cut off. */
export function leaveOff(run) {
  // The notices nobody waits for any more join the turn, behind what it is asked for.
  const aside =
    atWork(run).length > 0
      ? "Notices of the run's subagents may stand below; there is nothing to do or to say about them. "
      : "";
  const left = atWork(run).filter((w) => !w.over);
  return left.length === 0
    ? aside
    : `${aside}First stop the run's subagents that still work: call input_subagent once for each of these, with \`abort: true\` and no prompt, all in one go: ${left.map((w) => w.subagent).join(", ")}. `;
}
/** Whether nobody the next message waits for is still at work. */
export const allHome = (run) => !atWork(run).some((w) => w.main && !w.over);

// ---------------------------------------------------------------- who can do what

/** Whether a job is the step somebody was started for; `*with-1` is that step on any task. */
const fits = (step, name) =>
  name.startsWith("*")
    ? step === name.slice(1) || step.endsWith(`-${name.slice(1)}`)
    : step === name;

/** Whether a step is behind the run or cannot come any more. */
function past(run, name) {
  if (name.startsWith("*")) {
    const at = run.tried_on?.at;
    const step = at !== undefined && `${at}${name.slice(1)}`;
    // Both may have nothing to do: a trial that every try fails is no rule, and one text was read.
    if (/^\*(recount|rework)-/.test(name) && run.sound?.[at]) return true;
    if (/^\*read-/.test(name) && run.read) return true;
    return Boolean(run.check || (step && (doneJob(run, step) || givenUp(run, step))));
  }
  if (doneJob(run, name) || givenUp(run, name)) return true;
  const author = /^case-(\d+)$/.exec(name);
  if (author) return run.cases[Number(author[1])] !== undefined;
  const [, , k = 0, step] = /^(case-(\d+)-)?(.*)$/.exec(name);
  const c = run.cases[Number(k)];
  if (!c) return false;
  if (c.none) return true;
  const [kind, n] = step.split("-");
  const gone = byMoments(c) ? momentPast(c, kind, Number(n)) : undefined;
  if (gone !== undefined) return gone;
  const over = Boolean(c.gain || c.limit || c.full);
  if (step.startsWith(GUARD)) return over || Boolean(c.guard);
  const scored = () => over || Boolean(c.rounds?.find((r) => r.n === Number(n))?.scored);
  if (kind === "trials" || kind === "solve") return (c.batches ?? 0) >= batchOf(Number(n));
  if (kind === "dispute") return (c.batches ?? 0) >= Number(n);
  if (kind === "more") return false;
  if (kind === "pick") return Boolean(c.chosen);
  if (kind === "inputs") return Boolean(c.inputs);
  if (kind === "decide") return Boolean(c.found);
  if (kind === "key" || kind === "agree") return Boolean(c.standard);
  if (kind === "review" || kind === "settle") return Boolean(c.first);
  if (kind === "round" || kind === "score" || kind === "rule") return scored();
  if (["look", "mend", "recheck"].includes(kind) && c.clearing?.n === Number(n)) return false;
  if (["confirm", "look", "mend", "recheck"].includes(kind))
    return over || (c.confirmations?.length ?? 0) >= Number(n);
  return false;
}

/**
 * What a subagent does next out of the turns it was started for. Each turn is a list of steps, and
 * it does the first of them that comes. A turn that cannot come any more is dropped.
 * `{ job, left }`, `{ left }` while it has to wait, or null when nothing is left for it.
 */
function turnFor(run, w) {
  const left = w.turns.filter((turn) => turn.some((name) => !past(run, name)));
  if (left.length === 0) return null;
  for (const turn of left) {
    const job = run.jobs.find(
      (j) => j.state === "issued" && !j.worker && turn.some((name) => fits(j.step, name)),
    );
    if (job) return { job, left: left.filter((t) => t !== turn) };
  }
  return { left };
}

function give(run, w, { job, left }) {
  Object.assign(w, { job: job.id, turns: left, given_at: new Date().toISOString() });
  job.worker = w.id;
  if (left.length > 0) writeJson(path.join(job.dir, THEN), { next: w.next });
  if (w.state === "started") begun(w, job);
}
const begun = (w, job) =>
  Object.assign(job, {
    ...(job.state === "dropped" ? {} : { state: "started" }),
    session: w.session,
    subagent: w.subagent,
    started_at: new Date().toISOString(),
  });

// ---------------------------------------------------------------- the crew for the next stretch

/**
 * Who it takes to get to the next thing worth telling, the most needed first: `main` for those the
 * next message waits for, `side` for those who prepare the task a lesson will be tried on. Whoever
 * judges a result has not worked on it; whoever tries a task has seen neither it nor a good answer
 * to one like it; whoever improves a result or writes the lesson has seen no key conclusion, no
 * sealed trial and nothing of the task the lesson is tried on.
 */
function wanted(run) {
  const k = run.at ?? 0;
  const c = run.cases[k];
  // What follows a gain is the same for every kind of result.
  if (byMoments(run.cases[0]) && !run.cases[0].gain) {
    const own = run.cases[0];
    const crew = momentCrew(own, needsKey(own.criteria));
    return [...crew, ...leftOver(run, crew)].map((turns) => ({ turns, main: true }));
  }
  const p = k === 0 ? "" : `case-${k}-`;
  const alone = run.cases[k + 1]?.none;
  const q = alone ? `${p}again-` : `case-${k + 1}-`;
  const { criteria } = c?.criteria ? c : run.cases[0];
  const [runs, facts] = [criteria.some((x) => x.run), needsKey(criteria)];
  const steps = (...names) => names.map((name) => [name]);
  const key = (at, n) => (facts ? [`${at}key-${n}`] : []);
  const settles = (at) =>
    steps(...(runs ? [`${at}dispute-1`] : []), ...(facts ? [`${at}agree`] : []));
  // Whoever has written trials works out those of the author beside him.
  const author = (at, n) => [`${at}trials-${n}`, `${at}solve-${n % 2 === 1 ? n + 1 : n - 1}`];
  const both = (at, n) => steps(...(runs ? author(at, n) : []), ...key(at, n));
  // The guard set of a program: each works out those of the next one, the first settles.
  const guards = AUTHORS.guard.count;
  const guard = (n) =>
    runs && c && !c.guard && !c.gain
      ? steps(
          `${p}${GUARD}trials-${n}`,
          `${p}${GUARD}solve-${(n % guards) + 1}`,
          ...(n === 1 ? [`${p}${GUARD}dispute-1`] : []),
        )
      : [];
  const [main, side, late] = [[], [], []];
  const each = (of) => Array.from({ length: TRIES }, (_, i) => of(i + 1));
  // Those who try the next task as it is. Before the first score of a program there is no room for
  // them, and a task that is done again itself is not tried before there is a gain.
  const plain = (alone ? c.gain : c?.first || !runs) ? each((n) => steps(`${q}without-${n}`)) : [];
  // Whether the next message is the last one, so that the trial of the lesson is waited for. On the
  // user's own task a confirmed gain is worth a message before that.
  const asking = run.jobs.some((j) => /confirm-\d+-1$/.test(j.step) && !j.done_at);
  const last = k > 0 ? Boolean(c?.gain) || asking : Boolean(run.handover);

  // Up to the first score. Nobody is started for what comes after it: while one of these is
  // waited for, that score would not be told.
  if (!c?.first) {
    if (k === 0) main.push(steps("base"));
    else main.push(steps(`case-${k}`), ...each((n) => steps(`${p}without-${n}`)));
    for (const n of [1, 2]) main.push([...both(p, n), [`${p}review-${n}`]]);
    main.push([...settles(p), [`${p}settle`]]);
    // Whoever has made another version writes inputs on which they are compared.
    if (runs && k === 0) side.push(...[1, 2, 3].map((n) => steps(`more-${n}`, `inputs-${n}`)));
  } else {
    const newest = c.rounds?.at(-1);
    const n = newest && !newest.scored ? newest.n : (newest?.n ?? 0) + 1;
    const m = (c.confirmations?.length ?? 0) + 1;
    const measured = isMeasured(c);
    // A program's round goes straight to the judges who confirm its gain.
    const sealing = measured && !c.gain && c.held.trials.length < LEAST_SEALED;
    // So does the first round of any other result; whoever worked on it then writes the lesson.
    const at_once = n === 1 && m === 1 && !c.gain;
    // Something wrong in the better answer is settled before its gain counts. Whoever looked at it
    // as the third looks at the correction, too; it starts with a turn of the main Agent anyway.
    const { clearing } = c;
    if (clearing) {
      const looks = [
        ...(clearing.look ? [`${p}look-${clearing.n}`] : []),
        `${p}recheck-${clearing.n}`,
      ];
      main.push(steps(...looks), steps(`${p}mend-${clearing.n}`));
    }
    // The search is over then, and nobody is needed for another round.
    const settling = Boolean(clearing && c.last);
    const confirming =
      measured || at_once || settling || run.jobs.some((j) => j.step === `${p}confirm-${m}-1`);
    const learning = sealing || at_once;
    // While sealed trials are written there is no room for an author of the lesson beside the rest.
    // Whoever improves a program has the first versions compared, which shows him nothing of them.
    const comparing = measured && !c.gain && !c.found;
    const before = comparing ? [`${p}pick-1`] : [];
    if (!c.gain && !settling)
      main.push(steps(...before, `${p}round-${n}`, ...(learning ? [`${p}lesson`] : [])));
    if (!c.gain && !confirming) main.push(steps(`${p}score-${n}-1`));
    if (confirming && !settling)
      // What the two say decides what comes: what the lesson is worth, or one more round.
      main.push(
        // Neither has seen the program, so they work out what is right where the versions part.
        steps(
          ...(comparing && k > 0 ? [`${p}inputs-1`] : []),
          ...(comparing ? [`${p}decide-1`] : []),
          `${p}confirm-${m}-1`,
          ...(k > 0 ? ["*try-1-1"] : []),
        ),
        steps(
          ...(comparing ? [`${p}decide-2`] : []),
          ...(sealing ? [`${p}dispute-${c.batches + 1}`] : []),
          `${p}confirm-${m}-2`,
          ...(k > 0 ? ["*try-2-1"] : []),
        ),
      );
    // For the same reason whoever writes sealed trials then does a like part for the next task.
    if (sealing) {
      // One of them settles what is said against an open trial; his own are written by then.
      const rule = `${p}rule-${n}`;
      const then = alone ? [] : [both(q, 1), both(q, 2), settles(q)];
      for (const [i, n] of authorsOf(c.batches + 1).entries())
        side.push([
          ...steps(
            ...author(p, n),
            ...(i === 0 ? [rule] : []),
            // He has seen neither the program nor what any version prints.
            ...(i === 1 && comparing ? [`${p}decide-3`] : []),
          ),
          ...(then[i] ?? []),
        ]);
    }
    if ((confirming || c.gain) && !learning) main.push(steps(`${p}lesson`));
    if (measured ? c.gain : confirming || c.gain) {
      const tries = each((n) => steps(`*with-${n}`));
      // The first looks at the trials before he judges; he has seen neither the lesson nor a try.
      const checks = measured
        ? [steps("*recount-1", "*rework-1", "*try-1-1"), steps("*try-2-1")]
        : ["*try-1-1", "*try-2-1", "*try-1-2", "*try-2-2"].map((name) => steps(name));
      if (last) main.push(steps("*read-1"), ...tries, ...plain.splice(0), ...checks);
      else late.push(...tries);
    }
    // He has nothing but the lesson and the task, so he can be nobody who has worked on either.
    if ((confirming || c.gain) && !last) late.unshift(steps("*read-1"));
  }
  const left = leftOver(run, [...main, ...side, ...plain, ...late]);
  if (!alone) {
    side.push([...steps(`case-${k + 1}`), ...guard(1)]);
    for (const n of [1, 2]) side.push([...guard(n + 1), ...both(q, n)]);
    side.push(settles(q));
  } else for (const n of [1, 2, 3]) side.push(guard(n));
  side.push(...plain, ...late);
  return [
    ...[...main, ...left].map((turns) => ({ turns, main: true })),
    ...side.map((turns) => ({ turns, main: last })),
  ];
}

/** The jobs that wait for somebody. */
const unassigned = (run) => run.jobs.filter((j) => j.state === "issued" && !j.worker);
/** The jobs nobody of a crew would do: one that has to be done over, or that came late. */
function leftOver(run, crew) {
  const known = crew.flat(2);
  return unassigned(run)
    .filter((j) => !known.some((name) => fits(j.step, name)))
    .map((j) => [[j.step]]);
}

/**
 * With less room than asked for, those who would only wait must not keep out who can begin: they
 * would go home one after the other and be started again, with the one job that all wait for left
 * lying. Where tests measure the result the crew keeps its order, which has no such stretch; where
 * judges score it, it can come once a gain is confirmed, and on every harder task; where situations
 * measure it, at any time.
 */
function inOrder(run, list) {
  const k = run.at ?? 0;
  const c = run.cases[k];
  const kept = !c || (c.standard && isMeasured(c)) || (k === 0 && !c.gain);
  if (kept && !byMoments(run.cases[0])) return list;
  const ready = ({ turns }) =>
    turns.flat().some((name) => unassigned(run).some((j) => fits(j.step, name)));
  return [...list.filter(ready), ...list.filter((x) => !ready(x))];
}

/** Whether somebody at work will do a step. */
const taken = (run, name) =>
  alive(run).some(
    (w) =>
      (!w.dismissed && w.turns.flat().includes(name)) ||
      (busy(run, w) && fits(jobOf(run, w).step, name)),
  );

/** Has whoever is missing started, as far as the harness has room, and hands out what is there. */
export function hire(run) {
  run.crew ??= [];
  const list = inOrder(run, wanted(run));
  if (list.every((x) => x.main)) for (const w of alive(run)) w.main = true;
  for (const { turns, main } of list) {
    const there = alive(run).filter((w) => w.state === "called" || busy(run, w) || turnFor(run, w));
    const dropped = atWork(run).filter((w) => w.dropped).length;
    if (there.length + dropped >= MOST_AT_ONCE) break;
    const open = turns
      .map((turn) => turn.filter((name) => !past(run, name) && !taken(run, name)))
      .filter((turn) => turn.length > 0);
    if (open.length === 0) continue;
    const id = randomId();
    const next = writeLauncher(folder(run, id), "next", ["next", run.scratchpad, id]);
    const w = { id, turns: open, main, state: "called", next, asked: 0, finished: finished(run) };
    run.crew.push(w);
    const turn = turnFor(run, w);
    if (turn?.job) give(run, w, turn);
    else writeText(path.join(folder(run, id), "BRIEF.md"), waitBrief(next));
    w.brief = visiblePath(
      w.job ? briefOf(run, jobOf(run, w)) : path.join(folder(run, id), "BRIEF.md"),
    );
    w.for = (w.job ? jobOf(run, w).step : open[0][0]).replace("*", "");
  }
}

const waitBrief = (next) => `# Your part comes later
Several people work on a task, each on a part of it. Yours begins when those before you are done.

1. Run \`${next}\` once, with \`run_in_background\` set to true. It waits for your part.
2. End your turn at once, with the one word "Waiting". Do not ask the command how far it is, do not run it a second time, and do not look into any folder.
3. When your part is there the command ends, and its output reaches you as a message. It names the file that says what to do; everything you need to know is in there. If it says that nothing is left to do, end your turn with one short sentence.
`;

// ---------------------------------------------------------------- following it

const NO_ROOM = /too many background subagents/;
function putOff(run, w) {
  const job = jobOf(run, w);
  if (job) delete job.worker;
  Object.assign(w, { over: true, told: true, state: "put off", job: undefined, gone: gone(run) });
}
/** How many have gone home. */
const gone = (run) => crewOf(run).filter((w) => w.over && w.state !== "put off").length;

/** What the main Session's Trace says: who was started, who was refused, whose end was reported. */
export function observe(run, records) {
  const started = startedSubagents(records);
  const refused = refusedStarts(records);
  const notices = doneNotices(records);
  const stopped = stoppedSubagents(records);
  for (const w of crewOf(run)) {
    if (w.state === "called") {
      const mine = path.dirname(w.brief);
      const found = started.findLast((s) => s.prompt.includes(mine));
      if (found) {
        Object.assign(w, { state: "started", session: found.session, subagent: found.id });
        if (w.job) begun(w, jobOf(run, w));
        if (found.ended) ended(run, w);
        if (w.job) retold(run, jobOf(run, w), found.said);
      } else w.refused = refused.find((r) => r.prompt.includes(mine))?.why;
      // The user has subagents of his own at work: this one has to wait for the next turn.
      if (NO_ROOM.test(w.refused) && crewOf(run).some((x) => x.subagent && !x.over)) putOff(run, w);
    }
    // The user wants no more of it, and the main Agent has seen to that without the stop command.
    if (!w.told && w.subagent && stopped.includes(w.subagent)) {
      w.stopped = true;
      ended(run, w);
    }
    const notice = !w.told && w.subagent && notices.findLast((n) => n.id === w.subagent);
    if (!notice) continue;
    if (notice.status === "stopped") w.stopped = true;
    ended(run, w);
  }
}
/** Words longer than this are not copied by a model: the subagent reads them in their file. */
const COPIED = 4000;
/** The user's words with what belongs to them, when they are short enough to be the message itself. */
export function wordsIn(file) {
  const text = readText(file)?.trim();
  return text && text.length <= COPIED ? text : null;
}
/** The user's words have to reach whoever does the task as he wrote them; if not, he reads them himself. */
function retold(run, job, prompt) {
  if (job.kind !== "work" || job.state !== "started" || !prompt) return;
  const flat = (text) => (text ?? "").replace(/\s+/g, "");
  const file = briefOf(run, job);
  if (prompt.includes(visiblePath(file))) return;
  if (flat(prompt).includes(flat(readText(file)))) return;
  run.by_file = true;
  Object.assign(job, { state: "void", why: "was given other words than the user's" });
}
function ended(run, w) {
  Object.assign(w, { over: true, told: true });
  if (w.job) jobOf(run, w).ended = true;
}

/** Lets go of whoever works on jobs that were put aside: nothing waits for him any more. */
export function letGo(run, jobs) {
  for (const w of alive(run)) {
    if (!jobs.some((j) => j.id === w.job)) continue;
    if (busy(run, w)) Object.assign(w, { over: w.state === "started", dropped: true });
    jobOf(run, w).ended = true;
    w.main = false;
  }
}

/**
 * What the subagents' own Traces say, long before the main Session hears of their ends: whose turn
 * ended with its result handed in has done its job, and who has nothing running is gone.
 */
export function follow(run) {
  for (const w of alive(run)) {
    if (w.state !== "started") continue;
    // Silent for so long that the step was given to somebody else.
    if (w.job && jobOf(run, w).state === "void" && busy(run, w)) {
      ended(run, w);
      continue;
    }
    const at = turnEndedAt(run.agent_dir, w.session);
    if (at === 0 || at <= (Date.parse(w.given_at) || 0)) continue;
    const gone = nothingRuns(run.agent_dir, w.session);
    const job = jobOf(run, w);
    const beat = fs.statSync(beatFile(run, w.id), { throwIfNoEntry: false })?.mtimeMs ?? 0;
    const lost = !busy(run, w) && Date.now() - Math.max(at, beat) > LOST_MS;
    if (job && (gone || fs.existsSync(path.join(job.dir, "passed.json")))) job.ended = true;
    if (gone || lost) w.over = true;
    if (gone && !w.given_at && !w.dismissed && turnFor(run, w)) run.quits = (run.quits ?? 0) + 1;
    // Nobody will ever be told of its end, so nothing may wait for that.
    if (lost) w.told = true;
  }
}
const beatFile = (run, id) => path.join(folder(run, id), "beat");
const WAITS = "waits";
/** One that waits shows that it is still there. */
export const beat = (run, id, waits = true) => writeText(beatFile(run, id), waits ? WAITS : "");
/**
 * Those whose command still waits, or has just been told that nothing is left: they are on their way
 * home, and end their turn within seconds.
 */
export const goingHome = (run) =>
  alive(run).filter((w) => {
    if (w.state !== "started" || busy(run, w)) return false;
    const file = beatFile(run, w.id);
    const at = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
    return readText(file) === WAITS && Date.now() - at < LOST_MS / 4;
  });
/** Whether a subagent's own Trace shows that it has ended for good. */
export const isHome = (run, w) =>
  turnEndedAt(run.agent_dir, w.session) > 0 && nothingRuns(run.agent_dir, w.session);

/** What would let the run go a step further, read cheaply by everybody who waits. */
export const signs = (run) =>
  alive(run)
    .map((w) => {
      const passed = w.job && fs.existsSync(path.join(jobOf(run, w).dir, "passed.json"));
      return [w.id, w.state, w.job, passed, w.session && turnEndedAt(run.agent_dir, w.session)];
    })
    .join("|");

/** How many may go home one after the other instead of waiting; then this model does not wait. */
const MOST_QUIT = 6;
export const nobodyWaits = (run) => run.quits >= MOST_QUIT;

/** Started so often for one step while nobody at all finished anything, it leads nowhere. */
const MOST_ALIKE = 3;
/** Whatever else goes wrong: no run needs so many subagents. */
const MOST_STARTED = 100;
/** How many jobs are over, those that came to nothing included: each step has two tries at most. */
const finished = (run) =>
  run.jobs.filter((j) => j.done_at || j.ended || !["issued", "started"].includes(j.state)).length;
/** Whether the run starts subagents and gets no further by it, which would go on for good. */
export function goesNowhere(run) {
  const since = finished(run);
  const started = crewOf(run)
    .slice(run.crew_before)
    .filter((w) => w.subagent);
  const idle = started.filter((w) => w.over && !w.job && w.finished === since);
  const often = (step) => idle.filter((w) => w.for === step).length >= MOST_ALIKE;
  return started.length > MOST_STARTED || idle.some((w) => often(w.for));
}

/** Whether a job has to be done over, or settles something wrong, that nobody at work was started for. */
export const lostWork = (run) =>
  run.jobs.some(
    (j) =>
      j.state === "issued" &&
      !j.worker &&
      (["look", "mend"].includes(j.kind) || run.jobs.some((k) => k !== j && k.step === j.step)) &&
      !alive(run).some((w) => !w.dismissed && w.turns.flat().some((name) => fits(j.step, name))),
  );

/** Whether tries at the next task stand ready that nobody at work will do. */
const unmanned = (run) =>
  Boolean(run.cases[run.at ?? 0]?.first) &&
  run.jobs.some(
    (j) => j.state === "issued" && !j.worker && /without-\d$/.test(j.step) && !taken(run, j.step),
  );
/**
 * The same, with room for one more. They need nothing but its words, so no other step is waited for.
 * Where the harness had no room for somebody, one of the others has to go home first.
 */
export const triesWait = (run) =>
  run.status === "running" &&
  alive(run).length < MOST_AT_ONCE &&
  !crewOf(run).some((w) => w.state === "put off" && w.gone >= gone(run)) &&
  unmanned(run);

/**
 * Sends those who wait home when it is the main Agent's turn: the run is over, there is a new score
 * to tell, or there is a job that nobody who is left can do.
 */
export function rest(run) {
  if (run.status !== "running" || run.due) return;
  const going = alive(run).some(
    (w) => w.state === "called" || busy(run, w) || (!w.dismissed && Boolean(turnFor(run, w)?.job)),
  );
  const news = newsOf(run).some((n) => n.wakes && !run.told?.includes(n.id));
  if (going && !news && !run.ready && !lostWork(run)) return;
  run.due = true;
  for (const w of alive(run)) if (w.main || run.ready) w.dismissed = true;
}

/** One that asks for more has handed in what it had. */
export function handedIn(run, id) {
  const w = crewOf(run).find((x) => x.id === id);
  const job = w && jobOf(run, w);
  if (job?.state === "started" && fs.existsSync(path.join(job.dir, "passed.json")))
    job.ended = true;
}

/** Whether one that waits has nothing to do yet and nothing to be told. */
export function stillWaits(run, id) {
  const w = crewOf(run).find((x) => x.id === id);
  if (!w || run.status !== "running" || w.dismissed || w.over) return false;
  const turn = turnFor(run, w);
  return Boolean(turn) && !turn.job;
}

/** What one that asks is told: its next job, that nothing is left, or null while it has to wait. */
export function nextFor(run, id) {
  const w = crewOf(run).find((x) => x.id === id);
  const free = w && run.status === "running" && !w.dismissed && !w.over;
  const turn = free ? turnFor(run, w) : null;
  if (!turn) {
    if (w) Object.assign(w, { turns: [] });
    return "Nothing is left to do. End your turn with one short sentence.";
  }
  // Its Session is known once the main Agent's turn is in the Trace.
  if (!turn.job || w.state !== "started") return null;
  give(run, w, turn);
  run.quits = 0;
  const file = visiblePath(briefOf(run, turn.job));
  if (turn.job.kind !== "work")
    return `Your part has come. What to do is written here: ${file}\nRead it and do it. What you did before has nothing to do with it.`;
  const words = wordsIn(file);
  return `Your part has come: a user's message. Do what he asks, as you always do. What you did before has nothing to do with it.\n\n${words ?? `It is in ${file}; read it there.`}`;
}

/**
 * What the next turn waits for, as the harness's `hold_notices` answer. The first result opens a
 * turn as soon as it is there; every other end is kept back until those the next message waits for
 * are all home. Being kept back is also what puts the notices to the hook before the model.
 */
export function holdOf(run) {
  const all = atWork(run);
  const running = run.status === "running";
  const first = running ? all.filter((w) => w.for === "base") : [];
  const rest = all.filter((w) => !first.includes(w));
  const awaited = rest.filter((w) => w.main);
  // Tries that nobody does wait for room: there is some as soon as those beside the next message are
  // home, or anybody where the message waits for all of them.
  const side = rest.filter((w) => !w.main);
  const beside = !running || !unmanned(run) ? [] : side.length > 0 ? [side] : rest.map((w) => [w]);
  const others = rest.filter((w) => !beside.flat().includes(w));
  const until = running && awaited.length > 0 ? awaited : others;
  const ids = (list) => list.map((w) => w.subagent);
  const holds = [
    { notices: ids(first), until: ids(first) },
    ...beside.map((list) => ({ notices: ids(list), until: ids(list) })),
    { notices: ids(others), until: ids(until) },
  ].filter((h) => h.notices.length > 0);
  return holds.length > 0 ? { hold_notices: holds } : {};
}
