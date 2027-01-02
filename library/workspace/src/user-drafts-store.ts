/**
 * The user-drafts storage mechanism: what a user keeps on the server for unsent drafts across
 * Projects, Sessions, and channels, bounded per account and dropped with the owning Session or
 * Project.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";

/** One stored draft, as the drafts routes read it back. */
export interface StoredDraft {
  key: string;
  valueJson: string;
}

/** One draft write: the value to keep, or null to remove the key. */
export interface DraftWrite {
  key: string;
  /** The draft's JSON text; null removes it. */
  valueJson: string | null;
  /** The Session the key names, so the draft goes with it; null when it names none. */
  sessionId: string | null;
  /** The Project the key names, so the draft goes with it; null when it names none. */
  projectId: string | null;
}

/** UserDraftsStore: the mechanism UserDraftsRepo implements. */
@Interface()
export abstract class UserDraftsStore {
  abstract list(userId: string): StoredDraft[];
  /**
   * Applies the writes together, then drops the user's least recently written drafts outside
   * them until the user holds at most `maxCount` drafts of at most `maxChars` characters in all.
   */
  abstract apply(
    userId: string,
    writes: readonly DraftWrite[],
    bounds: { maxCount: number; maxChars: number },
  ): void;
  /** Every user's drafts of one Session (the Session is being deleted). */
  abstract deleteBySession(sessionId: string): void;
  /** Every user's drafts of the named Sessions (e.g. when an Agent or Project is deleted). */
  abstract deleteBySessions(sessionIds: readonly string[]): void;
  /** Every user's drafts of one Project, and optionally of the Sessions owned by it. */
  abstract deleteByProject(projectId: string, sessionIds?: readonly string[]): void;
}
