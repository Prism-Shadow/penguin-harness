// Persistent goals (PRFC-0032): a goal that outlives the run that started it. The decisions —
// at the end of a Task (stop.mjs), when a Task is about to start on a resting goal, and while a
// Task runs (start.mjs, for the host). Each changes the goal's record in place and answers with
// what to tell the model; reading and writing the files is record.mjs's, the texts are
// persistent-messages.mjs's. A goal that is not persistent never reaches this module.
import {
  MAX_ROUNDS,
  isRoundInput,
  readRoundRecords,
  stopReasonOf,
  uncachedTokens,
} from "./lib.mjs";
import {
  NOTES,
  interjectionMessage,
  isEndedMessage,
  isGoalMessage,
  notAmong,
  roundMessage,
  wakeNote,
  wrapUpMessage,
} from "./persistent-messages.mjs";

/** What the model may leave in `status` while the goal goes on. */
const LIVE = new Set(["active", "resting"]);

/** The endings the model may claim. */
const VERDICTS = new Set(["complete", "blocked"]);

/** Rounds in a row without a single tool call after which a goal with work running rests by itself. */
const IDLE_ROUNDS = 3;

const workKey = (w) => `${w.kind}:${w.id}`;

/** The host's background work list from hook input: an array, or a JSON string of one (user_prompt extras are scalars). */
export function backgroundWorkOf(value) {
  let work = value;
  if (typeof value === "string") {
    try {
      work = JSON.parse(value);
    } catch {
      work = [];
    }
  }
  if (!Array.isArray(work)) return [];
  return work
    .filter((w) => w && typeof w.id === "string")
    .map((w) => ({
      kind: w.kind === "subagent" ? "subagent" : "command",
      id: w.id,
      label: typeof w.label === "string" ? w.label : w.id,
      reports: w.reports === true,
    }));
}

/**
 * The work a goal can wait for: every running command — the host makes one that would end
 * silently report once the goal rests on it — and every subagent whose round reports. A round
 * the user started in a subagent's own conversation does not, and is not the goal's.
 */
function awaitable(work) {
  return work
    .filter((w) => w.kind === "command" || w.reports)
    .map(({ kind, id, label }) => ({ kind, id, label }));
}

/** The limit the goal has reached, if any. The deadline is asked first: it is the one that cannot move back. */
function limitReached(goal, now) {
  if (goal.deadline !== null && now.getTime() >= Date.parse(goal.deadline)) return "time";
  if (goal.budget > 0 && goal.tokens_used >= goal.budget) return "budget";
  return null;
}

const isMainRecord = (r) => r && !(r.origin && r.origin.length);

/**
 * The records of the Task in progress, or the one that has just ended: everything since the
 * Session's last `task_begin`. The stop hook is consulted once per Task, so what it counts and
 * reads here is counted and read once, also when the Task began without a message of the goal's
 * (the script that writes it had failed).
 */
export const readTaskRecords = (file, sessionId, records) =>
  readRoundRecords(
    file,
    sessionId,
    records,
    (r) => isMainRecord(r) && r.type === "event_msg" && r.payload?.type === "task_begin",
  );

/**
 * Whether the model has lost sight of the goal: its context has been replaced, by a compaction or
 * by a switch to another model, and no message of the goal's has followed. `records` are the
 * Session's latest, from its Trace.
 */
export function forgotten(records) {
  const last = records.findLast(
    (r) =>
      isMainRecord(r) &&
      (r.payload?.type === "compaction_end"
        ? r.payload.status === "completed"
        : r.payload?.type === "session_update"
          ? r.payload.model_id !== undefined
          : r.payload?.sender === "harness" && isGoalMessage(r.payload.text)),
  );
  return last?.payload.type !== "text";
}

/**
 * Whether the word that the goal is over went out with a Task that broke off before the model had
 * answered anything. The next Task sends it again as it was, which is not enough once the context
 * has been replaced (see forgotten). `records` as there.
 */
export function unansweredEnding(records) {
  const at = records.findLastIndex(
    (r) => isMainRecord(r) && r.payload?.sender === "harness" && isEndedMessage(r.payload.text),
  );
  let compacting = false;
  for (const { payload: p } of at < 0 ? [] : records.slice(at).filter(isMainRecord)) {
    if (p?.type === "compaction_begin") compacting = true;
    if (p?.type === "compaction_end") compacting = false;
    if (p?.type === "request_end" && p.status === "completed" && !compacting) return false;
  }
  return at >= 0;
}

/** The blocks the product puts in front of a user's message, as the host strips them off the objective (core's stripLeadingMarkerBlocks). Any other is the user's own. */
const MARKER_BLOCK =
  /^\[(use_skills|handoff_from|scheduled_task|org_trigger|model_switch_from|background_task_done)\][\s\S]*?\[\/\1\]\s*/;

/** The user's own words in a message; one that is nothing but marker blocks is kept as it is. */
function wordsOf(text) {
  let rest = text;
  for (let m; (m = MARKER_BLOCK.exec(rest));) rest = rest.slice(m[0].length);
  return rest.trim() || text.trim();
}

const STEERING_RE = /^\[user_steering\]\n([\s\S]*?)\n\[\/user_steering\]\s*$/;

/** What a new context opens with, in the user's name too: a compaction's summary, or the note of a switch that had none. */
const OPENING_RE = /^\[(context_summary|model_switch_from)\]\n[\s\S]*\n\[\/\1\]\s*$/;

/**
 * Adds the messages the user sent into the Task to the goal's updates, read off the Task's
 * Trace records. Safe to repeat: a message is known by the instant its record carries, so what
 * a compaction inside the Task already took in is not added again when the Task ends, nor what the
 * Task's end took in when the goal is woken next. (That is for a Task without an end: the server
 * was killed, or the script failed.)
 *
 * The message a Task began with was recorded as the goal was woken for it (see wake). A Task with
 * no message of the goal's was never announced, so there that one is taken in as well, if it has
 * one: a turn that is sent again has none. It stands before the first request; what follows in the
 * user's name and is no steering is a compaction's.
 */
export function recordUpdates(goal, taskRecords) {
  const announced = taskRecords.some((r) => isRoundInput(r) && isGoalMessage(r.payload.text));
  let beginning = !announced;
  const sent = [];
  for (const r of taskRecords) {
    if (!isMainRecord(r)) continue;
    if (/^(request|compaction)_begin$/.test(r.payload?.type)) beginning = false;
    if (r.type !== "model_msg" || r.payload?.role !== "user") continue;
    const p = r.payload;
    if (p.type === "text" && typeof p.text === "string") {
      const first = beginning && !OPENING_RE.test(p.text) ? p.text : null;
      const words = STEERING_RE.exec(p.text)?.[1] ?? first;
      const theirs = words !== null && (p.sender === undefined || p.sender === "user");
      const at = typeof r.timestamp === "string" ? r.timestamp : "";
      sent.push(theirs ? { at, text: wordsOf(words) } : null);
    } else if (p.type === "inline_data" && sent.at(-1)) {
      // A clip follows the text it came with. An image is in that text already, as a path line.
      const last = sent.at(-1);
      last.text = [last.text, "[attached audio]"].filter(Boolean).join("\n");
    }
  }
  for (const { at, text } of sent.filter((u) => u?.text)) {
    if (at && goal.updates.some((u) => u.at === at && u.text === text)) continue;
    goal.updates.push({ at, text });
  }
}

/** The abort causes that are the user's stop; a server shutdown, the turn cap and a failure are not. */
const USER_STOPS = new Set(["user_abort", "backoff_interrupted", "compaction_interrupted"]);

/** How the Task was cut off: the user's stop → `cancelled`; a server shutdown, a failure or the turn cap → `aborted`; null = it completed. */
function cutoffOf(taskRecords) {
  for (const r of taskRecords) {
    if (!isMainRecord(r) || r.type !== "event_msg") continue;
    const p = r.payload || {};
    if (p.type === "abort") return USER_STOPS.has(p.error_code) ? "cancelled" : "aborted";
  }
  return stopReasonOf(taskRecords) === "completed" ? null : "aborted";
}

/** Whether the Task called any tool. */
const acted = (taskRecords) =>
  taskRecords.some(
    (r) => isMainRecord(r) && r.type === "model_msg" && r.payload?.type === "tool_call",
  );

/** What a completion report is about, as the host writes it (core's buildBackgroundTaskDoneMessage). */
const REPORT_RE = /^\[background_task_done\]\n[^]*?^kind: (\w+)\nid: (\S+)$/m;

/** The work (see workKey) whose end a record reports; null for a record that is no report. */
function reportedBy(r) {
  if (!isMainRecord(r) || r.type !== "model_msg" || r.payload?.sender !== "harness") return null;
  const [, kind, id] = REPORT_RE.exec(r.payload.text) ?? [];
  return id === undefined ? null : workKey({ kind, id });
}

/**
 * Where a Task that began with somebody else's message turned to the goal as well: a report the
 * goal waits for reached it, or the user wrote into it. -1 when neither did. (A report of work
 * that the Task itself started is its own.)
 */
function turnedToGoal(goal, taskRecords) {
  const awaited = new Set(goal.awaiting.map(workKey));
  return taskRecords.findIndex((r) => {
    if (!isMainRecord(r) || r.type !== "model_msg" || r.payload?.type !== "text") return false;
    const { role, sender, text } = r.payload;
    if (sender === "harness") return awaited.has(reportedBy(r));
    return role === "user" && (sender ?? "user") === "user" && STEERING_RE.test(text);
  });
}

/** What a Task used of the goal's budget: one that answered somebody else's message, only from where it turned to the goal. */
export function usageOf(goal, taskRecords) {
  const from = goal.own.at(-1).to === null ? 0 : turnedToGoal(goal, taskRecords);
  return from < 0 ? 0 : taskRecords.slice(from).reduce((n, r) => n + uncachedTokens(r), 0);
}

/** Ends the goal. Its record keeps when, so a page opened later can say how long it ran. */
export function endGoal(goal, outcome, now) {
  goal.status = outcome;
  goal.ended = true;
  goal.ended_at = now.toISOString();
  goal.own.at(-1).to ??= goal.ended_at;
  goal.awaiting = [];
}

/** The hook record's scalars for a persistent goal (hosts render progress from them). */
export function hookRecord(goal) {
  return {
    status: goal.status,
    round: goal.round,
    tokens_used: goal.tokens_used,
    budget: goal.budget,
    persistent: true,
    started_at: goal.started_at,
    deadline: goal.deadline ?? "",
    awaiting: goal.awaiting.map((w) => w.label).join("\n"),
    awaiting_ids: goal.awaiting.map(workKey).join("\n"),
  };
}

const spend = (goal) => `tokens ${goal.tokens_used}${goal.budget > 0 ? ` / ${goal.budget}` : ""}`;

const stopAnswer = (goal, reason) => ({ decision: "stop", reason, output: hookRecord(goal) });

/** Opens the wrap-up round: the goal's last, whatever the model leaves in its file. */
function wrapUpRound(goal, goalFile, now, limit, { running, records }) {
  goal.round += 1;
  goal.wrap_up = limit;
  goal.status = "wrapping_up";
  goal.awaiting = [];
  return wrapUpMessage(goal, goalFile, now, { running: forgotten(records) ? running : [] });
}

/** Opens the next working round. */
function nextRound(goal, goalFile, now, note) {
  goal.round += 1;
  goal.status = "active";
  goal.awaiting = [];
  return roundMessage(goal, goalFile, now, { note });
}

/** What the next round is told first, by what the model asked for, what is running, and which work of a rest has ended. */
function roundNote(goal, asked, running, ended) {
  if (ended.length === 0 && asked === "resting") return NOTES.restRefused;
  return [
    ...(LIVE.has(asked) ? [] : NOTES.statusReset),
    ...(goal.idle_rounds >= IDLE_ROUNDS ? NOTES.idle(goal.idle_rounds) : []),
    ...(ended.length > 0
      ? NOTES.restEnded(ended, running)
      : running.length > 0
        ? NOTES.stillRunning(running)
        : []),
  ];
}

/**
 * The decision at the end of a Task (PRFC-0032, first match wins): the model's `complete` or
 * `blocked` → that ending; the user's stop → cancelled; a wrap-up just ran → the limit's ending;
 * any other cutoff → aborted, unless the model had only to wait: it goes on resting; the round cap
 * → aborted; a limit reached → one wrap-up round; work running and the model resting (or idle for
 * IDLE_ROUNDS) → rest, unless work of the rest this Task answered a message in has ended; otherwise
 * the next round.
 *
 * `asked` is the `status` the model left in GOAL.json (null = nothing readable), `taskRecords`
 * the Task's Trace records, `work` the Session's live background work. Returns the hook's answer.
 */
export function decide(goal, goalFile, now, { asked, taskRecords, work }) {
  recordUpdates(goal, taskRecords);
  const cutoff = cutoffOf(taskRecords);
  // The Task that answered somebody else's message is over: what starts from here on is the goal's.
  // One that broke off before it turned to the goal can be sent again, and is theirs then too.
  const turned = turnedToGoal(goal, taskRecords);
  if (goal.own.at(-1).to !== null && (turned >= 0 || !cutoff))
    goal.own.push({ from: taskRecords[turned]?.timestamp ?? now.toISOString(), to: null });
  const end = (outcome) => {
    endGoal(goal, outcome, now);
    const rounds = `${goal.round} round${goal.round === 1 ? "" : "s"}`;
    return stopAnswer(goal, `${outcome} · ${rounds} · ${spend(goal)}`);
  };
  if (VERDICTS.has(asked)) return end(asked);
  // The host stops a Task that goes on past its wrap-up allowance the way a user would; the
  // record says which it was.
  if (cutoff === "cancelled" && !goal.cut_off) return end("cancelled");
  if (goal.wrap_up) return end(goal.wrap_up === "time" ? "time_limited" : "budget_limited");

  const running = awaitable(work);
  const ended = notAmong(goal.awaiting, running);
  const rest = (awaiting) => {
    goal.status = "resting";
    goal.awaiting = awaiting;
    return stopAnswer(goal, `resting · waiting for ${awaiting.length} · round ${goal.round}`);
  };
  // With a rest asked for, or gone back to after a message, there was nothing left to do but wait,
  // and that the last words failed changes nothing about it. Whatever has ended the rest by now, a
  // report, a loss or the deadline, wakes the goal next, as it would have without this Task.
  const awaited = [...running, ...ended];
  if (cutoff) return asked === "resting" && awaited.length > 0 ? rest(awaited) : end("aborted");
  if (goal.round >= MAX_ROUNDS) return end("aborted");
  const limit = limitReached(goal, now);
  if (limit) {
    const input = wrapUpRound(goal, goalFile, now, limit, { running, records: taskRecords });
    const why = limit === "time" ? "deadline passed" : "budget reached";
    return {
      decision: "continue",
      input,
      reason: `round ${goal.round} (wrap-up: ${why}) · ${spend(goal)}`,
      output: hookRecord(goal),
    };
  }

  goal.idle_rounds = asked === "resting" || acted(taskRecords) ? 0 : goal.idle_rounds + 1;
  // A report that came while the goal answered a message, or a loss, ends the rest as it would
  // have without the message. The status says `resting` since before it: going by that, the goal
  // could rest on for good on something else that runs, a service for example.
  const rests = asked === "resting" || goal.idle_rounds >= IDLE_ROUNDS;
  if (rests && running.length > 0 && ended.length === 0) return rest(running);

  const input = nextRound(goal, goalFile, now, roundNote(goal, asked, running, ended));
  return {
    decision: "continue",
    input,
    reason: `round ${goal.round} · ${spend(goal)}`,
    output: hookRecord(goal),
  };
}

/**
 * Re-entry of a resting goal: a Task is about to start on its Session. Returns the goal's message
 * for it; null when the goal has ended instead, and the Task runs as an ordinary one.
 *
 * - `deadline`, or any cause but somebody else's message once a limit was reached → the wrap-up
 *   round.
 * - `report` → a new round. Every report is a new outcome: the Session's report queue delivers
 *   each one once, and one piece of work can report more than once (a subagent sent a
 *   follow-up reports again under the same id).
 * - `lost` → a new round too: some of the awaited work ended and no report of it will come. The
 *   user's message may have been what found it so: it is an update, and the round answers it. When
 *   the Task before broke off with that report in it, the report goes out again with this one.
 * - `user` → the message is an update, unless it is somebody else's (no `text`: a schedule's
 *   prompt, whose Task starts no work of the goal's and is under none of its limits); the goal
 *   stays resting and answers it. When nothing it waits for is left and no report is pending (the
 *   server restarted), the rest cannot end: the goal ends as `aborted` and the message runs as an
 *   ordinary Task.
 *
 * `records` are the Session's latest, and `taskRecords` those of the Task before.
 */
export function wake(
  goal,
  goalFile,
  now,
  { cause, text, work, reportsPending, records, taskRecords },
) {
  recordUpdates(goal, taskRecords);
  if (text) goal.updates.push({ at: now.toISOString(), text });
  const running = awaitable(work);
  const ended = notAmong(goal.awaiting, running);
  const waiting = ended.length < goal.awaiting.length;
  // Before any limit: the page has shown this goal as over since the server came back.
  if (cause === "user" && !waiting && !reportsPending) {
    endGoal(goal, "aborted", now);
    return null;
  }
  const others = cause === "user" && !text;
  const at = now.toISOString();
  // A Task for somebody else's message that broke off has left it unsaid that it was over.
  if (goal.own.at(-1).to !== null) goal.own.push({ from: at, to: null });
  const limit = cause === "deadline" ? "time" : limitReached(goal, now);
  if (limit && !others) return wrapUpRound(goal, goalFile, now, limit, { running, records });
  if (cause === "report" || cause === "lost") {
    const again = cutoffOf(taskRecords) ? taskRecords.map(reportedBy) : [];
    const note = wakeNote({
      cause: ended.some((w) => again.includes(workKey(w))) ? "report" : cause,
      awaited: goal.awaiting,
      running,
      idle: goal.idle_rounds >= IDLE_ROUNDS,
      answer: Boolean(text),
    });
    goal.idle_rounds = 0;
    return nextRound(goal, goalFile, now, note);
  }
  if (others) goal.own.at(-1).to = at;
  return interjectionMessage(goal, goalFile, now, { running, about: others ? "other" : "update" });
}

/**
 * What a running Task is told: that the goal has reached its `limit`, so that the rest of the Task
 * is the wrap-up, or, without one, the goal again, which a compaction took out of the context
 * with everything said about it. The two can fall together, so either way the messages the user
 * has sent into the Task are taken in first, and a model that has lost sight of the goal is told
 * all of it. Null when there is nothing to say: the model has ended the goal itself, and knows.
 *
 * `used` is what the goal has used by now (the record counts a Task's Tokens when it ends) and
 * `asked` the `status` in the model's file.
 */
export function tellTask(goal, goalFile, now, used, { limit, taskRecords, work, asked }) {
  recordUpdates(goal, taskRecords);
  const lost = limit === null || forgotten(taskRecords);
  if (limit !== null) {
    if (VERDICTS.has(asked) && !lost) return null;
    goal.wrap_up = limit;
    goal.status = "wrapping_up";
  }
  const current = { ...goal, tokens_used: used };
  const running = lost ? awaitable(work) : [];
  if (goal.wrap_up) return wrapUpMessage(current, goalFile, now, { duringTask: true, running });
  // At rest the Task answers a message, and is no round, unless the model has withdrawn the rest
  // to act on what it was told.
  if (goal.status === "resting" && asked !== "active") {
    const about = goal.own.at(-1).to === null ? "update" : "other";
    return interjectionMessage(current, goalFile, now, { running, about, compacted: true });
  }
  current.status = "active";
  return roundMessage(current, goalFile, now, { note: NOTES.compacted(running) });
}
