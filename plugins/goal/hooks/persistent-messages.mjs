// What a persistent goal (PRFC-0032) tells the model: the message of each round, the one behind
// a user's message at rest, the ones a running Task is told — that a limit was reached, and the
// goal again after a compaction — and that the goal is over. Text only: the decisions are
// persistent.mjs's. The first message in a new context has to say everything the goal needs, for
// the model has nothing else to go by.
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

/** The pieces of `work` that are not among `others`. */
export const notAmong = (work, others) =>
  work.filter((w) => !others.some((o) => o.kind === w.kind && o.id === w.id));

/** One line per piece of background work, as every message lists it. */
const workLines = (work) => work.map((w) => `- ${w.kind} ${w.id}: ${w.label}`);

/** What runs, where a compaction may have taken it out of the context. */
const runningLines = (title, work) => (work.length === 0 ? [] : ["", title, ...workLines(work)]);

/** What still runs, in a message that opens with work that has ended. Set well apart from that work: a model that takes one for the other rests on something that never ends. */
const stillRunningLines = (work) =>
  work.length === 0
    ? []
    : [
        "",
        "Other background work is still running. If you rest now, the goal waits for this alone:",
        ...workLines(work),
      ];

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
  "the result arrives as a message on its own, whichever call started the work. Start work you",
  "will wait for with `run_in_background: true`, and do not poll it. To wait for something",
  "outside this Session, start a `sleep` of a sensible length in the background, rest on it, and",
  "check when it ends. Do not rest on a service you started on purpose and are not waiting for.",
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
  "evidence, what remains, and why the goal stopped. Ending the goal stops no background work: a",
  "server the user wants to keep runs on. It only means that what the goal started no longer reports.",
  "",
  "Blocked audit: do not set status to `blocked` the first time a blocker appears. Only set",
  "it after the same blocking condition has repeated for at least three consecutive goal",
  "rounds and no meaningful progress is possible without user input or an external-state",
  "change. Never use `blocked` merely because the work is hard, slow, or would benefit from",
  "clarification. When you do set it, state in your final reply exactly what you need from",
  "the user.",
  "",
  "Stopped on purpose: a report that work was stopped on purpose is a decision of the user's, and",
  "it outweighs the objective. Do not do that work again by yourself, in any form. Go on without",
  "it if the objective can still be met. If it cannot, ask the user in your final reply and set",
  "`status` to `blocked` at once: this needs no three rounds. Never rest to wait for an answer: a",
  "rest is for background work alone.",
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

/** What a Task that is no round has to answer: the user's message, or somebody else's (a schedule's prompt). */
const ABOUT = {
  update: [
    "The message above arrived meanwhile: answer it. What the user writes is also recorded as an",
    "update to the goal (see the updates below), so it applies to the rest of the goal.",
  ],
  other: [
    "The message above arrived meanwhile. It is not from the user and changes nothing about the goal:",
    "answer it on its own.",
  ],
};

/** The message behind one that arrived while the goal rests, or said again to the Task that answers it: answer it, then rest again if the awaited work is still among what is `running`. */
export function interjectionMessage(goal, goalFile, now, { running, about, compacted = false }) {
  const ended = notAmong(goal.awaiting, running);
  return [
    "This message was sent automatically by goal mode. The persistent goal is resting.",
    ...(compacted
      ? ["The context was just compacted: finish answering the message this turn began with."]
      : ABOUT[about]),
    "",
    "Waiting for:",
    ...workLines(
      goal.awaiting.map((w) =>
        ended.includes(w) ? { ...w, label: `${w.label} (no longer running)` } : w,
      ),
    ),
    ...runningLines("Also running:", notAmong(running, goal.awaiting)),
    "",
    "Once you have answered, end your turn and leave `status` as `resting`. If all of that work",
    "is still running then, the goal rests again and makes no request until some of it ends.",
    "Otherwise the next round starts.",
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

/** What the host refuses once a limit was reached (its `guard`), and what it lets through. */
const NOTHING_NEW_LINES = [
  "The system refuses it: every command, every subagent, and any input or message to one that is",
  "already running. You can still read and write files, wait for what is already running, or stop",
  "it. If a result has not arrived, say so instead of starting the work again.",
];

/** The wrap-up's message, for whichever limit was reached: a round of its own, or — `duringTask` — the rest of the Task that was running. `running` is what runs, when the model has lost sight of it. */
export function wrapUpMessage(goal, goalFile, now, { duringTask = false, running = [] } = {}) {
  const ending = goal.wrap_up === "time" ? "time_limited" : "budget_limited";
  return [
    ...(duringTask ? ["This message was sent automatically by goal mode."] : []),
    LIMIT_REACHED[goal.wrap_up],
    ...NOTHING_NEW_LINES,
    ...runningLines("Still running:", running),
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
    "Do not go on with the objective instead: the system cuts the turn off after a few more model",
    "requests, and the user would then be left without that reply.",
    `The system ends the goal as \`${ending}\` when the turn ends, whatever \`status\` says short of`,
    "`complete` or `blocked`. Background work the goal started keeps running, but it will no",
    "longer report. Do not set status to `complete` unless the objective, updates included, is",
    "actually complete and verified.",
  ].join("\n");
}

const HOW_IT_ENDED = {
  cancelled: (goal) => ` The user stopped it at ${goal.ended_at}.`,
  // When is not known: after a restart the ending is only written now.
  aborted: () => " Its run was cut off.",
};

/**
 * What the first Task after a goal that ended short of `complete` carries behind its own input. A
 * model that is asked to go on would otherwise take the goal for live, and count on a round that
 * never comes. When the goal has dropped out of the context since (`forgotten`), it could not go
 * on either: what the goal was after, and what is `running`, is said again then. A Task that the
 * goal left unfinished, and the user has `retried`, is asked for as it stands.
 */
export function endedMessage(goal, { forgotten = false, running = [], retried = false } = {}) {
  return [
    "This message was sent automatically by goal mode. The persistent goal has ended as",
    `\`${goal.status}\`.${HOW_IT_ENDED[goal.status]?.(goal) ?? ""}`,
    "Nothing resumes it: from here on this is an ordinary conversation. No round follows when you",
    "end your turn, and the goal file has no effect any more.",
    "",
    ...(retried
      ? [
          "The user has sent the unfinished turn above again: go on with it from where it broke off.",
        ]
      : goal.status === "blocked"
        ? [
            "Go on with the objective once the user has answered what you asked for, in the message",
            "above or later. Respond to any other message on its own.",
          ]
        : [
            "Respond to the message above on its own. It may be something the goal was waiting for, but",
            "do not go on with the goal unless that message, or the user later, asks you to.",
          ]),
    ...(forgotten
      ? [
          "",
          "The goal is no longer in the context. Its objective, for when you are to go on with it:",
          "",
          goal.objective,
          ...updateLines(goal),
        ]
      : []),
    "",
    "Background work the goal started may still be running and no longer reports: check on it",
    "yourself if its result is needed. What you start from now on runs and reports as usual.",
    ...runningLines("Still running:", forgotten ? running : []),
  ].join("\n");
}

/** Whether something the harness sent is a live goal's message: each of them names the goal file (see fileLines). */
export const isGoalMessage = (text) => /^Goal file: /m.test(text);

/** Whether it is the word that a goal is over (endedMessage). */
export const isEndedMessage = (text) =>
  /^This message was sent automatically by goal mode\. The persistent goal has ended as\n/.test(
    text,
  );

/** What the next round opens with when the last one asked for something the goal could not do, or did nothing. */
export const NOTES = {
  restEnded: (ended, running) => [
    "Background work the goal was waiting for is no longer running. If it reported an outcome, that",
    "is in the conversation or follows this message; if not, check what it left behind:",
    ...workLines(ended),
    "",
    "Continue toward the objective.",
    ...stillRunningLines(running),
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
  compacted: (running) => [
    "The context was just compacted. This restates the goal for the turn you are in; carry on",
    "with it.",
    ...(running.length > 0 ? ["", ...NOTES.stillRunning(running)] : []),
  ],
};

/** What a woken round opens with: why the rest ended, what does not run any more, what still does, and whether a message of the user's waits above (`answer`). */
export function wakeNote({ cause, awaited, running, idle, answer }) {
  const ended = notAmong(awaited, running);
  const opening =
    cause === "lost"
      ? [
          "Background work the goal was waiting for is gone, and no report of it will come, so its",
          "outcome is unknown:",
          ...workLines(ended),
          "",
          "Check what it left behind, then decide the next step.",
        ]
      : [
          "Background work the goal was waiting for has reported; its outcome is in the message",
          "above. Continue toward the objective.",
          ...(ended.length > 1
            ? [
                "",
                "No longer running (of one without a report above, the outcome is unknown):",
                ...workLines(ended),
              ]
            : []),
        ];
  return [
    ...opening,
    ...(answer ? ["", "The message above arrived meanwhile: answer it as well."] : []),
    ...stillRunningLines(running),
    ...(idle
      ? [
          "",
          "The goal rested by itself because you ended several turns without acting while work was",
          "running. Set `status` to `resting` yourself when you are only waiting.",
        ]
      : []),
  ];
}
