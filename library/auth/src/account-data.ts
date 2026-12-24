/**
 * The account-data mechanisms: what a user keeps on the server that is too large or too many for
 * the free-form ui_prefs document — unsent drafts, the custom background image, and fonts.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { FontFormat } from "./font-facts.js";

/** One stored draft, as the drafts routes read it back; null when it was emptied. */
export interface StoredDraft {
  key: string;
  valueJson: string | null;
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
  /**
   * Whether this write may take the place of what is stored: false when that holds words its page
   * has never seen. Asked in the write's own transaction, and not at all when nothing is stored.
   */
  mayReplace?: (storedJson: string | null) => boolean;
}

/** What became of a patch, by draft key; a null value is an emptied draft. */
export interface AppliedDrafts {
  /** What is stored now where it is not what was there before. */
  changed: StoredDraft[];
  /** The drafts left as they were, because their write did not know of them (`mayReplace`). */
  held: StoredDraft[];
}

/** UserDraftsStore: the mechanism UserDraftsRepo implements. */
@Interface()
export abstract class UserDraftsStore {
  /** The user's drafts, and the names of the ones emptied last. */
  abstract list(userId: string): StoredDraft[];
  /**
   * Applies the writes together, then drops the user's least recently written drafts outside
   * them until the user holds at most `maxCount` drafts of at most `maxChars` characters in all.
   *
   * An emptied draft is remembered as such: a page that still shows its words must be able to
   * tell that they were sent or deleted, and not that they were dropped to make room.
   */
  abstract apply(
    userId: string,
    writes: readonly DraftWrite[],
    bounds: { maxCount: number; maxChars: number },
  ): AppliedDrafts;
  /** Every user's drafts of one Session (the Session is being deleted). */
  abstract deleteBySession(sessionId: string): void;
  /** Every user's drafts of one Project and of the Sessions indexed under it (the Project is being deleted). */
  abstract deleteByProject(projectId: string): void;
  /** Every user's drafts of the Sessions indexed under one Agent (the Agent is being deleted). */
  abstract deleteByAgent(projectId: string, agentId: string): void;
}

/** A user's stored background image. */
export interface StoredBackgroundImage {
  image: string;
  imageId: string;
}

/** BackgroundImageStore: the mechanism BackgroundImagesRepo implements. */
@Interface()
export abstract class BackgroundImageStore {
  abstract get(userId: string): StoredBackgroundImage | null;
  abstract set(userId: string, image: StoredBackgroundImage): void;
  abstract clear(userId: string): void;
}

/** A font file a user brought, without its bytes. */
export interface StoredFont {
  /** A digest of the file. */
  id: string;
  name: string;
  format: FontFormat;
  weight: number;
  italic: boolean;
  /** One file with every weight. */
  variable: boolean;
  /** The file's bytes. */
  size: number;
}

/** UserFontsStore: the mechanism UserFontsRepo implements. */
@Interface()
export abstract class UserFontsStore {
  abstract list(userId: string): StoredFont[];
  abstract file(userId: string, fontId: string): { bytes: Uint8Array; format: FontFormat } | null;
  /** The same file again changes nothing. */
  abstract add(userId: string, font: StoredFont, bytes: Uint8Array): void;
  abstract remove(userId: string, fontId: string): void;
}
