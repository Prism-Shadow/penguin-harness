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
 * The parked drafts of a Project are one list in the cache, and each of them is a draft of its own
 * on the account (`parked:<project>:<draft>`).
 *
 * Pure, like prefs.ts: draft-sync.ts does the I/O.
 */
import type { DraftKind } from "@prismshadow/penguin-server/api";
import { fieldsOf, type Fields } from "./join-drafts";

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

/** The account's key for a cached value of `userId` (of parked drafts: of their list), or null when it is not one of theirs. */
export function accountKeyOf(cacheKey: string, userId: string): string | null {
  for (const family of FAMILIES) {
    const prefix = family.prefix(userId);
    if (cacheKey.startsWith(prefix) && cacheKey.length > prefix.length) {
      return `${family.kind}:${cacheKey.slice(prefix.length)}`;
    }
  }
  return null;
}

/** Where a draft of the account is cached; null for a kind this build does not know. */
export function placeOf(
  accountKey: string,
  userId: string,
): { cacheKey: string; entryId?: string } | null {
  const [, kind, id] = /^([^:]+):(.+)$/.exec(accountKey) ?? [];
  const family = FAMILIES.find((f) => f.kind === kind);
  if (family === undefined) return null;
  const prefix = family.prefix(userId);
  if (kind !== "parked") return { cacheKey: prefix + id };
  const [, projectId, entryId] = /^(.+):([^:]+)$/.exec(id!) ?? [];
  return entryId === undefined ? null : { cacheKey: prefix + projectId, entryId };
}

const parsed = (json: string | null): unknown => {
  try {
    return JSON.parse(json ?? "null");
  } catch {
    // Nothing any browser could restore.
    return null;
  }
};
const entriesIn = (json: string | null): unknown[] => {
  const list = parsed(json);
  return Array.isArray(list) ? list : [];
};

/** The account's keys of the drafts a cached value holds. */
export function draftsIn(accountKey: string, json: string | null): string[] {
  if (!accountKey.startsWith("parked:")) return json === null ? [] : [accountKey];
  return entriesIn(json).flatMap((entry) => {
    const { id } = fieldsOf(entry);
    return typeof id === "string" ? [`${accountKey}:${id}`] : [];
  });
}

/** The mark of a message on its way out of a box, which is this browser's alone. */
const markIn = (box: unknown): Fields | undefined => {
  const { sending } = fieldsOf(box);
  return fieldsOf(sending).isHere === true ? fieldsOf(sending) : undefined;
};
function withoutMark(box: unknown): unknown {
  if (markIn(box) === undefined) return box;
  const { sending: _mark, ...rest } = fieldsOf(box);
  return Object.keys(rest).length === 0 ? null : rest;
}
const entryIn = (json: string | null, entryId: string): unknown =>
  entriesIn(json).find((entry) => fieldsOf(entry).id === entryId);

/** A draft as the account keeps it, out of the cached value it stands in; null for none. */
export function draftIn(json: string | null, entryId?: string): unknown {
  if (entryId === undefined) return withoutMark(parsed(json));
  const entry = entryIn(json, entryId);
  if (entry === undefined) return null;
  const { savedAt, draft } = fieldsOf(entry);
  return { savedAt, draft: withoutMark(draft) };
}

/**
 * The cached value with `draft` in it in the place of the one that was; null when it holds none. A
 * mark stays with its draft. `isSent`: the words of its message are out, and the mark names none
 * from now on; the page that finds it goes to the conversation, and forgets the files that went.
 */
export function withDraft(
  json: string | null,
  draft: unknown,
  { entryId, isSent = false }: { entryId?: string | undefined; isSent?: boolean } = {},
): string | null {
  const own = entryId === undefined ? parsed(json) : fieldsOf(entryIn(json, entryId)).draft;
  const found = markIn(own);
  const mark = isSent && found !== undefined ? { ...found, text: "" } : found;
  const marked = (box: unknown): unknown =>
    mark === undefined ? box : { ...fieldsOf(box), sending: mark };
  if (entryId === undefined) {
    if (draft === null) return isSent && mark !== undefined ? JSON.stringify(marked(null)) : null;
    return JSON.stringify(marked(draft));
  }
  const others = entriesIn(json).filter((entry) => fieldsOf(entry).id !== entryId);
  const { savedAt, draft: box } = fieldsOf(draft);
  const all = draft === null ? others : [...others, { id: entryId, savedAt, draft: marked(box) }];
  const at = (entry: unknown) => String(fieldsOf(entry).savedAt ?? "");
  all.sort((a, b) => at(b).localeCompare(at(a)));
  return all.length === 0 ? null : JSON.stringify(all);
}
