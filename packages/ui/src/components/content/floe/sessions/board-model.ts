/** What the board says about its Sessions: which column each stands in and what can be done. Pure. */

export type SessionState =
  | "new"
  | "working"
  | "approval"
  | "question"
  | "done"
  | "checked"
  | "failed"
  | "cut_off"
  | "stopped"
  | "unreported"
  | "gone";

export interface BoardSession {
  id: string;
  title?: string;
  /** The folder it works in, as people write it, and in full. */
  folder?: string;
  workspace?: string;
  state: SessionState;
  /** One line: the question, the result, or why it failed. */
  line?: string;
  /** Since when it is in this state (ISO). */
  at?: string;
  archived?: boolean;
}

export type BoardColumn = "yours" | "working" | "check" | "done";
export type BoardAction = "answer" | "decide" | "resume" | "stop" | "check";

const STATES: Readonly<
  Record<SessionState, { column: BoardColumn; actions: readonly BoardAction[] }>
> = {
  question: { column: "yours", actions: ["answer"] },
  approval: { column: "yours", actions: ["decide", "stop"] },
  failed: { column: "yours", actions: ["resume", "check"] },
  cut_off: { column: "yours", actions: ["resume", "check"] },
  new: { column: "working", actions: [] },
  working: { column: "working", actions: ["stop"] },
  done: { column: "check", actions: ["check"] },
  unreported: { column: "check", actions: ["check"] },
  checked: { column: "done", actions: [] },
  stopped: { column: "done", actions: ["resume"] },
  gone: { column: "done", actions: [] },
};

/** How many of a column stand in sight; what is over is rarely read again. */
export const COLUMN_FOLD: Readonly<Record<BoardColumn, number>> = {
  yours: 6,
  working: 4,
  check: 4,
  done: 3,
};

/** An archived Session does not run, so nothing that needs a run is offered. */
export function actionsOf({ state, archived }: BoardSession): readonly BoardAction[] {
  const { actions } = STATES[state];
  return archived === true ? actions.filter((action) => action === "check") : actions;
}

/** The columns that have a Session, in their order; in a column, the latest change first. */
export function columnsOf(
  sessions: readonly BoardSession[],
): { column: BoardColumn; sessions: BoardSession[] }[] {
  return (["yours", "working", "check", "done"] as const).flatMap((column) => {
    const own = sessions
      .filter(({ state }) => STATES[state].column === column)
      .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
    return own.length === 0 ? [] : [{ column, sessions: own }];
  });
}

/** How many stand still until the user does something. */
export const waitingFor = (sessions: readonly BoardSession[]): number =>
  sessions.filter(({ state }) => STATES[state].column === "yours").length;

/** The last part of a folder's path. */
export const folderName = (folder: string): string =>
  folder.split(/[/\\]/).filter(Boolean).at(-1) ?? folder;
