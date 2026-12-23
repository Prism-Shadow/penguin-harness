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
//   lesson            what worked, written down from the difference
//   with/without, try the next case, twice with the lesson and twice without, judged blind
//
// Nothing is written into the Agent before the gain is confirmed and the lesson has done no harm.
import fs from "node:fs";
import path from "node:path";
import {
  accept,
  readRecord,
  recover,
  releaseAgent,
  takeAgent,
  untestedEdits,
  unwritable,
  versionOf,
  writeRecord,
} from "./agent-state.mjs";
import { caseOf, frozenSets, ownCase, untouched } from "./cases.mjs";
import { listFiles, randomId, readJson, readText, sha256, writeJson } from "./files.mjs";
import { improve, review, searchOn } from "./rounds.mjs";
import { evolutionOf, firstFiles, reportText } from "./report.mjs";
import { figures, FULL, LITTLE, readCriteria, withTop } from "./score.mjs";
import { collect, doneJob, frozenDir, frozenWork, hashOf, runDir, RunError } from "./steps.mjs";
import {
  addTokens,
  doneNotices,
  lastWrite,
  modelOf,
  readSession,
  refusedStarts,
  saidIn,
  startedSubagents,
  tokensOf,
  userTexts,
} from "./trace.mjs";
import {
  candidateFile,
  lessonOf,
  skillPath,
  trialCase,
  tryOut,
  wantWork,
  withoutLesson,
} from "./upgrade.mjs";

export { RunError };

/**
 * When a run stops looking for a gain: real time and the Tokens of its subagents, whichever is
 * reached first. What is under way then is finished, and the user can have it go on.
 */
export const LIMIT = { minutes: 60, tokens: 1_500_000 };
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

/** Prepares a run for a message sent with the mode on. Nothing starts until `begin`. */
export function offerRun({ scratchpad, session, request, follows, language, command }) {
  const now = new Date();
  const stamp = now
    .toISOString()
    .replace(/[-:]|\.\d+Z/g, "")
    .replace("T", "-");
  const run = {
    run: `${stamp}-${randomId()}`,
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
        ? "this run has begun and its standard is frozen; it cannot be changed. Run the `next` command."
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
  const { criteria, errors = [] } = readCriteria(setup.criteria, [run.request, ...said].join("\n"));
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
      `self-evolution cannot run here: ${blocked}. Tell the user so in one sentence, before anything else (a sandbox set to "Workspace" is the usual cause), then do the task yourself the normal way.`,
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
  run.jobs = [];
  run.cases = [ownCase(run)];
  run.limit = { ...LIMIT };
  saveRun(run);
}

/** Whether a run ended without a gain, so that the user can have it go on. */
export const canGoOn = (run) =>
  run?.status === "done" && run.outcome === "rolled_back" && Boolean(run.cases[run.at].limit);

/** Takes up a run that ended without a gain where it stopped, with as much time and Tokens again. */
export function goOn(run) {
  if (!canGoOn(run)) throw new RunError("there is no run to go on with.");
  const hold = { run: run.run, session: run.session, state: stateFile(run.scratchpad) };
  if (takeAgent(run.agent_dir, hold, lastSign(run.agent_dir)))
    throw new RunError("another conversation is evolving this Agent right now; try again later.");
  recover(run.agent_dir);
  const spent = usage(run);
  run.idle_s = (run.idle_s ?? 0) + (Date.now() - Date.parse(run.finished_at)) / 1000;
  run.limit = {
    minutes: Math.ceil(spent.duration_s / 60) + LIMIT.minutes,
    tokens: spentTokens(spent) + LIMIT.tokens,
  };
  for (const key of [
    "outcome",
    "finished_at",
    "reported",
    "asked_report",
    "corrected",
    "fault",
    "passed_on",
  ])
    delete run[key];
  run.status = "running";
  searchOn(run, run.cases[run.at]);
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

// ---------------------------------------------------------------- following the subagents

/** What the main Session's Trace says about the jobs: which subagent got which, which ended. */
export function observe(run, records) {
  const started = startedSubagents(records);
  const refused = refusedStarts(records);
  const notices = doneNotices(records);
  for (const job of run.jobs) {
    if (job.state === "issued") {
      const found = started.findLast((s) => s.prompt.includes(job.id));
      if (found)
        Object.assign(job, {
          state: "started",
          session: found.session,
          subagent: found.id,
          ended: found.ended,
        });
      else job.refused = refused.find((r) => r.prompt.includes(job.id))?.why;
    }
    if (job.subagent && !job.ended) {
      const notice = notices.findLast((n) => n.id === job.subagent);
      if (notice) job.ended = true;
      if (notice?.status === "stopped" && job.state === "started") job.stopped = true;
    }
  }
}

/** The run's subagents whose end has not been reported yet, those it no longer waits for included. */
export const atWork = (run) => (run.jobs ?? []).filter((j) => j.subagent && !j.ended);

/** The steps on one case in the order they are done; those of a line can go on side by side. */
const WAVES = [
  /^(trials|key)-/,
  /^solve-[12]/,
  /^(agree|solve-3)/,
  /^(base|without)/,
  /^(review|settle)/,
  /^(round|score|confirm|lesson)/,
];

/**
 * The jobs the next step cannot do without, out of the `open` ones: the first line of work on the
 * case in hand, else on any other. Everything else takes its own next step at the same time.
 */
function firstNeeded(run, open) {
  const at = run.cases[run.at ?? 0]?.at;
  const [mine, others] = [[], []];
  for (const j of open) {
    const [, prefix, step] = /^((?:case-\d+-|kept-|again-)*)(.*)$/.exec(j.step);
    (prefix === at && step !== `case-${run.at}` ? mine : others).push({ j, step });
  }
  for (const list of [mine, others]) {
    const wave = WAVES.map((w) => list.filter(({ step }) => w.test(step))).find(
      (l) => l.length > 0,
    );
    if (wave) return wave.map(({ j }) => j);
  }
  return open;
}

/**
 * What the next step waits for, as the harness's `hold_notices` answer: the notice of a finished
 * subagent opens a turn, and there should be one only when it has a step to take. So the notices
 * are kept back until the ones named in `until` are all there. Keeping them back is also what has
 * the harness put them to the stop hook and not to the main Agent.
 */
export function holdOf(run) {
  const all = atWork(run);
  if (all.length === 0) return {};
  const awaited = all.filter((j) => run.status === "running" && j.state === "started");
  const open = awaited.length > 0 ? awaited : all;
  const ahead = run.status === "running" ? firstNeeded(run, open) : open;
  const ids = (jobs) => jobs.map((j) => j.subagent);
  // The user reads the first result as soon as it is there, whatever else is under way.
  const first = run.status === "running" ? open.filter((j) => j.step === "base") : [];
  const rest = all.filter((j) => !first.includes(j));
  const holds = [
    { notices: ids(first), until: ids(first) },
    { notices: ids(rest), until: ids(ahead) },
  ];
  return { hold_notices: holds.filter((h) => h.notices.length > 0) };
}

// ---------------------------------------------------------------- the order of things

/** Moves the run as far as the finished jobs allow and issues what is due next. */
export function advance(run) {
  if (run.status !== "running") return;
  run.updated_at = new Date().toISOString();
  if (sha256(JSON.stringify(run.rubric.criteria)) !== run.rubric.hash)
    return fail(run, "the scoring standard was changed after it was frozen");
  if (!untouched(run))
    return fail(run, "what the results are held against was changed after it was frozen");
  if (run.jobs.some((j) => j.stopped)) return stopRun(run, "the user stopped one of its subagents");
  const refused = run.jobs.find((j) => j.state === "issued" && j.refused);
  if (refused) return fail(run, `a subagent could not be started (${refused.refused})`);
  try {
    collect(run);
    step(run);
  } catch (err) {
    // Whatever went wrong, the Agent is as it was: `accept` puts back what it could not finish.
    fail(run, err.message);
  }
  saveRun(run);
}

function step(run) {
  const own = run.cases[0];
  own.base = "base";
  wantWork(run, own.base, own.task);
  // Both are needed whatever comes of the first result, so nobody waits for the other.
  const settled = caseOf(run, 0);
  const second = caseOf(run, 1);
  if (second?.standard) withoutLesson(run, second);
  if (!doneJob(run, own.base)) return;
  // A copy for the user to open; the frozen one has to stay as it is.
  const files = path.join(frozenWork(run, own.base), "files");
  if (fs.existsSync(files) && !fs.existsSync(firstFiles(run)))
    fs.cpSync(files, firstFiles(run), { recursive: true });
  if (!settled) return;

  let c;
  do {
    c = climb(run);
    if (!c) return;
    if (c.none) return finish(run, "kept");
    run.phase = "optimize";
    if (!improve(run, c, atLimit)) return;
  } while (c.full);
  if (!c.gain) return finish(run, "rolled_back");
  upgrade(run, c);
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
    if (!doneJob(run, c.base) || !review(run, c)) return null;
    if (FULL - c.first.score.total > LITTLE && !c.full) {
      // The task its lesson will be tried on is written and measured in the meantime.
      const next = caseOf(run, k + 1);
      if (next?.standard) withoutLesson(run, next);
      return c;
    }
  }
  return { none: true };
}

/** Whether the run has used up what it may spend on finding a gain. */
const atLimit = (run) => {
  const used = usage(run);
  return used.duration_s > run.limit.minutes * 60 || spentTokens(used) > run.limit.tokens;
};
/** The Tokens that make up nearly all of the price: what was read from the cache is left out. */
const spentTokens = ({ tokens: { subagents } }) => subagents.cache_write + subagents.output;

/** From a confirmed gain to the new version, if the lesson does no harm on another task. */
function upgrade(run, c) {
  run.phase = "lesson";
  const lesson = lessonOf(run, c);
  if (!lesson) return;
  run.lesson ??= {
    kind: lesson.kind,
    ...(lesson.name ? { name: lesson.name } : {}),
    summary: lesson.summary,
    base: lesson.kind === "skill" ? hashOf(skillPath(run, lesson.name)) : null,
  };
  run.better = lesson.better;
  c.causes = lesson.causes;
  run.phase = "try";
  const other = (run.tried_on ??= trialCase(run, lesson, caseOf(run, run.at + 1), c) ?? undefined);
  if (!other) return;
  run.check ??= tryOut(run, lesson, other) ?? undefined;
  if (!run.check) return;
  if (!run.check.harmless) return finish(run, "rolled_back");
  const { base, ...shown } = run.lesson;
  run.adopted = { lesson: shown };
  finish(run, "improved", (record) =>
    accept(run.agent_dir, {
      run: run.run,
      version: run.baseline_version,
      lesson:
        lesson.kind === "skill"
          ? { kind: "skill", name: lesson.name, text: candidateFile(run, lesson), base }
          : { kind: "agents_md", text: lesson.text },
      record: {
        ...record,
        exam: other.retest
          ? undefined
          : {
              title: other.title,
              task: other.task,
              standard: other.standard,
              ...(other.key ? { key: other.key } : {}),
              ...(other.held ? { held: other.held } : {}),
              sets: frozenSets(run, other),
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
  run.best = bestOf(run.cases[0]);
  run.delivered = deliver(run);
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
    evolution: evolutionOf(run),
    confirmations: run.cases.flatMap((c, i) =>
      (c.confirmations ?? []).map(({ step, passed, judges }) => ({
        task: i,
        step,
        passed,
        judges: judges.map(({ scores, ranking }) => ({
          from: scores[c.base].total,
          to: scores[step].total,
          preferred: ranking[0],
        })),
      })),
    ),
    report: reportText(run),
  });
  releaseAgent(run.agent_dir, run.run);
}

/**
 * The result the user gets for his task: the one with the confirmed gain. Without one it is what
 * the judges who looked into the gain gave the most points on average, else the first result.
 */
function bestOf(c) {
  if (c.gain) return c.gain.step;
  const scores = c.confirmed?.scores ?? {};
  return Object.keys(scores).reduce(
    (best, step) =>
      scores[step].key !== false && scores[step].total > scores[best].total ? step : best,
    c.base,
  );
}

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
      if (stat && fs.readFileSync(target).equals(content)) continue;
      const mine = stat && ours[rel] === hashOf(target);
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
  return { answer: path.join(frozenDir(run, run.best), "answer.md"), files: written, left };
}

/** Real time and Tokens of a run so far: its subagents, and the main Session's share since it began. */
export function usage(run) {
  const since = run.started_at;
  const main = readSession(run.agent_dir, run.session);
  let workers = tokensOf([]);
  for (const job of run.jobs.filter((j) => j.session)) {
    workers = addTokens(workers, tokensOf(readSession(run.agent_dir, job.session)));
  }
  const model = modelOf(main);
  return {
    duration_s: Math.round(
      (Date.parse(run.finished_at ?? new Date().toISOString()) - Date.parse(since)) / 1000 -
        (run.idle_s ?? 0),
    ),
    subagents: run.jobs.filter((j) => j.session).length,
    tokens: { subagents: workers, main: tokensOf(main, since) },
    ...(model ? { model } : {}),
  };
}

function close(run, status, reason) {
  run.status = status;
  run.reason = reason;
  run.finished_at = new Date().toISOString();
  releaseAgent(run.agent_dir, run.run);
  saveRun(run);
}

/** Ends a run that cannot go on. The Agent was never touched. */
const fail = (run, reason) => close(run, "failed", reason);

/** Ends a run the user stopped. The Agent was never touched. */
export const stopRun = (run, reason) => close(run, "stopped", reason);
