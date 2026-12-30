// One evolution run: its state on disk, how it begins, what is due next and how it ends. The state
// is saved after every step, so a run goes on after a crash from where it was. The steps:
//
//   without-1 (base)  the current version does the user's task, as it would with the mode off
//   trials, key       meanwhile others write what the result is measured by, from the user's words
//   case-1            meanwhile a second task of the same kind is written, and measured likewise
//   review            two reviewers score the baseline. With nothing left to win, the run goes on to
//                     the next case, a step harder, until the current version loses points
//   round-N, score-N  an optimiser works on the best result so far; a judge says whether it helped
//   confirm-N         two fresh judges confirm the gain, blind; without one the rounds go on
//   lesson            meanwhile what worked is written down, and thrown away if there is no gain
//   read              somebody with nothing but the lesson and the next case says what he cannot follow
//   (handover)        the user gets the better result as soon as its gain is confirmed
//   with/without, try the next case, four times with the lesson and four times without, judged blind
//
// Nothing is written into the Agent before the gain is confirmed and the lesson has helped there.
import fs from "node:fs";
import path from "node:path";
import {
  accept,
  readRecord,
  recover,
  releaseAgent,
  skillHash,
  takeAgent,
  undo,
  untestedEdits,
  unwritable,
  versionOf,
  writeRecord,
} from "./agent-state.mjs";
import { limitFor, roundFits, spentTokens, usage } from "./budget.mjs";
import {
  caseOf,
  freezeWishes,
  guarded,
  isMeasured,
  ownCase,
  trialSet,
  trialsNamed,
  untouched,
} from "./cases.mjs";
import { follow, unstaffed } from "./crew.mjs";
import { allHang, outOfReach, standsStill, wakeUp } from "./pulse.mjs";
import { listFiles, randomId, readJson, readText, sha256, writeJson } from "./files.mjs";
import { breaksWish, inVain } from "./confirm.mjs";
import { saysWrong, workOf } from "./mend.mjs";
import { improve, review, searchOn } from "./rounds.mjs";
import { askInputs, improveProgram, makeOthers } from "./programs.mjs";
import { doubted, sentencesWith, wordsIn } from "./shown.mjs";
import { canTakeUp, evolutionOf, partsOf, reportText, stoppedByUser } from "./report.mjs";
import { figures, FULL, LITTLE, readCriteria, withTop } from "./score.mjs";
import {
  clearTasks,
  collect,
  doneJob,
  frozenDir,
  frozenWork,
  hashOf,
  resultOf,
  runDir,
  RunError,
  setAside,
  UNREACHED,
} from "./steps.mjs";
import { sound } from "./sound.mjs";
import { lastWrite, readSession, saidIn, userTexts } from "./trace.mjs";
import {
  keptOf,
  lengthsOf,
  lessonOf,
  privateFor,
  readBy,
  skillFiles,
  trialCase,
  tryOut,
  wantWork,
  withLesson,
  roomKnown,
  withoutLesson,
} from "./upgrade.mjs";
import { readWishes } from "./wishes.mjs";
import { copyWorkspace, dropCopy, tidy } from "./workspace.mjs";

export { RunError };

/** How many harder tasks a run climbs to when the current version has nothing to lose on them. */
const MOST_CASES = 4;

const STATE_FILE = "EVOLVE.json";
export const stateFile = (scratchpad) => path.join(scratchpad, STATE_FILE);
export const loadRun = (scratchpad) => readJson(stateFile(scratchpad)) ?? null;

/**
 * Saves the run in its own folder and, once it has begun, as the Session's current one. An offer
 * stays in its folder: several messages may wait in the queue, each with an offer of its own.
 */
export function saveRun(run) {
  writeJson(path.join(runDir(run), STATE_FILE), run);
  if (run.status !== "offered" && run.status !== "refused")
    writeJson(stateFile(run.scratchpad), run);
}

/** The run a message was offered, by its id. */
export const loadOffer = (scratchpad, id) =>
  /^[\w-]+$/.test(id ?? "")
    ? (readJson(path.join(scratchpad, "evolve", id, STATE_FILE)) ?? null)
    : null;

/** The user's language as far as the fixed texts go: Chinese, or English for everything else. */
export const languageOf = (text) =>
  /\p{Script=Han}/u.test(text) &&
  !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)
    ? "zh"
    : "en";

// ---------------------------------------------------------------- starting

/** Which build a run was made by, for whoever reads its record later; an installed one says so beside its scripts. */
function hooksVersion() {
  const { version } = readJson(path.join(import.meta.dirname, "hooks.json")) ?? {};
  return version ? { hooks: version } : {};
}

/** Prepares a run for a message sent with the mode on. Nothing starts until `begin`. */
export function offerRun({ scratchpad, session, request, follows, language, command }) {
  const now = new Date();
  const stamp = now
    .toISOString()
    .replace(/[-:]|\.\d+Z/g, "")
    .replace("T", "-");
  const run = {
    run: `${stamp}-${randomId()}`,
    ...hooksVersion(),
    status: "offered",
    session,
    scratchpad,
    agent_dir: path.dirname(path.dirname(scratchpad)),
    command,
    language: language ?? languageOf(request),
    request,
    ...(follows ? { follows } : {}),
    offered_at: now.toISOString(),
  };
  saveRun(run);
  return run;
}

/** Freezes the rubric and takes the Agent. `setup` is what the main Agent wrote. */
export function beginRun(run, setup) {
  if (run.status !== "offered") {
    throw new RunError(
      run.status === "running"
        ? "this run has begun and its standard is frozen; it cannot be changed. Leave it alone; you are called when there is something to do."
        : "this run is over.",
    );
  }
  if (loadRun(run.scratchpad)?.status === "running") {
    throw new RunError(
      "a run is already in progress in this conversation, and only one at a time may. Leave it alone and do this task yourself the normal way.",
    );
  }
  if (!setup) throw new RunError("setup.json is missing or is not valid JSON.");
  const session = readSession(run.agent_dir, run.session);
  const said = userTexts(session);
  // Before a second message there is nothing the conversation could add; what a model puts here
  // all the same is its own idea of the answer, and every worker would start from it.
  const context = said.length > 1 ? String(setup.context ?? "").trim() : "";
  const all = [run.request, ...said].join("\n");
  const { criteria, errors = [] } = readCriteria(setup.criteria, all);
  const { wishes, errors: unsaid } = readWishes(setup.wishes, all);
  errors.push(...unsaid);
  const known = figures([...said, saidIn(session)].join("\n"));
  const guessed = [...figures(context)].filter((f) => !known.has(f));
  if (guessed.length > 0) {
    errors.push(
      `\`context\` names ${guessed.join(", ")}, which nobody has said in this conversation; leave your own view of the task out`,
    );
  }
  if (errors.length > 0)
    throw new RunError(`setup.json needs a correction:\n- ${errors.join("\n- ")}`);
  const blocked = unwritable(run.agent_dir);
  if (blocked) {
    run.status = "refused";
    run.reason = blocked;
    saveRun(run);
    throw new RunError(
      `RSI Loop cannot run here: ${blocked}. Tell the user so in one sentence, before anything else (a sandbox set to "Workspace" is the usual cause), then do the task yourself the normal way.`,
    );
  }
  const holder = takeAgent(
    run.agent_dir,
    { run: run.run, session: run.session, state: stateFile(run.scratchpad) },
    lastSign(run.agent_dir),
  );
  if (holder) {
    run.status = "refused";
    run.reason = `run ${holder.run} holds the Agent`;
    saveRun(run);
    throw new RunError(
      "another conversation is evolving this Agent right now, and only one run at a time may. Tell the user so in one sentence, then do the task yourself the normal way.",
    );
  }
  // Ours now, so a write that a crash cut short is nobody's any more.
  recover(run.agent_dir);
  const meta = session.find((r) => r?.type === "session_meta");
  run.workspace = meta?.payload?.workspace || process.cwd();
  run.status = "running";
  run.phase = "baseline";
  run.started_at = new Date().toISOString();
  run.context = context;
  run.baseline_version = versionOf(run.agent_dir);
  run.untested_edits = untestedEdits(run.agent_dir);
  const standard = withTop(criteria, run.language);
  run.rubric = { criteria: standard, hash: sha256(JSON.stringify(standard)) };
  // One that could be taken up again until now has kept its copy.
  dropCopy(loadRun(run.scratchpad));
  copyWorkspace(run);
  run.jobs = [];
  run.cases = [ownCase(run)];
  freezeWishes(run, wishes);
  run.limit = limitFor(standard);
  saveRun(run);
}

/** Whether a run ended without a gain or before its time, so that the user can have it go on. */
export function canGoOn(run) {
  if (run?.status === "stopped" || run?.status === "failed") return canTakeUp(run);
  return (
    run?.status === "done" &&
    run.outcome === "rolled_back" &&
    (Boolean(run.cases[run.at ?? 0].limit) || Boolean(run.cut))
  );
}

/** Work that was cut off is done anew, by others: nobody is left of those who were at it. */
function startAfresh(run) {
  const n = (run.taken_up = (run.taken_up ?? 0) + 1);
  const steps = new Set(run.jobs.map((j) => j.step).filter((step) => !doneJob(run, step)));
  setAside(run, (step) => steps.has(step) && !step.includes("~"), `stop${n}`);
  for (const w of run.crew ?? []) {
    Object.assign(w, { over: true, told: true });
    delete w.stopped;
  }
  for (const c of run.cases) delete c.asking;
}

/** Takes up a run where it ended, with as much time and Tokens again. */
export function goOn(run) {
  if (!canGoOn(run)) throw new RunError("there is no run to go on with.");
  const hold = { run: run.run, session: run.session, state: stateFile(run.scratchpad) };
  if (takeAgent(run.agent_dir, hold, lastSign(run.agent_dir)))
    throw new RunError("another conversation is evolving this Agent right now; try again later.");
  recover(run.agent_dir);
  const spent = usage(run);
  const more = limitFor(run.rubric.criteria);
  run.idle_s = (run.idle_s ?? 0) + (Date.now() - Date.parse(run.finished_at)) / 1000;
  run.limit = {
    minutes: Math.ceil(spent.duration_s / 60) + more.minutes,
    tokens: spentTokens(spent) + more.tokens,
  };
  for (const key of [
    "outcome",
    "finished_at",
    "reported",
    "asked_report",
    "corrected",
    "fault",
    "passed_on",
    "reason",
    "why",
    "explained",
    "denied",
    "saying",
    "unreached",
    "unreached_at",
    "answered_at",
    "look_at",
    "awake_from",
    "cut",
    "broken",
    "agent",
  ])
    delete run[key];
  run.status = "running";
  run.went_on_at = new Date().toISOString();
  startAfresh(run);
  const c = run.cases[run.at ?? 0];
  if (c.limit) searchOn(run, c);
  // The user has read of the better result in the report of the run he stopped.
  if (run.handover) {
    run.handover.shown = true;
    run.told.push("handover");
  }
  saveRun(run);
}

/** When the run that holds an Agent last showed a sign of life; 0 when it is over. */
const lastSign = (agentDir) => (holder) => {
  const state = holder.state ? readJson(holder.state) : null;
  if (!state || state.run !== holder.run || state.status !== "running") return 0;
  const sessions = [state.session, ...state.jobs.map((j) => j.session)].filter(Boolean);
  return Math.max(
    Date.parse(state.updated_at ?? state.started_at) || 0,
    ...sessions.map((id) => lastWrite(agentDir, id)),
  );
};

// ---------------------------------------------------------------- the order of things

/**
 * Takes the run as far as it goes: what the subagents' Traces say, and the next steps. Whoever calls
 * it has put in what the main Session's Trace says (`observe`).
 */
export function tick(run) {
  wakeUp(run);
  follow(run);
  advance(run);
}

/** Moves the run as far as the finished jobs allow and issues what is due next. */
export function advance(run) {
  if (run.status !== "running") return;
  run.updated_at = new Date().toISOString();
  if (sha256(JSON.stringify(run.rubric.criteria)) !== run.rubric.hash)
    return fail(run, "the scoring standard was changed after it was frozen", "frozen");
  if (!untouched(run))
    return fail(run, "what the results are held against was changed after it was frozen", "frozen");
  if (run.crew?.some((w) => w.stopped))
    return stopRun(run, "the user stopped one of its subagents");
  if (run.denied) return stopRun(run, "the user did not let one of its subagents start");
  try {
    collect(run);
    step(run);
  } catch (err) {
    // Whatever went wrong, the Agent is as it was: `accept` puts back what it could not finish.
    if (err instanceof RunError) fail(run, err.message, err.why ?? "step");
    else breakOff(run, err);
  }
  if (run.status === "running" && outOfReach(run)) fail(run, UNREACHED, "model");
  if (run.status === "running" && allHang(run))
    fail(run, "its subagents went silent one after the other", "silent");
  if (run.status === "running" && standsStill(run)) endIdle(run);
  if (run.status === "running") tidy(run);
  saveRun(run);
}

/** Ends a run in which nothing has happened for some minutes, and says what was in the way. */
function endIdle(run) {
  const refused = unstaffed(run)
    .find((j) => j.refusals)
    ?.refusals.at(-1);
  if (run.unreached) return fail(run, UNREACHED, "model");
  if (refused) return fail(run, `its subagents could not be started: ${refused.why}`, "starts");
  return fail(run, "nobody had been at work on it for some minutes", "idle");
}

function step(run) {
  const own = run.cases[0];
  own.base = "base";
  wantWork(run, own.base, own.task);
  const runs = own.criteria.some((k) => k.run);
  // The user does not wait for these: his first result is scored without them.
  if (runs) for (const ask of [makeOthers, askInputs]) ask(run, own);
  // Both are needed whatever comes of the first result, so nobody waits for the other.
  const settled = caseOf(run, 0);
  // Nobody waits for these either until somebody improves the result.
  if (settled && isMeasured(own)) guarded(run, own);
  // What the task a lesson is tried on needs is its words, and how it comes out with the present version.
  readyFor(run, 1);
  if (!doneJob(run, own.base)) return;
  run.first ??= handFirst(run, own.base);
  if (!settled) return;

  let c;
  do {
    c = climb(run);
    if (!c) return;
    if (c.none) return finish(run, "kept");
    run.phase = "optimize";
    const over = (isMeasured(c) ? improveProgram : improve)(run, c, (r) => !roundFits(r, c));
    if (inVain(c) > (c.thrown ?? 0)) throwAway(run, c, (c.thrown = inVain(c)));
    if (c.mending && !c.unlearned) throwAway(run, c, `mend${c.clearing.n}`);
    c.unlearned = c.mending;
    if (c.asking) {
      run.phase = "confirm";
      ahead(run, c);
    }
    if (!over) return;
  } while (c.full);
  if (!c.gain) return finish(run, "rolled_back");
  upgrade(run, c);
}

/**
 * The task a lesson will be tried on, ahead of time. A step of it that failed for good is no reason
 * to end a run that may never need it; whoever does need it asks again, and hears it then.
 */
function readyFor(run, k) {
  try {
    caseOf(run, k);
    if (run.cases[k]?.task) withoutLesson(run, run.cases[k]);
  } catch (err) {
    if (!(err instanceof RunError) || err.why === "frozen") throw err;
  }
}

/**
 * The case the run improves the Agent on: the first the current version loses points on. Null
 * while that is being found out, `{ none }` when there is none.
 */
function climb(run) {
  for (let k = 0; k < MOST_CASES; k += 1) {
    run.at = k;
    run.phase = k === 0 ? "review" : "harder";
    const c = caseOf(run, k);
    if (!c || c.none) return c;
    c.base ??= withoutLesson(run, c)[0];
    // Asked for at every look, for one that was lost is made once more.
    wantWork(run, c.base, c.task);
    if (!doneJob(run, c.base) || !review(run, c)) return null;
    if (FULL - c.first.score.total > LITTLE && !c.full) {
      // The task its lesson will be tried on is written and measured in the meantime.
      readyFor(run, k + 1);
      return c;
    }
  }
  return { none: true };
}

/** Has the lesson written; null until it is there, `{ unkept }` when it could not be. */
function learn(run, c) {
  const lesson = lessonOf(run, c, caseOf(run, run.at + 1));
  if (!lesson || lesson.unkept) return lesson;
  run.lesson ??= {
    kind: lesson.kind,
    ...(lesson.name ? { name: lesson.name } : {}),
    summary: lesson.summary,
    base: lesson.kind === "skill" ? skillHash(run.agent_dir, lesson.name) : null,
    ...(lesson.example ? { example: true } : {}),
  };
  return lesson;
}

/** The task a lesson is tried on, once it is known. */
const triedOn = (run, lesson, c) =>
  (run.tried_on ??= trialCase(run, lesson, caseOf(run, run.at + 1), c) ?? undefined);

/**
 * Whether a lesson can be followed by somebody who has only that and the task; false while he reads
 * it, and when it went back to its author, which happens once.
 */
function followed(run, c, lesson, other) {
  if (run.read) return true;
  const read = readBy(run, lesson, other);
  if (!read) return false;
  const { steps } = read;
  run.read = { cannot: steps.length, ...(read.private ? { private: read.private } : {}) };
  if (read.unkept) run.unkept = read.unkept;
  // The page of an example is read again after every change, but only for what is private in it.
  if (steps.length === 0 || run.unclear || run.longer) return true;
  run.unclear = { steps, text: lesson.text };
  writeAnew(run, c, "read");
  return false;
}

/**
 * The lesson and a reader for it while the gain is still being confirmed, so that nobody waits for
 * them afterwards; the tries as well, but for programs: four of those are a high price for a gain
 * that may be refused.
 */
function ahead(run, c) {
  try {
    const lesson = learn(run, c);
    const other = lesson && !lesson.unkept && triedOn(run, lesson, c);
    if (!other || (lesson.example && !roomKnown(run, other))) return;
    if (followed(run, c, lesson, other) && !isMeasured(c)) withLesson(run, lesson, other);
  } catch (err) {
    // Without a gain it is not missed; with one, `upgrade` meets the same error again.
    if (!(err instanceof RunError)) throw err;
  }
}

/** What a lesson has led to so far, itself included. */
const ofLesson = (c) => (step) =>
  step === `${c.at}lesson` || /(^|-)(with|read)-\d$/.test(step) || step.startsWith("kept-");

/** Has a lesson that only made the answers longer written once more, before anybody judges them. */
function shorten(run, c, lesson, { from, to }) {
  run.longer = { from, to, text: lesson.text };
  writeAnew(run, c, "long");
}
/** Puts a lesson aside, under a `mark`, and has another text written. */
function writeAnew(run, c, mark) {
  const { example } = run.lesson;
  if (example) {
    run.private = privateFor(run, resultOf(run, `${c.at}lesson`));
    delete run.read;
  }
  setAsideLesson(run, c, mark);
  learn(run, c);
}
function setAsideLesson(run, c, mark) {
  setAside(run, ofLesson(c), mark);
  for (const key of ["lesson", "tried_on", "kept", "room"]) delete run[key];
}

/** The gain did not count, or something in it was wrong: what was learned from it counts for nothing. */
function throwAway(run, c, mark) {
  setAsideLesson(run, c, mark);
  for (const key of ["read", "unclear", "private", "unkept"]) delete run[key];
}

/** What the author says is better, without what a judge doubted in the place it rests on. */
function borneOut(run, c, better) {
  const { step } = c.gain;
  const passages = c.confirmations.findLast((x) => x.step === step).doubted[step];
  const text = wordsIn(frozenWork(run, workOf(c.gain)));
  const unsettled = passages.filter((m) => !m.upheld);
  const open = (sentence) => doubted(sentence, unsettled);
  return better.flatMap(({ words, ...row }) =>
    (sentencesWith(text, words) ?? []).concat(words).some(open) ? [] : [row],
  );
}

/** From a confirmed gain to the new version, if the lesson helps on another task. */
function upgrade(run, c) {
  run.phase = "lesson";
  const lesson = learn(run, c);
  // The user has read these; a second text about the same result changes nothing about them.
  if (lesson && !run.better) {
    run.better = borneOut(run, c, lesson.better ?? []);
    if (lesson.causes) c.causes = lesson.causes;
  }
  // The result is his as soon as this is known, also while the lesson is written once more. Better
  // work on a harder task is nothing he has asked for.
  if (run.better && c === run.cases[0] && !run.handover) {
    run.best = workOf(c.gain);
    run.delivered = run.copy ? deliver(run) : holdBack(run);
    run.handover = { asked: 0 };
  }
  if (!lesson) return;
  run.phase = "try";
  run.unkept ??= lesson.unkept;
  const other = !run.unkept && triedOn(run, lesson, c);
  if (other && lesson.example) withoutLesson(run, other);
  if (other && lesson.example && !roomKnown(run, other)) return;
  if (!run.unkept && (!other || !followed(run, c, lesson, other))) return;
  if (run.unkept) return finish(run, "rolled_back");
  if (lesson.example) run.kept ??= keptOf(run, lesson);
  withLesson(run, lesson, other);
  const length = lengthsOf(run, lesson, other);
  if (!length) return;
  if (length.over && !run.longer) return shorten(run, c, lesson, length);
  run.check ??= tryOut(run, lesson, other) ?? undefined;
  if (!run.check) return;
  if (!run.check.helps) return finish(run, "rolled_back");
  const { base, ...shown } = run.lesson;
  // Whoever tries a later lesson on this task has the trials that counted here.
  const kept = sound(run, other, withoutLesson(run, other));
  run.adopted = { lesson: shown };
  finish(run, "improved", (record) =>
    accept(run.agent_dir, {
      run: run.run,
      version: run.baseline_version,
      lesson:
        lesson.kind === "skill"
          ? { kind: "skill", name: lesson.name, files: skillFiles(run, lesson), base }
          : { kind: "agents_md", text: lesson.text },
      record: {
        ...record,
        exam: other.retest
          ? undefined
          : {
              title: other.title,
              task: other.task,
              standard: kept.standard,
              ...(other.key ? { key: other.key } : {}),
              ...(isMeasured(kept) ? { trials: { trials: trialsNamed(run, trialSet(kept)) } } : {}),
            },
      },
    }),
  );
}

// ---------------------------------------------------------------- endings

/** Ends a run with an outcome: the record beside the snapshots, the files for the user, the Agent given back. */
function finish(run, outcome, write) {
  run.outcome = outcome;
  run.agent = { from: run.baseline_version, to: run.baseline_version };
  const record = () => ({
    run: run.run,
    session: run.session,
    outcome: run.outcome,
    agent: run.agent,
    ...(run.adopted ? { lesson: run.adopted.lesson } : {}),
    started_at: run.started_at,
    ...usage(run),
  });
  if (write) {
    // After a crash between the Agent's files and this state the record already says it is in.
    const there = readRecord(run.agent_dir, run.run);
    const written =
      there?.state === "applied" ? { ...there.agent, snapshot: there.snapshot } : write(record());
    if (written.conflict) {
      run.outcome = "rolled_back";
      run.conflict = written.conflict;
      delete run.adopted;
    } else {
      run.agent = { from: written.from, to: written.to };
      run.snapshot = written.snapshot;
    }
  }
  // What the user has got already is his: he may have worked on the files since.
  if (!run.handover) run.best = bestOf(run.cases[0]);
  if (!run.handover) run.delivered = deliver(run);
  else if (run.delivered.held) run.delivered = { ...deliver(run), late: true };
  run.status = "done";
  run.phase = "done";
  run.finished_at = new Date().toISOString();
  Object.assign(run, usage(run));
  // What a reader outside the Session finds: how the run went, in figures and as it was reported.
  writeRecord(run.agent_dir, {
    ...(run.outcome === "improved"
      ? readRecord(run.agent_dir, run.run)
      : { ...record(), state: "closed" }),
    ...usage(run),
    finished_at: run.finished_at,
    language: run.language,
    request: run.request,
    ...(run.cut ? { cut: run.cut } : {}),
    evolution: evolutionOf(run),
    confirmations: run.cases.flatMap((c, i) =>
      (c.confirmations ?? []).map(({ step, passed, small, tally, judges, ...x }) => ({
        task: i,
        step,
        passed,
        ...(x.wrong ? { wrong: x.wrong, corrected: Boolean(x.mended) } : {}),
        ...(x.upheld ? { upheld: x.upheld } : {}),
        ...(small ? { small } : {}),
        ...(tally ? { trials: tally } : {}),
        judges: judges.map(({ scores, ranking }) => ({
          from: scores[c.base].total,
          to: scores[step].total,
          preferred: ranking[0],
        })),
      })),
    ),
    report: partsOf(run)
      .map((part) => reportText(run, part))
      .join("\n\n"),
  });
  keepFaults(run);
  leaveFolders(run);
}

/** Gives the Agent back and removes what only subagents needed; a run to be taken up keeps its Workspace. */
function leaveFolders(run) {
  releaseAgent(run.agent_dir, run.run);
  clearTasks(run);
  if (!canGoOn(run)) dropCopy(run);
}

/** Notes a fault in the mode's own scripts, so that a run that got over it does not hide it. */
export const noteFault = (run, err) =>
  (run.faults ??= []).push({ at: new Date().toISOString(), error: String(err?.stack ?? err) });

/** Writes the faults of a run beside the snapshots, for whoever looks into it later. */
export function keepFaults(run) {
  if (!run.faults) return;
  const { session, status, reason, request, language, started_at, finished_at, faults } = run;
  const record = readRecord(run.agent_dir, run.run) ?? {
    ...{ run: run.run, session, state: "closed", status, reason, request, language },
    ...{ started_at, finished_at },
  };
  writeRecord(run.agent_dir, { ...record, faults });
}

/** Ends a run in which the mode's own scripts failed: with its best confirmed result, on the old version. */
export function breakOff(run, err) {
  noteFault(run, err);
  run.broken = true;
  fail(run, `a fault in the mode's own script: ${err?.message ?? err}`, "fault");
}

/**
 * The result the user gets for his task: the one with the confirmed gain. Without one it is what
 * the judges who looked into the gain gave the most points on average, else the first result. A
 * program that was not shown to be better does not take the first one's place, and neither does an
 * answer in which something was found wrong or that keeps a wish of the user's less well.
 */
function bestOf(c) {
  if (c.gain) return workOf(c.gain);
  if (c.standard && isMeasured(c)) return c.base;
  const scores = c.confirmed?.scores ?? {};
  return Object.keys(scores).reduce(
    (best, step) =>
      scores[step].key !== false &&
      scores[step].total > scores[best].total &&
      !saysWrong(c, step) &&
      !breaksWish(c, step)
        ? step
        : best,
    c.base,
  );
}

/** The same before anybody was asked about the gain: a round whose own judge found it better will do. */
const bestSoFar = (c) =>
  c.best &&
  c.best.step !== c.base &&
  !c.refuted?.includes(c.best.step) &&
  !saysWrong(c, c.best.step) &&
  !breaksWish(c, c.best.step)
    ? c.best.step
    : bestOf(c);

/** Copies the chosen answer's files into the Workspace; a file the user changed meanwhile is left alone. */
function deliver(run) {
  const from = path.join(frozenWork(run, run.best), "files");
  const written = [];
  const left = [];
  // What this run has put there itself, before the user had it go on.
  const ours = (run.wrote ??= {});
  for (const rel of listFiles(from)) {
    const target = path.join(run.workspace, rel);
    const content = fs.readFileSync(path.join(from, rel));
    try {
      const stat = fs.existsSync(target) ? fs.statSync(target) : null;
      const mine = stat && ours[rel] === hashOf(target);
      if (stat && fs.readFileSync(target).equals(content)) {
        if (mine) written.push(rel);
        continue;
      }
      if (stat && !mine && stat.mtimeMs > Date.parse(run.started_at)) {
        left.push(rel);
        continue;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
      ours[rel] = hashOf(target);
      written.push(rel);
    } catch {
      left.push(rel);
    }
  }
  // What came with the first result only, and what nobody has touched since, is no part of this one.
  for (const rel of Object.keys(ours).filter(
    (file) => !written.includes(file) && !left.includes(file),
  )) {
    const target = path.join(run.workspace, rel);
    if (hashOf(target) === ours[rel]) fs.rmSync(target);
    delete ours[rel];
  }
  return { answer: path.join(frozenDir(run, run.best), "answer.md"), files: written, left };
}

/** The better result whose files come later, because subagents still work in the user's Workspace. */
function holdBack(run) {
  const files = listFiles(path.join(frozenWork(run, run.best), "files"));
  const answer = path.join(frozenDir(run, run.best), "answer.md");
  return { answer, files: [], left: [], ...(files.length > 0 ? { held: true } : {}) };
}

/**
 * Puts the files of the first result into the Workspace while it is still being looked at, unless
 * one of their names is there already: then the user's own stays, and they come with the final
 * result. So they do where the subagents have no Workspace of their own (workspace.mjs), for some of
 * them must not see this result. `{ files }`, with `taken` in these cases.
 */
function handFirst(run, step) {
  const from = path.join(frozenWork(run, step), "files");
  const files = listFiles(from);
  const ours = (run.wrote ??= {});
  if (!run.copy && files.length > 0) return { files, taken: true };
  const there = files.filter((rel) => fs.existsSync(path.join(run.workspace, rel)));
  // One that is as he left it was only read for the task.
  const same = (rel) => hashOf(path.join(from, rel)) === hashOf(path.join(run.workspace, rel));
  if (!there.every(same)) return { files, taken: true };
  try {
    for (const rel of files.filter((file) => !there.includes(file))) {
      const target = path.join(run.workspace, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(from, rel), target);
      ours[rel] = hashOf(target);
    }
    return { files };
  } catch {
    return { files, taken: true };
  }
}

/**
 * Ends a run before its time. A gain that was confirmed by then is not lost with it: the user gets
 * the better result and is told why the version stays.
 */
function close(run, status, reason, why) {
  const c = run.cases?.[run.at ?? 0];
  const byUser = stoppedByUser({ reason });
  // An upgrade nobody could report is none.
  if (readRecord(run.agent_dir, run.run)?.state === "applied") undo(run.agent_dir, run.run);
  if (run.status === "running" && c?.gain && !run.cut) {
    run.cut = { status, reason };
    try {
      finish(run, "rolled_back");
      saveRun(run);
      return;
    } catch {
      // Not even the frozen result can be trusted any more, or the report cannot be written.
      delete run.outcome;
    }
  }
  if (run.cases && doneJob(run, "base") && !run.handover) {
    try {
      // Who stops a run gets the best there is, and reads that its gain is not confirmed. A run
      // that ends by itself falls back on what the user knows already.
      run.best = byUser ? bestSoFar(run.cases[0]) : "base";
      run.delivered = deliver(run);
    } catch {
      delete run.delivered;
    }
  }
  run.status = status;
  run.reason = reason;
  if (why) run.why = why;
  run.finished_at = new Date().toISOString();
  keepFaults(run);
  leaveFolders(run);
  saveRun(run);
}

/** Ends a run that cannot go on, `why` for the user's own words. The Agent was never touched. */
const fail = (run, reason, why) => close(run, "failed", reason, why);

/** Ends a run the user stopped. The Agent was never touched. */
export const stopRun = (run, reason, why) => close(run, "stopped", reason, why);
