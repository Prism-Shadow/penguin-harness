/**
 * The drafts that follow the account, and how a cached draft's localStorage key maps to the key
 * the account files it under.
 *
 * Every draft the Web App keeps is here: the composer's new-conversation draft and each Session's
 * composer (draft-cache.ts), the parked draft conversations (draft-sessions.ts), a company-mode
 * channel's composer (channel-draft.ts), the create-organization form (org-draft.ts) and a
 * reply's form answers in progress (a2ui-drafts.ts). The cache keys carry the user (except the
 * form answers', which carry the Session); the account's keys do not — the server knows whose
 * they are — and name instead what the draft belongs to (`<kind>:<id>`), which is what lets the
 * server drop a draft with its Session or Project.
 *
 * Pure, like prefs.ts: sync.ts does the I/O.
 */
import type { DraftKind } from "@prismshadow/penguin-server/api";
import { DRAFT_VALUE_MAX_CHARS, draftMark } from "@prismshadow/penguin-server/api";
import { isSending, joinDrafts, kindOf, wordsArrived } from "./join-drafts";

interface DraftFamily {
  kind: DraftKind;
  /** The cache key prefix of this user's drafts of this kind; the id follows it. */
  prefix(userId: string): string;
}

/**
 * Most specific first: a Session composer's prefix extends the new-conversation one
 * (`penguin.chatDraft.session.<user>.` beside `penguin.chatDraft.<user>.`), and for a user named
 * `session` the shorter one would match a Session's key too.
 */
const FAMILIES: readonly DraftFamily[] = [
  { kind: "session", prefix: (u) => `penguin.chatDraft.session.${u}.` },
  { kind: "chat", prefix: (u) => `penguin.chatDraft.${u}.` },
  { kind: "parked", prefix: (u) => `penguin.chatDrafts.${u}.` },
  { kind: "channel", prefix: (u) => `penguin.channelDraft.${u}.` },
  { kind: "org", prefix: (u) => `penguin.orgCreateDraft.${u}.` },
  { kind: "a2ui", prefix: () => "penguin.a2uiDraft." },
];

/** The account's key for a cached draft of `userId`, or null when the key is not one of theirs. */
export function accountKeyOf(cacheKey: string, userId: string): string | null {
  for (const family of FAMILIES) {
    const prefix = family.prefix(userId);
    if (cacheKey.startsWith(prefix) && cacheKey.length > prefix.length) {
      return `${family.kind}:${cacheKey.slice(prefix.length)}`;
    }
  }
  return null;
}

/** The cache key a draft of the account's is kept under here, or null for a kind this build does not know. */
export function cacheKeyOf(accountKey: string, userId: string): string | null {
  const colon = accountKey.indexOf(":");
  if (colon <= 0) return null;
  const family = FAMILIES.find((f) => f.kind === accountKey.slice(0, colon));
  const id = accountKey.slice(colon + 1);
  return family === undefined || id === "" ? null : family.prefix(userId) + id;
}

/** A cached draft as the account takes it: its parsed JSON, or undefined when it is not JSON or too large. */
export function accountValueOf(cached: string): unknown {
  if (cached.length > DRAFT_VALUE_MAX_CHARS) return undefined;
  try {
    return JSON.parse(cached) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * The state of the account's draft that an unacknowledged edit here began at, as JSON text; null
 * for none. What the account holds is this browser's own as long as it is that state or one it has
 * sent since (`tried`): the answer to a save can be lost after the save got through.
 */
export interface DraftStart {
  was: string | null;
  tried: Array<string | null>;
}

/** Tries that are remembered: the ones before the connection went, and the last ones. */
const FIRST_TRIES = 2;
const LAST_TRIES = 2;

/** The start with another try, `json`. */
export function withTry({ was, tried }: DraftStart, json: string | null): DraftStart {
  const all = [...tried.filter((text) => text !== json), json];
  const last = Math.max(FIRST_TRIES, all.length - LAST_TRIES);
  return { was, tried: [...all.slice(0, FIRST_TRIES), ...all.slice(last)] };
}

/** What a save that began at `start` may replace on the account (DraftsPatchRequest.known). */
export const knownTo = ({ was, tried }: DraftStart): string[] => [
  ...new Set([was, ...tried].map(draftMark)),
];

const valueOf = (json: string | null): unknown => (json === null ? null : JSON.parse(json));

/**
 * What the cached draft becomes with the account's words taken in. Undefined while a message is on
 * its way out of the other one, for it is about to take its words along; `waited` takes them in all
 * the same, with the mark: that device may be gone, and the page that shows the draft asks the
 * server what became of it. One on its way from here takes only its own words out of the joined
 * text once it has gone.
 */
export function joinWithAccount(
  key: string,
  start: DraftStart,
  theirs: string | null,
  mine: string | null,
  waited = false,
): string | null | undefined {
  const [their, my] = [valueOf(theirs), valueOf(mine)];
  if (isSending(their) && !waited) return undefined;
  const was = valueOf(start.was);
  // The other device may have begun at a try of this one that got through.
  const arrived = start.tried.map(valueOf).filter((sent) => wordsArrived(was, sent, their));
  const joined = joinDrafts(kindOf(key), arrived.at(-1) ?? was, their, my);
  return joined === null ? null : JSON.stringify(joined);
}

export interface DraftsPlan {
  /** Cache writes: key → JSON text, null removes it. */
  cache: Array<[key: string, value: string | null]>;
  /** Account keys whose cached draft goes up: an import, or edits the account has not acknowledged. */
  upload: string[];
  /** Of these, the ones that took in what was written elsewhere meanwhile, and begin there now. */
  joined: Array<[key: string, account: string | null]>;
}

/**
 * Reconciles this browser's cached drafts of `userId` with the account's.
 *
 * - A draft with an edit the account has not acknowledged (`pending`) keeps the cached text and
 *   goes up again. If the account's was changed elsewhere since that edit began (`starts`), both
 *   are joined first, so the box opens with the words of both.
 * - Otherwise the account wins: its drafts are cached, and a cached draft it does not hold was
 *   sent or deleted elsewhere, so it goes — unless `importing` (this browser has never handed
 *   this account its drafts), in which case it goes up instead, once. Form answers are left out
 *   of that: their cache keys carry no user, so on a browser two accounts share the one signing
 *   in first would be handed the other's answers. They go like any draft the account lacks.
 */
export function planDrafts(
  account: Readonly<Record<string, unknown>>,
  cached: ReadonlyMap<string, string>,
  options: {
    userId: string;
    importing: boolean;
    pending: ReadonlySet<string>;
    starts?: Readonly<Record<string, DraftStart>>;
    /** Drafts that were sent or deleted, as the account remembers them. */
    emptied?: readonly string[];
  },
): DraftsPlan {
  const plan: DraftsPlan = { cache: [], upload: [], joined: [] };
  /** The cached draft with what the account holds by now taken in, when that is new here. */
  const join = (key: string, text: string | null): string | null | undefined => {
    const start = options.starts?.[key];
    const held = Object.hasOwn(account, key) ? JSON.stringify(account[key]) : null;
    if (start === undefined) return undefined;
    if (held === null && options.emptied?.includes(key) !== true) return undefined;
    if (knownTo(start).includes(draftMark(held))) return undefined;
    const joined = joinWithAccount(key, start, held, text);
    if (joined !== undefined) plan.joined.push([key, held]);
    return joined;
  };
  const seen = new Set<string>();
  for (const [cacheKey, text] of cached) {
    const key = accountKeyOf(cacheKey, options.userId);
    if (key === null) continue;
    seen.add(key);
    if (options.pending.has(key)) {
      const joined = join(key, text);
      if (joined !== undefined && joined !== text) plan.cache.push([cacheKey, joined]);
      plan.upload.push(key);
    } else if (Object.hasOwn(account, key)) {
      const wanted = JSON.stringify(account[key]);
      if (wanted !== text) plan.cache.push([cacheKey, wanted]);
    } else if (options.importing && !key.startsWith("a2ui:")) {
      plan.upload.push(key);
    } else {
      plan.cache.push([cacheKey, null]);
    }
  }
  for (const [key, value] of Object.entries(account)) {
    if (seen.has(key)) continue;
    const cacheKey = cacheKeyOf(key, options.userId);
    if (cacheKey !== null) plan.cache.push([cacheKey, JSON.stringify(value)]);
  }
  // A pending removal: the draft was deleted here and the account still has it.
  for (const key of options.pending) {
    if (seen.has(key)) continue;
    const cacheKey = cacheKeyOf(key, options.userId);
    const at = plan.cache.findIndex(([planned]) => planned === cacheKey);
    if (at >= 0) plan.cache.splice(at, 1);
    const joined = join(key, null);
    if (cacheKey !== null && joined != null) plan.cache.push([cacheKey, joined]);
    plan.upload.push(key);
  }
  return plan;
}
