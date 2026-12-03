/** Account-level data mechanisms: unsent drafts (Scope-addressed) and custom background image. */
import { Interface } from "@prismshadow/penguin-core/kernel";

export interface StoredDraft {
  key: string;
  valueJson: string;
}

export interface DraftWrite {
  key: string;
  valueJson: string | null;
  sessionId: string | null;
  scopeId: number | null;
}

@Interface()
export abstract class UserDraftsStore {
  abstract list(userId: string): StoredDraft[];
  abstract apply(
    userId: string,
    writes: readonly DraftWrite[],
    bounds: { maxCount: number; maxChars: number },
  ): void;
  abstract deleteBySession(sessionId: string): void;
  abstract deleteBySessions(sessionIds: readonly string[]): void;
  abstract deleteByScopeIds(scopeIds: readonly number[]): void;
}

export interface StoredBackgroundImage {
  image: string;
  imageId: string;
}

@Interface()
export abstract class BackgroundImageStore {
  abstract get(userId: string): StoredBackgroundImage | null;
  abstract set(userId: string, image: StoredBackgroundImage): void;
  abstract clear(userId: string): void;
}
