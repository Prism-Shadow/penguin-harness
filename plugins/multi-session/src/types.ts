/**
 * What the plugin's server half tells its web half about a worker: a Session that a conversation
 * in multi-session mode started for one piece of work. Browser-safe.
 */

/**
 * Where a worker stands, as the server knows it when it is asked. `question`, `done` and `failed`
 * are the worker's own word or, for `failed`, the record of a run that ended on an error; nothing
 * is read out of its prose. `unreported` is a run that ended without either.
 */
export type WorkerState =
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

/** What a worker can say about its own result (`penguin worker report`). */
export const REPORT_KINDS = ["done", "question", "failed"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export interface WorkerView {
  id: string;
  /** What it was started for; for a Session that is not a worker, its title, if it has one. */
  title?: string;
  /** Absolute path; absent once the Session is gone. */
  workspace?: string;
  /** `workspace` with the home directory as `~`. */
  folder?: string;
  state: WorkerState;
  /** One line: the question, the result, or why it failed. */
  line?: string;
  /** Since when it is in this state (ISO); absent when nobody recorded it. */
  at?: string;
  /** The user put the Session away: it does not run until it is taken back. */
  archived?: boolean;
}

/** `GET /api/sessions/:sessionId/workers` */
export interface WorkersResponse {
  workers: WorkerView[];
}
