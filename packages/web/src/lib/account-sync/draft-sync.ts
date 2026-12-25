/**
 * One user's cached drafts and the account's, kept in step (sync.ts says when).
 *
 * BESIDE EACH CACHED DRAFT stands what this browser knows of the account's: the state it was in and
 * how it read then (`Seen`). A cached draft that reads otherwise has an edit the account has not
 * got, also after a reload. A save names the state its edit began at; when the account is in
 * another one by then, it takes nothing and answers with what it holds, the words of both sides are
 * joined, and saved again (library/workspace/src/account-drafts.ts has the account's half).
 *
 * WORDS LEAVE A DRAFT only by an act in its own box or when the account says so. A cached draft
 * without an edit adds nothing: there the account wins, also where it holds none.
 *
 * AN ANSWER CAN GET LOST. So a save has a name, stands beside the draft until it is answered, and is
 * repeated as it was; the account knows whether it took it.
 *
 * A MESSAGE names the save of the draft it leaves (`leave`), and the account takes its words out
 * when it accepts it. Nothing else of the draft is saved until the answer is in. The page that sent
 * it can be gone by then: the next one repeats the save, and hears that it was sent.
 */
import type {
  DraftAt,
  DraftSave,
  DraftState,
  DraftsPatchResponse,
  DraftsResponse,
} from "@prismshadow/penguin-server/api";
import {
  DRAFTS_PATCH_MAX_ENTRIES,
  DRAFT_VALUE_MAX_CHARS,
  behindMessage,
} from "@prismshadow/penguin-server/api";
import * as api from "../../api/endpoints";
import { ApiError } from "../../api/client";
import { randomHex } from "../random-id";
import { cacheEntries, noteAccountApplied, rawGet, rawSet } from "./cache";
import { accountKeyOf, draftIn, draftsIn, placeOf, withDraft } from "./drafts";
import { fieldsOf, isSame, joinDraft, textOf } from "./join-drafts";

/** Where the message of an unanswered send went, to ask for it should the account not know. */
export interface PostedTo {
  sessionId: string;
  messageKey: string;
  machineId?: string | null;
}

/** A save without an answer. */
interface Try {
  name: string;
  draft: unknown;
  /** The words of the message that goes out of it. */
  message?: string;
  /** The ones before it without an answer, the latest first: a message does not wait for them. */
  earlier?: Omit<Try, "earlier">[];
}

/** A message out of the draft, until the account's is known to be without it. */
interface Message {
  /** Of its save. */
  name: string;
  text: string;
  /** Names the draft it was written in. */
  id: unknown;
  to?: PostedTo;
  /** The server it went to has it. */
  isSent?: true;
}

/** What this browser knows of the account's draft. */
interface Seen {
  at: DraftAt | null;
  /** How it read in that state; absent when that is not known. */
  was?: unknown;
  try?: Try;
  /** The latest first. */
  messages?: Message[];
  /** Parked from the draft `key` with this message on its way out of it. */
  of?: Message & { key: string };
}

/** A send that never gets its draft saved goes out without. */
const SAVE_WAIT_MS = 2_000;
/** Unanswered saves of a draft that are remembered, and messages. */
const EARLIER_MAX = 10;
const MESSAGES_MAX = 5;
/** A draft that is answered in the negative so often, without a key press, rests. */
const REFUSALS_MAX = 20;

const seenPrefix = (userId: string): string => `penguin.draftSeen.${userId}.`;

/** This browser's name on the account. */
function browserName(): string {
  const key = "penguin.browser";
  const name = rawGet(key) ?? randomHex(16);
  if (rawGet(key) === null) rawSet(key, name);
  return name;
}

export class DraftSync {
  private readonly browser = browserName();
  /** Drafts that may have an edit to save. */
  private readonly edited = new Set<string>();
  private readonly refusals = new Map<string, number>();
  /** The account's drafts that changed and have not been read since. */
  private readonly behind = new Map<string, DraftAt | null>();
  private isReading = false;
  /** Drafts a message is on its way out of, with their ids. */
  private readonly leaving = new Map<string, unknown>();
  private isStopped = false;

  constructor(
    private readonly userId: string,
    /** There is something to save, in so many milliseconds. */
    private readonly saveSoon: (ms: number) => void,
  ) {
    // What was not saved before a reload, should the account be out of reach now.
    for (const key of this.known()) if (this.isEdited(key, this.seen(key))) this.edited.add(key);
  }

  stop(): void {
    this.isStopped = true;
  }

  get hasEdits(): boolean {
    return [...this.edited].some((key) => !this.isLeaving(key));
  }

  // ------------------------------------------------------------------ this browser's side

  private seen(key: string): Seen | null {
    const json = rawGet(seenPrefix(this.userId) + key);
    return json === null ? null : (JSON.parse(json) as Seen);
  }

  /** The drafts this browser knows something of; `under`: those of a Project's list. */
  private known(under = ""): string[] {
    const prefix = seenPrefix(this.userId);
    return [...cacheEntries().keys()]
      .filter((name) => name.startsWith(prefix + under))
      .map((name) => name.slice(prefix.length));
  }

  private see(key: string, seen: Seen | null): void {
    rawSet(seenPrefix(this.userId) + key, seen === null ? null : JSON.stringify(seen));
  }

  private cached(key: string): unknown {
    const place = placeOf(key, this.userId);
    return place === null ? null : draftIn(rawGet(place.cacheKey), place.entryId);
  }

  /** `isSent`: the message on its way out of it was accepted, and `draft` has its words no more. */
  private cache(key: string, draft: unknown, isSent = false): void {
    const { cacheKey, entryId } = placeOf(key, this.userId)!;
    rawSet(cacheKey, withDraft(rawGet(cacheKey), draft, { entryId, isSent }));
  }

  private isEdited(key: string, seen: Seen | null): boolean {
    if (seen === null) return false;
    return seen.try !== undefined || !isSame(this.cached(key), seen.was);
  }

  private isLeaving(key: string): boolean {
    // Only the draft the message goes with: what stands in its place by now is another one.
    if (this.leaving.has(key) && this.leaving.get(key) === idIn(key, this.cached(key))) return true;
    const { of } = this.seen(key) ?? {};
    return of !== undefined && this.leaving.get(of.key) === of.id;
  }

  /** The drafts under a cached key, and those that were there. */
  private draftsAt(cacheKey: string): string[] {
    const key = accountKeyOf(cacheKey, this.userId);
    if (key === null) return [];
    const there = draftsIn(key, rawGet(cacheKey));
    if (!key.startsWith("parked:")) return [key];
    return [...new Set([...there, ...this.known(`${key}:`)])];
  }

  /**
   * The draft cached under `cacheKey` goes with its conversation, whose server drops it from the
   * account. That is no edit: another window's or device's box keeps its words (box-draft.ts).
   */
  forget(cacheKey: string): void {
    const key = accountKeyOf(cacheKey, this.userId)!;
    this.edited.delete(key);
    // First, for a window that hears of the draft at once.
    this.see(key, null);
    rawSet(cacheKey, null);
  }

  knows(cacheKey: string): boolean {
    return this.seen(accountKeyOf(cacheKey, this.userId)!) !== null;
  }

  /** The person changed what is cached under `cacheKey`; true when that is a draft of theirs. */
  onWrite(cacheKey: string): boolean {
    const keys = this.draftsAt(cacheKey);
    for (const key of keys) {
      const seen = this.seen(key);
      if (seen === null) this.see(key, { at: null, ...this.copyOf(key) });
      if (!this.isEdited(key, this.seen(key))) continue;
      this.edited.add(key);
      this.refusals.delete(key);
    }
    return keys.length > 0;
  }

  /** A draft parked while its message is on its way out of New chat, also from another window. */
  private copyOf(key: string): Pick<Seen, "of"> {
    const { id } = fieldsOf(fieldsOf(this.cached(key)).draft);
    for (const from of id === undefined ? [] : this.known("chat:")) {
      const message = this.seen(from)?.messages?.find((one) => one.id === id);
      if (message !== undefined) return { of: { ...message, key: from } };
    }
    return {};
  }

  // --------------------------------------------------------------------- the account's side

  read(): Promise<DraftsResponse> {
    return api.getDrafts(this.browser);
  }

  /**
   * Takes in all of the account's drafts, before the app is on screen. `importing`: this browser has
   * never handed its drafts over; `old`: the edits that a build before this one had yet to save.
   */
  async takeAll(
    { drafts, states }: DraftsResponse,
    { importing, old }: { importing: boolean; old: ReadonlySet<string> },
  ): Promise<void> {
    const cached = [...cacheEntries()].flatMap(([cacheKey, json]) => {
      const key = accountKeyOf(cacheKey, this.userId);
      return key === null ? [] : draftsIn(key, json);
    });
    const there = [...Object.keys(drafts), ...Object.keys(states)];
    const all = new Set([...cached, ...this.known(), ...there]);
    for (const key of all) {
      if (placeOf(key, this.userId) === null) continue;
      const list = /^parked:.*(?=:)/.exec(key)?.[0] ?? key;
      // A reply's form answers don't say whose they are.
      const isOwn = old.has(list) || (importing && !key.startsWith("a2ui:"));
      const state = states[key];
      if (this.seen(key) === null && isOwn) {
        // One it had yet to delete reads as the account's until now.
        const isGone = this.cached(key) === null && old.has(key) && state !== undefined;
        this.see(key, isGone ? { at: state, was: drafts[key] ?? null } : { at: null });
      }
      const isSent = await this.ask(key, state);
      if (state !== undefined || isSent) this.take(key, drafts[key] ?? null, state);
      // The account lets go of a draft with its conversation, or to make room.
      else if (!this.isEdited(key, this.seen(key))) {
        if (this.cached(key) !== null) this.cache(key, null);
        this.see(key, null);
      } else this.edited.add(key);
    }
    noteAccountApplied();
  }

  /** The messages `sent` have gone from the draft `key`, and so they do from what was parked of it. */
  private takeFromCopies(key: string, sent: readonly string[]): void {
    for (const copy of this.known("parked:")) {
      const { of, ...seen } = this.seen(copy)!;
      if (of?.key !== key || !sent.includes(of.name)) continue;
      this.see(copy, seen);
      const cached = this.cached(copy);
      const rest = withoutMessage(copy, cached, of);
      if (rest === cached) continue;
      this.cache(copy, rest);
      this.edited.add(copy);
    }
  }

  /**
   * Asks for the messages that the account does not know of: the server each went to can have it.
   * Returns whether one has.
   */
  private async ask(key: string, state: DraftState | undefined): Promise<boolean> {
    let hasOne = false;
    for (const { name, to } of this.seen(key)?.messages ?? []) {
      if (to === undefined || state?.mine?.sent?.includes(name)) continue;
      const answer = await api
        .getSentMessage(to.sessionId, to.messageKey, to.machineId)
        .catch(() => null);
      if (answer === null) continue;
      if (answer.taken) hasOne = true;
      const known = this.seen(key);
      if (known === null) break;
      const { messages = [], ...seen } = known;
      // It can still be on its way: then the account says so once it is there.
      const next = messages.map((one): Message => {
        if (one.name !== name) return one;
        const { to: _asked, ...message } = one;
        return answer.taken ? { ...message, isSent: true } : message;
      });
      this.see(key, { ...seen, messages: next });
    }
    return hasOne;
  }

  /**
   * What the account holds of a draft, `held` in `state`, and what is cached here come together. A
   * save of it can still be on its way to the account: then only its answer tells, or that of an
   * earlier one; `answered` is the name.
   *
   * A message goes with the draft it was written in (join-drafts.ts). Should that one still be here,
   * because no page has let go of it, its words are taken out, and what was written beside them stays.
   */
  private take(key: string, held: unknown, state: DraftState | undefined, answered?: string): void {
    const seen = this.seen(key);
    // Another window of this browser has seen more by now than this answer says.
    if (state !== undefined && seen?.at?.chain === state.chain && seen.at.number > state.number)
      return void this.edited.add(key);
    const mine = state?.mine;
    const tries = seen?.try === undefined ? [] : [seen.try, ...(seen.try.earlier ?? [])];
    const all = seen?.messages ?? [];
    const gone = all.filter((one) => one.isSent || mine?.sent?.includes(one.name));
    const messages = all.filter((one) => !gone.includes(one));
    const isOver = gone.length > 0 || tries[0]?.name === mine?.try || tries[0]?.name === answered;
    if (tries.length > 0 && !isOver && answered === undefined) return void this.edited.add(key);
    // What the account's words began from: the last save of this browser that it took.
    const took = tries.find(({ name }) => name === mine?.try);
    const isNext = state !== undefined && seen?.at?.chain === state.chain;
    const before = took !== undefined ? took.draft : isNext ? seen!.was : undefined;
    // Compared without the words the account has taken out, which nobody rewrote: what is left
    // there has an id of its own.
    const isIn = (box: unknown, { id, text }: Message): boolean =>
      textOf(boxOf(key, box)).startsWith(text) && idIn(key, held) !== id;
    const was = gone.reduce(
      (box, message) => (isIn(box, message) ? withoutMessage(key, box, message) : box),
      before,
    );
    const cached = this.cached(key);
    // Written over by an earlier version, which knew nothing of what this browser had saved.
    const isBlind = held !== null && state?.over !== undefined && state.over === seen?.at?.chain;
    let next = held;
    if (this.isEdited(key, seen) || isBlind) {
      const box = gone.reduce((box, message) => withoutMessage(key, box, message), cached);
      next = isSame(box, was) && was !== undefined ? held : joinDraft(key, was, held, box);
    }
    if (isSame(next, held)) next = held;
    const at = state === undefined ? null : { chain: state.chain, number: state.number };
    const answeredAt = tries.findIndex(({ name }) => name === answered);
    const earlier = tries.slice(1, Math.max(1, answeredAt));
    this.see(key, {
      at,
      was: held,
      ...(isOver ? {} : { try: { ...tries[0]!, earlier } }),
      ...(messages.length > 0 ? { messages } : {}),
      ...(seen?.of === undefined ? {} : { of: seen.of }),
    });
    this.takeFromCopies(key, [...(mine?.sent ?? []), ...gone.map(({ name }) => name)]);
    const isOut = gone.length > 0 && gone[0] === all[0];
    if (isOut || !isSame(next, cached)) this.cache(key, next, isOut);
    if (next === held) this.edited.delete(key);
    else this.edited.add(key);
  }

  /** The account's drafts changed (null: any of them can have): those here are read again. */
  async onChanged(changed: Readonly<Record<string, DraftAt>> | null): Promise<void> {
    if (changed === null) this.behind.set("", null);
    for (const [key, at] of Object.entries(changed ?? {})) this.behind.set(key, at);
    if (this.isReading) return;
    this.isReading = true;
    try {
      while (!this.isStopped && this.behind.size > 0) await this.readBehind();
    } finally {
      this.isReading = false;
    }
  }

  private async readBehind(): Promise<void> {
    // Most of the changes are this page's own, and its answer says so.
    while (this.saving !== null) await this.saving.catch(() => {});
    const keys = [...this.behind].flatMap(([key, at]) => {
      if (at === null) return [undefined];
      const isHere = placeOf(key, this.userId) !== null && !this.isLeaving(key);
      return isHere && !isSame(this.seen(key)?.at, at) ? [key] : [];
    });
    this.behind.clear();
    if (keys.length === 0) return;
    const only = keys.length === 1 ? keys[0] : undefined;
    const { drafts, states } = await api.getDrafts(this.browser, only);
    if (this.isStopped) return;
    for (const [key, state] of Object.entries(states)) {
      if (placeOf(key, this.userId) === null || this.isLeaving(key)) continue;
      const { at } = this.seen(key) ?? {};
      if (at?.chain === state.chain && at.number >= state.number) continue;
      // This answer can be older than the one of a save under way.
      if (this.saving !== null) this.behind.set(key, state);
      else this.take(key, drafts[key] ?? null, state);
    }
    noteAccountApplied();
    if (this.hasEdits) this.saveSoon(0);
  }

  // ------------------------------------------------------------------------------- saving

  private saving: Promise<void> | null = null;

  /** Saves every edit; rejects when the account can't be reached. */
  async save(): Promise<void> {
    while (this.saving !== null) await this.saving.catch(() => {});
    this.saving = this.saveAll([...this.edited].filter((key) => !this.isLeaving(key)));
    try {
      await this.saving;
    } finally {
      this.saving = null;
    }
  }

  /** A new save of the draft as it is now; the one without an answer stands beside it. */
  private begin(key: string, name = randomHex(16), message?: string): void {
    const { try: last, ...seen }: Seen = this.seen(key) ?? { at: null };
    const { earlier = [], ...before } = last ?? { name };
    const all = "draft" in before && before.name !== name ? [before, ...earlier] : earlier;
    const words = message === undefined ? {} : { message };
    const others = all.length === 0 ? {} : { earlier: all.slice(0, EARLIER_MAX) };
    this.see(key, { ...seen, try: { name, draft: this.cached(key), ...words, ...others } });
  }

  /** The save that has no answer yet, or a new one; null for a draft that stays in this browser. */
  private saveOf(key: string): DraftSave | null {
    const last = this.seen(key)?.try;
    if (last === undefined || isTooLarge(last.draft)) {
      if (isTooLarge(this.cached(key))) return null;
      this.begin(key);
    }
    const { at, try: next } = this.seen(key)!;
    const { name, draft, message } = next!;
    return { key, draft, at, try: name, ...(message === undefined ? {} : { message }) };
  }

  private async saveAll(keys: readonly string[]): Promise<void> {
    const saves: DraftSave[] = [];
    for (const key of keys) {
      const save = this.isEdited(key, this.seen(key)) ? this.saveOf(key) : null;
      if (save === null) this.edited.delete(key);
      else saves.push(save);
    }
    for (let at = 0; at < saves.length; at += DRAFTS_PATCH_MAX_ENTRIES) {
      await this.send(saves.slice(at, at + DRAFTS_PATCH_MAX_ENTRIES));
    }
    if (this.hasEdits) this.saveSoon(0);
  }

  private async send(saves: DraftSave[]): Promise<void> {
    const { browser } = this;
    const refuse = (err: unknown): DraftsPatchResponse => {
      if (!refusedForGood(err)) throw err;
      for (const { key } of saves) this.edited.delete(key);
      return { saved: {} };
    };
    const { saved } = await api.patchDrafts({ browser, saves }).catch(refuse);
    if (this.isStopped) return;
    for (const { key, draft, at, try: name } of saves) {
      const answer = saved[key];
      const last = this.seen(key)?.try;
      const isAwaited = [last, ...(last?.earlier ?? [])].some((one) => one?.name === name);
      if (answer === undefined || !isAwaited) continue;
      // An account behind the state this save began at is an older copy put back: nobody can say
      // where its words and those here began.
      if (at?.chain === answer.state.chain && answer.state.number < at.number) {
        const { was: _was, ...seen } = this.seen(key)!;
        this.see(key, { ...seen, at: null });
      }
      this.take(key, answer.isTaken ? draft : (answer.draft ?? null), answer.state, name);
      const refusals = answer.isTaken ? 0 : (this.refusals.get(key) ?? 0) + 1;
      this.refusals.set(key, refusals);
      if (refusals >= REFUSALS_MAX) this.edited.delete(key);
    }
    noteAccountApplied();
  }

  private keyOf(cacheKey: string, entryId?: string): string {
    const key = accountKeyOf(cacheKey, this.userId)!;
    return entryId === undefined ? key : `${key}:${entryId}`;
  }

  private change(key: string, name: string, now: Partial<Message>): void {
    const { messages, ...seen }: Seen = this.seen(key) ?? { at: null };
    if (messages === undefined) return;
    const next = messages.map((one) => (one.name === name ? { ...one, ...now } : one));
    this.see(key, { ...seen, messages: next });
  }

  /** sync.ts, `messageOut`. */
  messageOut(cacheKey: string, id: string, entryId?: string): string | undefined {
    const { messages = [], of } = this.seen(this.keyOf(cacheKey, entryId)) ?? {};
    return [...messages, ...(of === undefined ? [] : [of])].find((one) => one.id === id)?.text;
  }

  /**
   * A message with the words `message` goes out of the draft cached under `cacheKey`. `saved` is
   * what its request names that draft by, once the account has it, and soon at the latest.
   */
  leave(cacheKey: string, message: string, entryId?: string): Leaving {
    const key = this.keyOf(cacheKey, entryId);
    let id = idIn(key, this.cached(key));
    this.leaving.set(key, id);
    // Named at once, for what comes between: a parked copy, a reload.
    const name = randomHex(16);
    this.begin(key, name, message);
    const { messages: before = [], ...now } = this.seen(key)!;
    const own: Message = { name, text: message, id };
    this.see(key, { ...now, messages: [own, ...before].slice(0, MESSAGES_MAX) });
    let isLate = false;
    const work = async (): Promise<void> => {
      while (this.saving !== null) await this.saving.catch(() => {});
      for (let tries = 0; tries < 3 && !isLate; tries += 1) {
        this.begin(key, name, message);
        const save = isTooLarge(this.cached(key)) ? null : this.saveOf(key);
        if (save === null) return;
        const { saved } = await api.patchDrafts({ browser: this.browser, saves: [save] });
        const answer = saved[key];
        if (answer === undefined || answer.isTaken || isLate || this.isStopped) return;
        this.take(key, answer.draft ?? null, answer.state, name);
        // Joined with what was there, the draft can have another id: the message goes with that.
        id = idIn(key, this.cached(key));
        this.leaving.set(key, id);
        this.change(key, name, { id });
        noteAccountApplied();
      }
      if (!isLate) this.begin(key, name, message);
    };
    const waited = new Promise((resolve) => setTimeout(resolve, SAVE_WAIT_MS));
    const saved = Promise.race([work().catch(() => {}), waited]).then(() => {
      isLate = true;
      return `?${new URLSearchParams({ draft: key, browser: this.browser, try: name })}`;
    });
    return {
      saved,
      postedTo: (to) => {
        this.change(key, name, { to });
      },
      end: ({ isMissing = false } = {}) => {
        // The same save again, whose answer says whether the message went.
        this.leaving.delete(key);
        const cached = this.cached(key);
        if (isMissing && idIn(key, cached) === id) {
          // The account may have it as sent: the words are another draft now, and stay.
          const box = { ...fieldsOf(boxOf(key, cached)), id: randomHex(16) };
          this.cache(key, isParked(key) ? { ...fieldsOf(cached), draft: box } : box);
          noteAccountApplied();
        }
        this.edited.add(key);
        this.saveSoon(0);
      },
    };
  }
}

/** Whether the account takes no draft of this size. */
const isTooLarge = (draft: unknown): boolean =>
  JSON.stringify(draft).length > DRAFT_VALUE_MAX_CHARS;

const isParked = (key: string): boolean => key.startsWith("parked:");
const boxOf = (key: string, draft: unknown): unknown =>
  isParked(key) ? fieldsOf(draft).draft : draft;
const idIn = (key: string, draft: unknown): unknown => fieldsOf(boxOf(key, draft)).id;

/** `draft` without the message, when it is the one that was written in. */
function withoutMessage(key: string, draft: unknown, { id, text }: Message): unknown {
  if (idIn(key, draft) !== id) return draft;
  const own = fieldsOf(boxOf(key, draft));
  const box = { ...own, text: behindMessage(textOf(own), text) };
  const [was, mine] = isParked(key)
    ? [{ draft: { text } }, { ...fieldsOf(draft), draft: box }]
    : [{ text }, box];
  return joinDraft(key, was, null, mine);
}

/** A message on its way out of a draft. */
export interface Leaving {
  /** The query its request names the draft by. */
  saved: Promise<string>;
  postedTo: (to: PostedTo) => void;
  /**
   * Its answer is in, or will not come. `isMissing`: the server accepted it, and ended before it
   * wrote it down.
   */
  end: (found?: { isMissing?: boolean }) => void;
}

/** Whether a refusal says the request itself is wrong, so sending it again cannot help. */
export function refusedForGood(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status >= 400 &&
    err.status < 500 &&
    ![401, 408, 409, 429].includes(err.status)
  );
}
