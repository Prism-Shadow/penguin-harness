/**
 * What one message takes from the draft it was written in, named the moment it is sent. A message
 * can take a while to go (its Agent still loading, the server slow), and what is typed or attached
 * meanwhile belongs to the next one: once it is accepted, only this leaves the draft.
 *
 * Until then the draft is marked (`DraftCache.sending`), in this browser alone. The page can be left
 * and opened again in between, loaded again, or lose its connection, and would offer the text and
 * the files of a message the server already has. Two things keep it from going twice. Each message
 * has a key (`messageKey`), under which the server takes it once. And the mark says which message to
 * ask for before the text can be sent again (`whereArrived`): the server by that key, or, when it
 * has started since and no longer knows, the transcript of the conversation it was written in or
 * began.
 *
 * The account takes the words out of its own draft when it accepts the message (`leaveDraft`), also
 * when no page of this browser is left to do it.
 */
import type { TaskInputPart } from "@prismshadow/penguin-library-plugin/types";
import type {
  AttachmentTray,
  ChatItem,
  ComposerReference,
  Leaving,
} from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  api,
  createStreamModel,
  forgetSentFiles,
  joinText,
  keepFiles,
  leaveDraft,
  pushMessages,
  randomHex,
  sessionFilesDraft,
} from "@prismshadow/penguin-web/internal";
import {
  clearDraft,
  draftKey,
  loadDraft,
  saveDraft,
  sessionDraftKey,
  type DraftCache,
  type DraftStorage,
  type SendingMark,
} from "./draft-cache";
import { findDraftSession, removeDraftSession, saveDraftSession } from "./draft-sessions";
import { ensureSessionUiSnapshot } from "./session-ui-state";
import { holdTyping } from "./type-ahead";
import { parseUserMessageBody } from "./user-message-body";

export interface SentDraft {
  /** The text body as it stood, unassembled: what the box is compared with afterwards. */
  text: string;
  /** The text box it was written in, where typing may go on. */
  box: HTMLTextAreaElement | null;
  /** The skills it takes from the selection. */
  skills: readonly string[];
  /** It starts a goal, which ends goal mode in the composer once it has gone. */
  goal?: true;
  /** When it was sent (ISO), which names it (SendingMark). */
  sentAt: string;
  /** The staged images and files it carries, by tray id. */
  attachments: readonly string[];
  /**
   * What the composer holds beyond the message, asked for once it has gone; `kept`, what it held
   * last when it is off the page and another one may have been written in since.
   */
  left: (kept?: Partial<Pick<DraftRest, "text" | "references">>) => DraftRest;
  /**
   * `left()` for another composer to take over, with the tray of what was attached since, unless
   * the draft keeps that itself; this one then has nothing left.
   */
  handOver: () => DraftRest & { tray?: AttachmentTray };
}

export interface DraftRest {
  text: string;
  references: ComposerReference[];
  skills: string[];
}

/**
 * The messages whose words were changed in their box while they were on their way, by `sentAt`. From
 * the first change what stands there is the next message, also when it begins with the same words.
 */
const rewritten = new Set<string>();

/**
 * A draft that `sent` is leaving reads `text` now. `editedAt` is where an edit by hand began: words
 * pasted over the message can begin like it, and only the place tells.
 */
export function noteEdit(
  sent: Pick<SendingMark, "sentAt" | "text">,
  text: string,
  editedAt = Infinity,
): void {
  if (isOver(sent.text, text, editedAt)) rewritten.add(sent.sentAt);
}
const isOver = (sent: string, text: string, editedAt: number): boolean =>
  editedAt < sent.length || !text.startsWith(sent);

/** The message `first` goes out once more, as `again`: words changed since then stay changed. */
export function noteResent(
  first: Pick<SendingMark, "sentAt">,
  again: Pick<SendingMark, "sentAt">,
): void {
  if (rewritten.has(first.sentAt)) rewritten.add(again.sentAt);
}

/**
 * The draft `id` after such an edit. What is written over a message is another draft than the one
 * the message goes with, and its mark names no words from then on. `out`: the words of a message
 * without a mark that can still be accepted (`messageOut`), as after a reload.
 */
export function afterEdit(
  { id, mark, out = "" }: { id: string; mark: SendingMark | null; out?: string | undefined },
  text: string,
  editedAt = Infinity,
): { id: string; mark: SendingMark | null } {
  if (mark !== null) noteEdit(mark, text, editedAt);
  const isMarkOver = mark !== null && mark.text !== "" && rewritten.has(mark.sentAt);
  const isAnother = text === "" || isMarkOver || (mark === null && isOver(out, text, editedAt));
  return {
    id: isAnother ? randomHex(16) : id,
    mark: isMarkOver ? { ...mark, text: "" } : mark,
  };
}

/**
 * `text` without the message sent from it: what was written after it, or all of it when the sent
 * part itself has been edited since, for nobody can say then which words are new.
 */
export function textAfterSend(
  text: string,
  { sentAt, text: sent }: Pick<SendingMark, "sentAt" | "text">,
): string {
  if (rewritten.has(sentAt) || !text.startsWith(sent)) return text;
  return text.slice(sent.length).trimStart();
}

/** What a message took from its draft, as it was sent or as its mark names it. */
type Sent = Pick<SentDraft, "sentAt" | "text"> & Partial<Pick<SentDraft, "skills" | "attachments">>;

/** The message `mark` stands for, out of a stored draft that no composer shows. */
export function sentFromStored(
  draft: Pick<DraftCache, "text" | "skills">,
  { sentAt, text, skills = [], attachments = [] }: Sent,
): SentDraft {
  let rest: DraftRest = {
    text: textAfterSend(draft.text ?? "", { sentAt, text }),
    references: [],
    skills: draft.skills?.filter((name) => !skills.includes(name)) ?? [],
  };
  const left = () => rest;
  const handOver = () => {
    const given = rest;
    rest = { text: "", references: [], skills: [] };
    return given;
  };
  return { sentAt, text, skills, box: null, attachments, left, handOver };
}

/**
 * Gives what a composer holds beyond the message `sent` to the Session that message began: text,
 * skills and quotations as its draft, and the keyboard to whoever types on (type-ahead.ts).
 */
export function passOn(
  sent: Pick<SentDraft, "box" | "handOver">,
  sessionId: string,
  userId: string | null,
  uiScopeKey: string | null,
): void {
  const { text, skills, references, tray } = sent.handOver();
  const id = randomHex(16);
  const keep = (text: string) => {
    if (userId === null) return;
    const picked = skills.length > 0 ? { skills } : {};
    saveDraft(sessionDraftKey(userId, sessionId), { id, text, ...picked });
  };
  // In the same step as `handOver`, so that no key falls between the two boxes.
  holdTyping(sent.box, sessionId, text, keep);
  if (text !== "" || skills.length > 0) keep(text);
  const composer = ensureSessionUiSnapshot(uiScopeKey, sessionId)?.composer;
  if (!composer) return;
  if (references.length > 0) composer.references = references;
  if (tray === undefined) return;
  composer.tray = tray;
  if (userId !== null) keepFiles(tray, sessionFilesDraft(userId, sessionId));
}

/** The mark a sent message leaves on its draft; `at` says where it was posted, once it was. */
export const sendingMark = (
  { sentAt, text, skills, attachments, goal }: Omit<SentDraft, "box" | "left" | "handOver">,
  at: Pick<SendingMark, "to" | "machineId" | "key" | "body" | "after" | "already"> = {},
): SendingMark => ({
  isHere: true,
  sentAt,
  text: rewritten.has(sentAt) ? "" : text,
  ...(skills.length > 0 ? { skills: [...skills] } : {}),
  ...(attachments.length > 0 ? { attachments: [...attachments] } : {}),
  ...(goal ? { goal } : {}),
  ...at,
});

/** A short stand-in for a text (cyrb53): enough to tell the messages of one draft apart. */
function digest(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/**
 * The key a message goes out under (TaskCreateRequest.messageKey): the same for the same message
 * out of the same draft, at every try and in every window. `to` is where it goes: a conversation,
 * or the Agent or model it is handed to.
 */
export const messageKey = (
  draftId: string,
  to: string,
  words: string,
  { skills, attachments, goal }: Pick<SentDraft, "skills" | "attachments" | "goal">,
): string =>
  `${draftId}-${digest(JSON.stringify([to, words, skills, attachments, goal === true]))}`;

/** A stored draft with a message on its way: the new-chat slot, or an entry in the sidebar. */
type StoredSent = { id: string | null; draft: DraftCache };

/**
 * The stored draft a message is leaving, found by the mark it left: its own entry when it was a
 * parked one, else the new-chat slot, or the entry that slot was parked as since. Null when
 * another draft stands there by now, written in this window or in another.
 */
function storedSent(
  userId: string,
  projectId: string,
  draftId: string | undefined,
  { sentAt }: Pick<SendingMark, "sentAt">,
  storage?: DraftStorage,
): StoredSent | null {
  const holds = (draft: DraftCache) => draft.sending?.sentAt === sentAt;
  if (draftId === undefined) {
    const slot = loadDraft(draftKey(userId, projectId), storage);
    if (holds(slot)) return { id: null, draft: slot };
  }
  return findDraftSession(
    userId,
    projectId,
    (e) => (draftId === undefined || e.id === draftId) && holds(e.draft),
    storage,
  );
}

/** Where a message that was not sent can be found: New chat, a draft in the sidebar, or nowhere. */
export function whereUnsent(
  userId: string,
  projectId: string,
  draftId: string | undefined,
  sent: Pick<SendingMark, "sentAt">,
  storage?: DraftStorage,
): "new-chat" | "drafts" | null {
  const stored = storedSent(userId, projectId, draftId, sent, storage);
  return stored === null ? null : stored.id === null ? "new-chat" : "drafts";
}

/** Where this page posted its first messages: another page of the draft holds the mark before. */
const posted = new Map<string, SendingMark>();

/** `mark` with what this page has learned about its message since. */
export function latestMark(mark: SendingMark): SendingMark {
  const latest = posted.get(mark.sentAt) ?? mark;
  return rewritten.has(mark.sentAt) ? { ...latest, text: "" } : latest;
}

/** Tells every page of this window what is known of a message by now. */
export const noteMark = (mark: SendingMark): void => void posted.set(mark.sentAt, mark);

/** Writes in the draft a message is leaving that it was posted, wherever that draft is by now. */
export function notePosted(
  userId: string,
  projectId: string,
  draftId: string | undefined,
  mark: SendingMark,
  storage?: DraftStorage,
): void {
  noteMark(mark);
  const stored = storedSent(userId, projectId, draftId, mark, storage);
  if (stored === null) return;
  const draft = { ...stored.draft, sending: mark };
  if (stored.id === null) saveDraft(draftKey(userId, projectId), draft, storage);
  else saveDraftSession(userId, projectId, stored.id, draft, storage);
}

/**
 * Takes a sent message out of the stored draft it was written in (storedSent). What was written
 * after it stays, but for what went along: all that its box `held`. An entry with nothing left goes,
 * and the slot keeps its model alone. False when no stored draft holds it.
 */
export function takeSentFromDraft(
  userId: string,
  projectId: string,
  draftId: string | undefined,
  sent: Sent,
  { held, storage }: { held?: string; storage?: DraftStorage } = {},
): boolean {
  const stored = storedSent(userId, projectId, draftId, sent, storage);
  if (stored === null) return false;
  forgetSentFiles(sent.attachments ?? []);
  const { id: _id, sending: mark, skills, ...draft } = stored.draft;
  const { text: before = "" } = draft;
  // The account can have taken the words out by now, as the mark says. And another window can have
  // written beside them, which this box has not shown yet.
  const text =
    held === undefined ? textAfterSend(before, mark!) : joinText(held, before, "").text.trim();
  const key = draftKey(userId, projectId);
  if (text.trim() !== "") {
    const more = skills?.filter((name) => !sent.skills?.includes(name)) ?? [];
    // Named at once: a draft without a name would be compared with the message (join-drafts.ts).
    const id = randomHex(16);
    const rest = { id, ...draft, text, ...(more.length > 0 ? { skills: more } : {}) };
    if (stored.id === null) saveDraft(key, rest, storage);
    else saveDraftSession(userId, projectId, stored.id, rest, storage);
  } else if (stored.id !== null) removeDraftSession(userId, projectId, stored.id, storage);
  else if (draft.modelRef) saveDraft(key, { modelRef: draft.modelRef }, storage);
  else clearDraft(key, storage);
  return true;
}

/** The words of a Task's input. */
export const postedText = (input: readonly TaskInputPart[]): string =>
  input.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");

/** What a message reads as once the server has it: its own words, as the box held them. */
export const sentBody = (posted: string): string =>
  parseUserMessageBody(posted)?.body ?? posted.trim();

const isSent = (item: ChatItem) =>
  item.kind === "user_text" || item.kind === "user_steering" || item.kind === "user_image";

/** The words of the message that `items[at]` begins; null when it begins none. */
function wordsAt(items: readonly ChatItem[], at: number): string | null {
  const item = items[at]!;
  if (item.kind === "user_text" || item.kind === "user_steering") return sentBody(item.text);
  if (item.kind !== "user_image") return null;
  // Pictures follow the words they were sent with. Without any, the first one begins the message.
  const before = items[at - 1]?.kind;
  return before === "user_text" || before === "user_image" ? null : "";
}

/** The time (ms) of the newest message a person sent in `items`; 0 when there is none. */
export const newestSent = (items: readonly ChatItem[]): number =>
  items.reduce((newest, item) => (isSent(item) ? Math.max(newest, item.atMs ?? 0) : newest), 0);

/** A message the server holds for the run. */
type Waiting = { text: string };

const waitingWith = (body: string, waiting: readonly Waiting[]): number =>
  waiting.filter(({ text }) => sentBody(text) === body).length;

/**
 * Whether the message `mark` stands for is in the conversation it was written in: in its
 * transcript, newer than everything that was there when it was sent, or among `waiting`. The same
 * words can have been sent just before it: it takes one more than those to say that it arrived.
 */
export function arrivedHere(
  mark: SendingMark,
  items: readonly ChatItem[],
  waiting: readonly Waiting[],
): boolean {
  const { body, after = 0, already = 0 } = mark;
  if (body === undefined) return false;
  const shown = items.filter(
    (item, at) => isSent(item) && (item.atMs ?? 0) > after && wordsAt(items, at) === body,
  );
  return shown.length + waitingWith(body, waiting) > already;
}

/**
 * What a message with the words `body` finds as it goes into a conversation, for `arrivedHere`:
 * the time of the newest message there, and how many with the same words are newer than that.
 * `last` is the mark of the one this page sent before, which can be missing from both lists yet.
 */
export function before(
  body: string,
  items: readonly ChatItem[],
  waiting: readonly Waiting[],
  last: SendingMark | null,
): Required<Pick<SendingMark, "after" | "already">> {
  const unseen = last?.body === body && !arrivedHere(last, items, waiting);
  const already = Math.max(waitingWith(body, waiting), unseen ? (last.already ?? 0) + 1 : 0);
  return { after: newestSent(items), already };
}

/**
 * Whether `items`, the loaded end of a transcript, go back to where that message was sent. Until
 * they do, a run that went on for long since (a goal's rounds) can hide it above them.
 */
export const reachesBack = ({ after = 0 }: SendingMark, items: readonly ChatItem[]): boolean =>
  items.some((item) => isSent(item) && (item.atMs ?? Infinity) <= after);

/**
 * Whether a call ended without the server's own answer: the connection ended, or a gateway or a
 * server still starting spoke in its place. After a post it may have the message all the same.
 */
export const answerLost = (e: unknown): boolean =>
  e instanceof ApiError && (e.status === 0 || (e.code === "not_the_server" && e.status >= 500));

/** The Session a first message began, and the staged images and files that went along. */
export interface Landed {
  sessionId: string;
  attachments: readonly string[];
}

/** The messages being sent from here, by their mark's time. */
const underWay = new Map<string, { ended: Promise<Landed | null>; followers: number }>();

/**
 * Messages whose answer was lost, by their mark's time. Their words stay as they are until
 * `whereArrived` knows more, whatever the account says: it counts a message as sent that its
 * server accepted and then lost.
 */
const lost = new Map<string, Leaving>();

/** Announces a message on its way out of the draft stored under `cacheKey` (of a list: `entryId`). */
export function sendUnderWay(
  { sentAt, text }: Pick<SentDraft, "sentAt" | "text">,
  cacheKey: string | null,
  entryId?: string,
): {
  /** What its request names the draft by, for the account to take the words out. */
  draft: Leaving["saved"];
  /** The request goes to that Session, under that key. */
  postedTo: Leaving["postedTo"];
  /**
   * Whether the page it was written in was left and opened again meanwhile (Back, then Forward):
   * the one on screen (followSend) then goes on to a Session it began, not the one that sent it.
   */
  followed: () => boolean;
  /** What became of it: null when it did not go. `isLost`: the answer did not come. */
  end: (landed: Landed | null, isLost?: boolean) => void;
} {
  let settle = (_landed: Landed | null): void => {};
  const sending = {
    ended: new Promise<Landed | null>((resolve) => (settle = resolve)),
    followers: 0,
  };
  underWay.set(sentAt, sending);
  const leaving = cacheKey === null ? null : leaveDraft(cacheKey, text, entryId);
  return {
    draft: leaving?.saved ?? Promise.resolve(""),
    postedTo: (to) => leaving?.postedTo(to),
    followed: () => sending.followers > 0,
    end: (landed, isLost = false) => {
      underWay.delete(sentAt);
      if (isLost && leaving !== null) lost.set(sentAt, leaving);
      else leaving?.end();
      settle(landed);
    },
  };
}

/** Whether the message `mark` stands for is being sent from here right now. */
export const isUnderWay = (mark: SendingMark | null | undefined): boolean =>
  mark != null && underWay.has(mark.sentAt);

/** For a page opened while that message is on its way: takes it over until released. */
export function followSend(mark: SendingMark | null): () => void {
  const sending = mark === null ? undefined : underWay.get(mark.sentAt);
  if (sending === undefined) return () => {};
  sending.followers += 1;
  return () => void (sending.followers -= 1);
}

/** What became of a message whose answer never came; `unknown` leaves it to the transcript. */
export type Fate = Landed | "not-taken" | "unknown";

/**
 * A server that works again after it hung, or behind a line that was down, can read the question
 * for a message before the message itself, which came over the old connection: so long (ms) after a
 * "no", it is asked once more.
 */
const OVERTAKEN_MS = 1_500;

/** How much of a transcript is read to find a message sent last: its newest Tasks. */
const LAST_TASKS = 5;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The answer to a question that changes nothing, however long the server is out of reach; null
 * when it has none to give, and once nobody waits for it (`still`).
 */
async function untilAnswered<T>(ask: () => Promise<T>, still: () => boolean): Promise<T | null> {
  for (let wait = 500; still(); wait = Math.min(wait * 2, 8_000)) {
    try {
      return await ask();
    } catch (e) {
      if (!answerLost(e)) return null;
      await pause(wait);
    }
  }
  return null;
}

/**
 * What became of the message `mark` stands for: as the send under way here ends, else as the
 * server says. `here` is the conversation it was written in. The server knows a message by its
 * key while it runs; for one from before it started, the conversation the message was posted to
 * is read. The row of a Session it began doesn't tell: it has a title and counts as started before
 * the run has written the message down.
 */
export async function whereArrived(
  mark: SendingMark,
  here: string | null = null,
  still: () => boolean = () => true,
): Promise<Fate> {
  const landed = await underWay.get(mark.sentAt)?.ended;
  if (landed) return landed;
  const { fate, isMissing = false } = await lookFor(mark, here, still);
  // Whoever has left the page stopped asking, and does so again on return.
  if (fate !== "unknown" || still()) {
    lost.get(mark.sentAt)?.end({ isMissing });
    lost.delete(mark.sentAt);
  }
  return fate;
}

/** `isMissing`: the transcript was read, back to when the message was sent, and does not have it. */
async function lookFor(
  mark: SendingMark,
  here: string | null,
  still: () => boolean,
): Promise<{ fate: Fate; isMissing?: boolean }> {
  const { to, machineId = null, key, body, sentAt, attachments = [] } = latestMark(mark);
  const began = body === undefined;
  const sessionId = began ? to : here;
  if (sessionId == null) return { fate: "not-taken" };
  // A Session it began can be missing from the lists that say which machine one is on.
  const on = began ? machineId : undefined;
  if (key !== undefined) {
    const ask = () => untilAnswered(() => api.getSentMessage(sessionId, key, on), still);
    const kept = (keptMs: number) => Date.now() - Date.parse(sentAt) < keptMs;
    let answer = await ask();
    if (answer && !answer.taken && kept(answer.keptMs)) {
      await pause(OVERTAKEN_MS);
      answer = await ask();
    }
    if (answer?.taken) return { fate: { sessionId: answer.taken.sessionId, attachments } };
    if (answer && kept(answer.keptMs)) return { fate: "not-taken" };
  }
  const last = await untilAnswered(
    () => api.getMessages(sessionId, { kind: "tail", limit: LAST_TASKS }, on),
    still,
  );
  if (last === null) return { fate: "unknown" };
  const model = createStreamModel();
  pushMessages(model, last.messages, Date.now(), last.serverNowMs);
  // The end of a long run can begin at one of its steps: then the message it began with is above.
  const found = began
    ? last.page?.before !== undefined || model.items.some(isSent)
    : arrivedHere(mark, model.items, []);
  if (found) return { fate: { sessionId, attachments } };
  const isWhole = last.page?.before === undefined || reachesBack(mark, model.items);
  return { fate: "unknown", isMissing: isWhole };
}

/** Where it is by that; null when it is nowhere, or nobody can say. */
export const landedAt = (fate: Fate | null): Landed | null =>
  typeof fate === "string" ? null : fate;
