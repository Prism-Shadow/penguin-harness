/**
 * The account-data mechanisms: what a user keeps on the server that is too large or too many for
 * the free-form ui_prefs document — unsent drafts, the custom background image, and fonts.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { FontFormat } from "./font-facts.js";

/** What a draft key names, so that the draft goes with it: a Session or a Project. */
export interface DraftOwner {
  sessionId: string | null;
  projectId: string | null;
}

/** The state a draft is in (user_draft_states). What the fields mean is account-drafts.ts's. */
export interface DraftStateRow {
  chain: string;
  number: number;
  mark: string;
  words: string;
  over: string | null;
  triesJson: string;
}

/** Which table a draft stands in: `parked` for a draft conversation of the sidebar. */
export type DraftTable = "drafts" | "parked";

/** One user's drafts while a transaction holds them. Values are JSON text, as stored. */
export interface DraftRows {
  get(table: DraftTable, key: string): string | null;
  /** Every one, by key; `prefix` only those whose key begins so. */
  list(table: DraftTable, prefix?: string): { key: string; valueJson: string }[];
  /** All of them by size, the least recently written first. */
  sizes(): { table: DraftTable; key: string; chars: number }[];
  put(table: DraftTable, key: string, owner: DraftOwner, valueJson: string): void;
  remove(table: DraftTable, key: string): void;
  state(key: string): DraftStateRow | null;
  /** By key, the ones changed last first. */
  states(): (DraftStateRow & { key: string })[];
  putState(key: string, state: DraftStateRow): void;
  removeState(key: string): void;
}

/** Drafts that changed, with the state each is in now, for the pages that show them. */
export type DraftsChanged = Record<string, { chain: string; number: number }>;

/** What GET and PATCH /api/me/drafts do, which the workspace domain decides (account-drafts.ts). */
export interface AccountDrafts {
  read(userId: string, ask: { browser?: string; key?: string }): object;
  /** Null when there is nothing to answer: a page of an earlier version asked. */
  patch(userId: string, body: Record<string, unknown>): object | null;
}

/** UserDraftsStore: the mechanism UserDraftsRepo implements. */
@Interface()
export abstract class UserDraftsStore {
  /** Runs `work` over the user's drafts as one transaction; when it throws, nothing has changed. */
  abstract change<T>(userId: string, work: (rows: DraftRows) => T): T;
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
