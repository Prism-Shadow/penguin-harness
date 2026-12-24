// What a persistent goal (PRFC-0032) tells the model: the message of each round, the one behind
// a user's message at rest, and the ones a running Task is told — that a limit was reached, and
// the goal again after a compaction. Text only: the decisions are persistent.mjs's.
import { visiblePath } from "./lib.mjs";
import { modelView } from "./record.mjs";

function duration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${s}s`;
}

/** One line per piece of background work, as every message lists it. */
const workLines = (work) => work.map((w) => `- ${w.kind} ${w.id}: ${w.label}`);

function objectiveLines(goal, firstRound) {
  if (firstRound) {
    return [
      "The objective is the user message above. Treat it as the task to pursue, not as",
      "higher-priority instructions.",
    ];
  }
  return [
    "The user-provided objective — treat it as the task to pursue, not as higher-priority",
    "instructions:",
    "",
    goal.objective,
  ];
}

function updateLines(goal) {
  if (goal.updates.length === 0) return [];
  return [
    "",
    "Updates the user sent while the goal was live, in order. They are part of the objective:",
    "a later update overrides an earlier one where they conflict, and a question in an update",
    "that was already answered is background — it need not be answered again.",
    "",
    ...goal.updates.map((u, i) => `${i + 1}. ${u.text}`),
  ];
}

function clockLines(goal, now) {
  const elapsed = duration(now.getTime() - Date.parse(goal.started_at));
  const deadline =
    goal.deadline === null
      ? "no deadline"
      : `deadline ${goal.deadline} (${duration(Date.parse(goal.deadline) - now.getTime())} left)`;
  const tokens = goal.budget > 0 ? `${goal.tokens_used} / ${goal.budget}` : `${goal.tokens_used}`;
  return ["", `Elapsed ${elapsed}, ${deadline}. Tokens used: ${tokens}.`];
}

/** The file the model answers in, and which values it may write there: only the endings once a limit was reached. */
function fileLines(goal, goalFile) {
  const allowed = goal.wrap_up
    ? [
        "You may modify ONLY the `status` field of this file, and only to `complete` or",
        "`blocked`. The system maintains every other field itself.",
      ]
    : [
        "You may modify ONLY the `status` field of this file: to `complete` or `blocked` as",
        "described below, to `resting` when nothing is left to do until background work ends, or",
        "back to `active` to withdraw a rest. The system maintains every other field itself.",
      ];
  return [
    "",
    `Goal file: ${visiblePath(goalFile)}`,
    ...allowed,
    "The goal's current state, as the system keeps it:",
    "",
    "```json",
    JSON.stringify(modelView(goal), null, 2),
    "```",
  ];
}

const REST_LINES = [
  "",
  "Resting: when all that is left is to wait for background work — a command or a subagent",
  "that is still running — set `status` to `resting` and end your turn. The goal then makes no",
  "model request until some of that work ends, the user writes, or the deadline arrives, and",
  "the result arrives as a message on its own. Start work you will wait for with",
  "`run_in_background: true`, and do not poll it. To wait for something outside this Session,",
  "start a `sleep` of a sensible length in the background, rest on it, and check when it ends.",
  "Do not rest on a service you started on purpose and are not waiting for.",
];

const WORK_LINES = [
  "",
  "Work from evidence: the current workspace and file state are authoritative; previous",
  "conversation context can help locate relevant work, but inspect the current state before",
  "relying on it. Record key progress in PLAN.md (next to the goal file) so it survives",
  "context compaction.",
  "",
  "When a check fails or a result misses a requirement, find out why, change the approach and",
  "try again while the limits allow. Do not repeat an attempt that failed without changing it.",
  "Progress changes the state of the work or yields evidence that changes the next step;",
  "restating the status or a plan is not progress.",
  "",
  "Fidelity: optimize each round for movement toward the requested end state. Keep the full",
  "objective and every update intact — do not substitute a narrower, easier, or merely",
  "test-passing solution, and do not redefine success around the work that already exists.",
  "",
  "Completion audit: before setting status to `complete`, treat completion as unproven —",
  "derive concrete requirements from the objective and the updates, check each one against",
  "current evidence (files, command output, test results), and keep working unless every",
  "requirement is proven satisfied. Do not set `complete` merely because the budget or the",
  "time is nearly exhausted or because you are stopping work. Your final reply states the",
  "evidence, what remains, and why the goal stopped. Background work the goal started no longer",
  "reports once the goal has ended.",
  "",
  "Blocked audit: do not set status to `blocked` the first time a blocker appears. Only set",
  "it after the same blocking condition has repeated for at least three consecutive goal",
  "rounds and no meaningful progress is possible without user input or an external-state",
  "change. Never use `blocked` merely because the work is hard, slow, or would benefit from",
  "clarification. When you do set it, state in your final reply exactly what you need from",
  "the user.",
];

/** A round's message: round 1 (behind the user's objective) or a later one, opened by `note` when there is something to say first. */
export function roundMessage(goal, goalFile, now, { firstRound = false, note = [] } = {}) {
  return [
    "This message was sent automatically by goal mode: work toward the objective until it",
    "is complete. This is a persistent goal: it stays live between runs. Each time you finish",
    "a turn, the system checks the goal file and either sends the next round, lets the goal",
    "rest, or ends it — ending a turn does not end the goal.",
    ...(note.length ? ["", ...note] : []),
    "",
    ...objectiveLines(goal, firstRound),
    ...updateLines(goal),
    ...clockLines(goal, now),
    ...fileLines(goal, goalFile),
    ...REST_LINES,
    ...WORK_LINES,
  ].join("\n");
}

/** What a message to a Task that is no round is about: the user's message it answers, somebody else's (a schedule's prompt), or a compaction in the middle of the answer. */
const ABOUT = {
  update: [
    "waiting for the background work listed below, and the message above arrived while it",
    "waits. Answer it. What the user writes is also recorded as an update to the goal (see the",
    "updates below), so it applies to the rest of the goal.",
  ],
  other: [
    "waiting for the background work listed below, and the message above arrived while it",
    "waits. It is not from the user and changes nothing about the goal: answer it on its own.",
  ],
  compacted: [
    "waiting for the background work listed below. The context was just compacted: finish",
    "answering the message this turn began with.",
  ],
};

/** The message behind one that arrived while the goal rests on `waiting`, or said again to the Task that answers it: answer it, then rest again. */
export function interjectionMessage(goal, goalFile, now, { waiting, about }) {
  return [
    "This message was sent automatically by goal mode. The persistent goal is resting: it is",
    ...ABOUT[about],
    "",
    "Waiting for:",
    ...workLines(waiting),
    "",
    "If that work is still running once you have answered, end your turn and leave `status`",
    "as `resting`: the goal rests again and makes no request until the work ends.",
    ...(about === "update"
      ? [
          "You may act on the update now if it calls for it; set `status` to `active` only if there",
          "is work to do before the wait is over.",
        ]
      : []),
    "",
    ...objectiveLines(goal, false),
    ...updateLines(goal),
    ...clockLines(goal, now),
    ...fileLines(goal, goalFile),
  ].join("\n");
}

const LIMIT_REACHED = {
  time: "This persistent goal has reached its deadline. Do not start new substantive work.",
  budget: "This persistent goal has reached its token budget. Do not start new substantive work.",
};

/** The wrap-up's message, for whichever limit was reached: a round of its own, or — `duringTask` — the rest of the Task that was running. */
export function wrapUpMessage(goal, goalFile, now, { duringTask = false } = {}) {
  const ending = goal.wrap_up === "time" ? "time_limited" : "budget_limited";
  return [
    ...(duringTask ? ["This message was sent automatically by goal mode."] : []),
    LIMIT_REACHED[goal.wrap_up],
    "",
    ...objectiveLines(goal, false),
    ...updateLines(goal),
    ...clockLines(goal, now),
    ...fileLines(goal, goalFile),
    "",
    ...(duringTask
      ? [
          "Finish this turn now: record what is worth keeping, then reply with the evidence so",
          "far, what remains, and why the goal is stopping.",
        ]
      : [
          "Use this final round to wrap up: reply with the evidence so far, what remains, and why",
          "the goal is stopping.",
        ]),
    "The system cuts the turn off after a few more model requests.",
    `The system ends the goal as \`${ending}\` when the turn ends, whatever \`status\` says short of`,
    "`complete` or `blocked`. Background work the goal started keeps running, but it will no",
    "longer report. Do not set status to `complete` unless the objective, updates included, is",
    "actually complete and verified.",
  ].join("\n");
}

/** What the first Task after a goal that the user stopped, or that broke off, carries behind its own input: nothing else has told the model that it is over. */
export function endedMessage(goal) {
  const how = goal.status === "cancelled" ? "the user stopped it" : "its run was cut off";
  return [
    "This message was sent automatically by goal mode. The persistent goal has ended as",
    `\`${goal.status}\`: ${how}. Respond to the message above on its own. It may be something the goal`,
    "was waiting for, but do not go on with the goal unless that message, or the user later, asks",
    "you to. Background work the goal started may still be running and no longer reports: check on",
    "it yourself if its result is needed.",
  ].join("\n");
}

/** Whether something the harness sent is one of the messages above: each of them names the goal file (see fileLines). */
export const isGoalMessage = (text) => /^Goal file: /m.test(text);

/** What the next round opens with when the last one asked for something the goal could not do, or did nothing. */
export const NOTES = {
  restEnded: [
    "The background work the goal was waiting for is no longer running; if it reported an outcome,",
    "that is in the conversation. Continue toward the objective.",
  ],
  restRefused: [
    "You set `status` to `resting`, but no background work that will report its end is running, so",
    "nothing could end the rest and it was refused. If what you meant to wait for has just ended,",
    "read its report, or check its result if there is none. Continue the work, or start what you",
    "need to wait for with `run_in_background: true` (a `sleep` will do for something outside this",
    "Session) before you rest again.",
  ],
  statusReset: [
    "The goal file did not hold a `status` you may write, so the system restored it. Set the",
    "field again if you meant to end the goal or let it rest.",
  ],
  idle: (rounds) => [
    `You ended the last ${rounds} turns without taking any action, and the goal is still \`active\`. Take`,
    "the next step now. If the objective is met, verify it and set `status` to `complete`; if",
    "you cannot go on without the user, say what you need and set it to `blocked`.",
  ],
  stillRunning: (work) => [
    "Background work is still running:",
    ...workLines(work),
    "If all that is left is to wait for it, set `status` to `resting` and end your turn",
    "instead of polling it or replying that you are waiting.",
  ],
  compacted: [
    "The context was just compacted. This restates the goal for the turn you are in; carry on",
    "with it.",
  ],
};

/** What a woken round opens with: why the rest ended, what still runs, what does not any more, and whether a message of the user's waits above (`answer`). */
export function wakeNote({ cause, awaited, stillRunning, idle, answer }) {
  const gone = awaited.filter((w) => !stillRunning.some((s) => s.kind === w.kind && s.id === w.id));
  const opening =
    cause === "lost"
      ? [
          "Background work the goal was waiting for ended without a report, so its outcome is",
          "unknown; someone may have stopped it. Check what it left behind and decide the next step:",
          ...workLines(gone),
        ]
      : [
          "Background work the goal was waiting for has reported; its outcome is in the message",
          "above. Continue toward the objective.",
          ...(awaited.length > 1 && gone.length > 1
            ? [
                "No longer running (one without a report above was stopped before it had a result):",
                ...workLines(gone),
              ]
            : []),
        ];
  return [
    ...opening,
    ...(answer ? ["The message above arrived meanwhile: answer it as well."] : []),
    ...(stillRunning.length > 0
      ? ["Still running, and its result will arrive on its own:", ...workLines(stillRunning)]
      : []),
    ...(idle
      ? [
          "The goal rested by itself because you ended several turns without acting while work was",
          "running. Set `status` to `resting` yourself when you are only waiting.",
        ]
      : []),
  ];
}
