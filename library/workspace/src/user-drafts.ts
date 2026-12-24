/**
 * What PATCH /api/me/drafts accepts: draft keys of a known kind, each naming what the draft
 * belongs to, and values that are JSON of a bounded size.
 *
 * A key is `<kind>:<id>` (drafts.ts DRAFT_KINDS). The kind tells the server which part of the
 * id is a Session or a Project, and that is the whole reason the kinds are a closed list: a draft
 * is dropped with the Session or Project it names, and a key the server cannot read would be a
 * draft that outlives everything it was written for.
 *
 * The per-user bound is enforced by the repo on every write (oldest out first): a draft is a
 * convenience, and a browser that saves one must never be refused because older ones piled up.
 */
import { badRequest } from "@prismshadow/penguin-library-http";
import type { DraftOwner } from "@prismshadow/penguin-library-auth";
import {
  DRAFT_KINDS,
  DRAFT_VALUE_MAX_CHARS,
  DRAFTS_PATCH_MAX_ENTRIES,
  type DraftKind,
  type DraftSave,
  type DraftSend,
} from "./drafts.js";

/** The most drafts one account keeps; past it, the least recently written go. */
export const DRAFTS_MAX_COUNT = 200;

/** The most characters of draft JSON one account keeps in all; past it, the least recently written go. */
export const DRAFTS_MAX_TOTAL_CHARS = 4 * 1024 * 1024;

/** The id after the kind: printable ASCII without spaces, as every id it can carry is. */
const DRAFT_ID = /^[\x21-\x7e]{1,256}$/;

/** The owner a key names, or null when the key is not one of the known shapes. */
export function draftOwnerOf(key: string): DraftOwner | null {
  const colon = key.indexOf(":");
  if (colon < 0) return null;
  const kind = key.slice(0, colon);
  const id = key.slice(colon + 1);
  if (!(DRAFT_KINDS as readonly string[]).includes(kind) || !DRAFT_ID.test(id)) return null;
  // The first segment of a compound id: channel ids run Project.org.channel, form answers
  // Session:block, parked drafts Project:draft.
  const head = (separator: string): string => id.split(separator)[0]!;
  const owners: Record<DraftKind, () => DraftOwner> = {
    chat: () => ({ sessionId: null, projectId: id }),
    parked: () => ({ sessionId: null, projectId: head(":") }),
    org: () => ({ sessionId: null, projectId: id }),
    channel: () => ({ sessionId: null, projectId: head(".") }),
    session: () => ({ sessionId: id, projectId: null }),
    a2ui: () => ({ sessionId: head(":"), projectId: null }),
  };
  return owners[kind as DraftKind]();
}

/** A value as the account stores it: JSON of a bounded size. */
function valueOf(key: string, value: unknown): unknown {
  if (value === null) return null;
  const json = JSON.stringify(value);
  // undefined, a function or a symbol stringify to undefined: nothing a browser could read back.
  if (typeof json !== "string") throw badRequest(`Draft "${key}" is not a JSON value.`);
  if (json.length > DRAFT_VALUE_MAX_CHARS) {
    throw badRequest(`Draft "${key}" is over ${DRAFT_VALUE_MAX_CHARS} characters of JSON.`);
  }
  return value;
}

/** A Project's parked drafts as builds up to 0.2.23 know them: all in one value. */
export const isList = (key: string): boolean => /^parked:[^:]*$/.test(key);

function assertKey(key: string): void {
  if (draftOwnerOf(key) !== null) return;
  throw badRequest(
    `Draft key "${key.slice(0, 80)}" is not <kind>:<id> with a kind of ${DRAFT_KINDS.join(", ")}.`,
  );
}

const isFields = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const NAME = /^[\w-]{1,64}$/;
export function parseBrowser(value: unknown): string {
  if (typeof value === "string" && NAME.test(value)) return value;
  throw badRequest("browser must be 1 to 64 letters, digits, '_' or '-'.");
}

function parseSave(value: unknown): DraftSave {
  const save = isFields(value) ? value : {};
  const { key, draft, at } = save;
  if (typeof key !== "string") throw badRequest("Each save must name its draft in `key`.");
  assertKey(key);
  if (isList(key)) {
    throw badRequest("A parked draft is saved by its own key, parked:<projectId>:<draftId>.");
  }
  if (typeof save.try !== "string" || !NAME.test(save.try)) {
    throw badRequest("try must be 1 to 64 letters, digits, '_' or '-'.");
  }
  if (draft === undefined) throw badRequest(`Draft "${key}" has no value (null empties it).`);
  const isAt = isFields(at) && typeof at.chain === "string" && Number.isInteger(at.number);
  if (at !== null && !isAt) throw badRequest("at must be { chain, number }, or null.");
  return {
    key,
    draft: valueOf(key, draft),
    at: at as DraftSave["at"],
    try: save.try,
    ...(typeof save.message === "string" ? { message: save.message } : {}),
  };
}

/** The draft a message leaves (`?draft=&browser=&try=` of its request); null when it names none. */
export function parseDraftSend(query: Record<string, string>): DraftSend | null {
  const { draft: key = "", browser = "", try: name = "" } = query;
  const isOne = draftOwnerOf(key) !== null && !isList(key) && NAME.test(browser) && NAME.test(name);
  return isOne ? { key, browser, try: name } : null;
}

/** What a PATCH body asks for: single saves, or what a page of 0.2.23 or older sends. */
export type DraftsPatch =
  { browser: string; saves: DraftSave[] } | { old: { key: string; value: unknown }[] };

/** Validated whole before anything is stored: one bad entry refuses the patch. */
export function parseDraftsPatch(body: Record<string, unknown>): DraftsPatch {
  const { saves, drafts } = body;
  const bounded = (count: number) => {
    if (count === 0) throw badRequest("A patch must name at least one draft.");
    if (count <= DRAFTS_PATCH_MAX_ENTRIES) return;
    throw badRequest(`drafts may carry at most ${DRAFTS_PATCH_MAX_ENTRIES} entries per request.`);
  };
  if (Array.isArray(saves)) {
    bounded(saves.length);
    return { browser: parseBrowser(body.browser), saves: saves.map(parseSave) };
  }
  if (!isFields(drafts)) {
    throw badRequest("drafts must be an object of draft key to value (null removes it).");
  }
  const entries = Object.entries(drafts);
  bounded(entries.length);
  return {
    old: entries.map(([key, value]) => {
      assertKey(key);
      return { key, value: valueOf(key, value) };
    }),
  };
}
