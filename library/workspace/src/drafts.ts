/**
 * The account's drafts vocabulary: the draft key kinds, the caps a patch and one draft's
 * value are held to, and the draft screen's user-defined shortcut shape. Moved from the
 * server's api/types.ts so the drafts service beside it (user-drafts.ts, draft-shortcuts.ts)
 * speaks the same module, and the Web App keeps reading the shapes through the server's
 * `./api` re-exports.
 */

/**
 * The kinds of draft the account keeps, as the first segment of a draft key
 * (`<kind>:<id>`). The id names what the draft belongs to, so the server can drop it with that
 * thing: `chat` — a Project's new-conversation draft (`chat:<projectId>`); `parked` — a
 * Project's parked draft conversations, each of its own (`parked:<projectId>:<draftId>`); a page of
 * 0.2.23 or older knows them as one list (`parked:<projectId>`); `org` — a Project's
 * create-organization form (`org:<projectId>`); `channel` — a company-mode channel's composer
 * (`channel:<projectId>.<orgId>.<channelId>`); `session` — a Session's composer
 * (`session:<sessionId>`); `a2ui` — a reply's form answers in progress
 * (`a2ui:<sessionId>:<block>`).
 */
export const DRAFT_KINDS = ["chat", "parked", "org", "channel", "session", "a2ui"] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];

/** The state a page has seen a draft in: a number in a chain of states (account-drafts.ts). */
export interface DraftAt {
  chain: string;
  number: number;
}

/** What the account says of a draft's state. */
export interface DraftState extends DraftAt {
  /**
   * The last save of the browser that asks which was taken, and the state that made. `isSent`: a
   * message with its words was accepted. Was it accepted ahead of that save, what is held can still have
   * words of it, for the page to take out: `after` names the save before it, '' for none.
   */
  mine?: { try: string; number: number; isSent?: true; after?: string };
  /** The chain whose words a page of an earlier version wrote over without knowing them. */
  over?: string;
}

/** One draft as a page saves it. */
export interface DraftSave {
  key: string;
  /** What it reads now; null once it was emptied or deleted. */
  draft: unknown;
  /** The state the edit began at; null when the page knows of none. */
  at: DraftAt | null;
  /** Names this save: the same one is repeated until it is answered. */
  try: string;
  /** The words of a message that goes out of it next, and names this save (`DraftSend`). */
  message?: string;
}

/** Which saved draft a message leaves once it is accepted: the query of the message's request. */
export interface DraftSend {
  key: string;
  browser: string;
  try: string;
}

/** What became of a save. */
export interface DraftSaved {
  isTaken: boolean;
  /** What the account holds now, when the save was not taken; null for nothing. */
  draft?: unknown;
  state: DraftState;
}

/** GET /api/me/drafts?browser=<name>, `&key=` for one alone. */
export interface DraftsResponse {
  /** What each reads, as the JSON it was written with. */
  drafts: Record<string, unknown>;
  /** The state each is in, also of the ones emptied last. One that is in neither was dropped. */
  states: Record<string, DraftState>;
}

/** PATCH /api/me/drafts: each save is judged by itself, and all are stored together. */
export interface DraftsPatchRequest {
  browser: string;
  saves: DraftSave[];
}

export interface DraftsPatchResponse {
  saved: Record<string, DraftSaved>;
}

/** One draft's cap, in characters of its JSON text. */
export const DRAFT_VALUE_MAX_CHARS = 256 * 1024;

/** Draft writes one PATCH may carry. */
export const DRAFTS_PATCH_MAX_ENTRIES = 50;

/**
 * One draft-screen shortcut: a prompt the user wrote, filed under a name they chose. Clicking it
 * fills the composer exactly like a built-in example does, and sends nothing. Deliberately holds
 * no Skill list — a saved prompt is not authored against a known Skill catalog the way a shipped
 * example is, and the Agent it will run under is picked after the click.
 */
export interface DraftShortcut {
  /** Stable client-generated id: what an edit or a delete addresses the row by. Unique per user. */
  id: string;
  title: string;
  prompt: string;
}
