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
import { randomUUID } from "node:crypto";
import { badRequest } from "@prismshadow/penguin-library-http";
import type { DraftWrite } from "@prismshadow/penguin-library-auth";
import {
  DRAFT_KINDS,
  DRAFT_VALUE_MAX_CHARS,
  DRAFTS_PATCH_MAX_ENTRIES,
  type DraftKind,
} from "./drafts.js";

/** The most drafts one account keeps; past it, the least recently written go. */
export const DRAFTS_MAX_COUNT = 200;

/** The most characters of draft JSON one account keeps in all; past it, the least recently written go. */
export const DRAFTS_MAX_TOTAL_CHARS = 4 * 1024 * 1024;

/** The id after the kind: printable ASCII without spaces, as every id it can carry is. */
const DRAFT_ID = /^[\x21-\x7e]{1,256}$/;

/** What a draft key names: the Session or the Project it goes with. */
export interface DraftOwner {
  sessionId: string | null;
  projectId: string | null;
}

/** The owner a key names, or null when the key is not one of the known shapes. */
export function draftOwnerOf(key: string): DraftOwner | null {
  const colon = key.indexOf(":");
  if (colon < 0) return null;
  const kind = key.slice(0, colon);
  const id = key.slice(colon + 1);
  if (!(DRAFT_KINDS as readonly string[]).includes(kind) || !DRAFT_ID.test(id)) return null;
  // The first segment of a compound id: channel ids run Project.org.channel, form answers
  // Session:block.
  const head = (separator: string): string => id.split(separator)[0]!;
  const owners: Record<DraftKind, () => DraftOwner> = {
    chat: () => ({ sessionId: null, projectId: id }),
    parked: () => ({ sessionId: null, projectId: id }),
    org: () => ({ sessionId: null, projectId: id }),
    channel: () => ({ sessionId: null, projectId: head(".") }),
    session: () => ({ sessionId: id, projectId: null }),
    a2ui: () => ({ sessionId: head(":"), projectId: null }),
  };
  return owners[kind as DraftKind]();
}

/**
 * The writes a PATCH body asks for, validated whole before anything is stored: an unknown key, a
 * value that is not JSON-serializable or is too large, or too many entries reject the patch with
 * nothing written.
 *
 * A Project has one New chat for every device, so its words are stored with the browser that wrote
 * them and a revision, and a browser that has not read another's words, which the account has in
 * `held`, does not write over them: `kept` names the drafts whose words had to wait. Words that
 * begin with those stored lose nothing. Writing the same words again (a page that opens does) does
 * not make them another's.
 */
export function parseDraftsPatch(
  body: Record<string, unknown>,
  held: () => ReadonlyArray<{ key: string; valueJson: string }>,
): { writes: DraftWrite[]; kept: string[] } {
  const drafts = body.drafts;
  if (typeof drafts !== "object" || drafts === null || Array.isArray(drafts)) {
    throw badRequest("drafts must be an object of draft key to value (null removes it).");
  }
  const entries = Object.entries(drafts as Record<string, unknown>);
  if (entries.length === 0) throw badRequest("drafts must name at least one draft.");
  if (entries.length > DRAFTS_PATCH_MAX_ENTRIES) {
    throw badRequest(`drafts may carry at most ${DRAFTS_PATCH_MAX_ENTRIES} entries per request.`);
  }
  const { browser, read = {} } = body;
  if (!["string", "undefined"].includes(typeof browser) || typeof read !== "object" || !read) {
    throw badRequest("browser must be a string, and read an object of draft key to revision.");
  }
  const writes = entries.map(([key, value]) => {
    const owner = draftOwnerOf(key);
    if (owner === null) {
      throw badRequest(
        `Draft key "${key.slice(0, 80)}" is not <kind>:<id> with a kind of ${DRAFT_KINDS.join(", ")}.`,
      );
    }
    if (value === null) return { key, valueJson: null, ...owner };
    const valueJson = JSON.stringify(value);
    // undefined, a function or a symbol stringify to undefined: nothing a browser could read back.
    if (typeof valueJson !== "string") throw badRequest(`Draft "${key}" is not a JSON value.`);
    if (valueJson.length > DRAFT_VALUE_MAX_CHARS) {
      throw badRequest(`Draft "${key}" is over ${DRAFT_VALUE_MAX_CHARS} characters of JSON.`);
    }
    return { key, valueJson, ...owner };
  });
  if (!writes.some(({ key }) => key.startsWith("chat:"))) return { writes, kept: [] };
  const account = new Map(held().map(({ key, valueJson }) => [key, valueJson]));
  const kept: string[] = [];
  const taken = writes.flatMap((write) => {
    const { key, valueJson } = write;
    if (!key.startsWith("chat:")) return [write];
    const there = chatDraft(account.get(key));
    const next = chatDraft(valueJson);
    // A page from before drafts had revisions names no browser and writes every draft, as it did
    // then; its words get a revision too, for the pages that have to read them.
    const known =
      browser === undefined ||
      there.browser === browser ||
      there.rev === (read as typeof body)[key];
    if (!known && !next.text.startsWith(there.text)) {
      if (next.text) kept.push(key);
      return [];
    }
    if (next.value === null) return [write];
    const same = next.text === there.text && there.rev !== undefined;
    const mark = same ? { browser: there.browser, rev: there.rev } : { browser, rev: randomUUID() };
    return [{ ...write, valueJson: JSON.stringify({ ...next.value, ...mark }) }];
  });
  return { writes: taken, kept };
}

/** A stored New chat draft: its words ("" for none), the browser they are from and their revision. */
function chatDraft(valueJson: string | null | undefined) {
  const value = JSON.parse(valueJson ?? "null") as Record<string, unknown> | null;
  const text = typeof value?.text === "string" && value.text.trim() !== "" ? value.text : "";
  return { value, text, browser: value?.browser, rev: value?.rev };
}
