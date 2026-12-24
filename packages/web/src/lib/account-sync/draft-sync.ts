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
import { DRAFTS_PATCH_MAX_ENTRIES, DRAFT_VALUE_MAX_CHARS } from "@prismshadow/penguin-server/api";
import * as api from "../../api/endpoints";
import { ApiError } from "../../api/client";
import { randomHex } from "../random-id";
import { cacheEntries, noteAccountApplied, rawGet, rawSet } from "./cache";
import { accountKeyOf, draftIn, draftsIn, placeOf, withDraft } from "./drafts";
import { fieldsOf, isSame, joinDraft } from "./join-drafts";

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
  to?: PostedTo;
  /** The ones before it without an answer, the latest first: a message does not wait for them. */
  earlier?: Omit<Try, "earlier">[];
}

/** What this browser knows of the account's draft. */
interface Seen {
  at: DraftAt | null;
  /** How it read in that state; absent when that is not known. */
  was?: unknown;
  try?: Try;
  /** Parked while a message was on its way out of it, by that save. */
  of?: { key: string; try: string };
}

/** A send that never gets its draft saved goes out without. */
const SAVE_WAIT_MS = 2_000;
/** Unanswered saves of a draft that are remembered. */
const EARLIER_MAX = 10;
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
  private readonly leaving = new Map<string, string>();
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
    if (this.leaving.has(key)) return true;
    const { of } = this.seen(key) ?? {};
    return of !== undefined && this.leaving.has(of.key);
  }

  /** The drafts under a cached key, and those that were there. */
  private draftsAt(cacheKey: string): string[] {
    const key = accountKeyOf(cacheKey, this.userId);
    if (key === null) return [];
    const there = draftsIn(key, rawGet(cacheKey));
    if (!key.startsWith("parked:")) return [key];
    return [...new Set([...there, ...this.known(`${key}:`)])];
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

  /** A draft parked while its message is on its way out of New chat: it goes with the message. */
  private copyOf(key: string): Pick<Seen, "of"> {
    const { id } = fieldsOf(fieldsOf(this.cached(key)).draft);
    const from = [...this.leaving].find(([, leavingId]) => leavingId === id)?.[0];
    const name = from === undefined ? undefined : this.seen(from)?.try?.name;
    return from === undefined || name === undefined ? {} : { of: { key: from, try: name } };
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
      const seen = this.seen(key);
      if (seen?.of !== undefined) this.takeCopy(key, seen, states[seen.of.key]);
      if (seen?.try?.to !== undefined && !wasSent(seen, state)) await this.ask(key, seen);
      if (state !== undefined) this.take(key, drafts[key] ?? null, state);
      // The account lets go of a draft with its conversation, or to make room.
      else if (!this.isEdited(key, this.seen(key))) {
        if (this.cached(key) !== null) this.cache(key, null);
        this.see(key, null);
      } else this.edited.add(key);
    }
    noteAccountApplied();
  }

  private takeCopy(key: string, { of, ...seen }: Seen, from: DraftState | undefined): void {
    const wasSent = from?.mine?.try === of!.try && from.mine.isSent === true;
    if (wasSent) this.cache(key, null);
    this.see(key, wasSent ? null : seen);
  }

  /** The account never got the draft of this message; the server it went to can have the message. */
  private async ask(key: string, seen: Seen): Promise<void> {
    const { to, ...last } = seen.try!;
    const answer = await api
      .getSentMessage(to!.sessionId, to!.messageKey, to!.machineId)
      .catch(() => null);
    if (answer === null) return;
    if (!answer.taken) return this.see(key, { ...seen, try: last });
    this.cache(key, this.withoutMessage(key, last), true);
    this.begin(key);
  }

  /** What is cached, without the words of the message that went out by the save `last`. */
  private withoutMessage(key: string, { message = "" }: Try): unknown {
    const sent = key.startsWith("parked:") ? { draft: { text: message } } : { text: message };
    return joinDraft(key, sent, null, this.cached(key));
  }

  /**
   * What the account holds of a draft, `held` in `state`, and what is cached here come together. A
   * save of it can still be on its way to the account: then only its answer tells, or that of an
   * earlier one; `answered` is the name.
   */
  private take(key: string, held: unknown, state: DraftState, answered?: string): void {
    const seen = this.seen(key);
    const { mine: last } = state;
    const tries = seen?.try === undefined ? [] : [seen.try, ...(seen.try.earlier ?? [])];
    const isOver = tries[0]?.name === last?.try || tries[0]?.name === answered;
    if (tries.length > 0 && !isOver && answered === undefined) return void this.edited.add(key);
    // What the account's words began from: the last save of this browser that it took.
    const tookName = last?.after ?? last?.try;
    const took = tries.find(({ name }) => name === tookName);
    const isNext = seen?.at?.chain === state.chain;
    const was = took !== undefined ? took.draft : isNext ? seen!.was : undefined;
    // A message ahead of its save: the account could not take its words out, so they go here.
    const ahead = last?.after === undefined ? undefined : tries.find((t) => t.name === last.try);
    const mine = ahead === undefined ? this.cached(key) : this.withoutMessage(key, ahead);
    // Written over by an earlier version, which knew nothing of what this browser had saved.
    const isBlind = held !== null && state.over !== undefined && state.over === seen?.at?.chain;
    let next = held;
    if (this.isEdited(key, seen) || isBlind) {
      next = isSame(mine, was) && was !== undefined ? held : joinDraft(key, was, held, mine);
      if (isSame(next, held)) next = held;
    }
    const at = { chain: state.chain, number: state.number };
    const earlier = tries.slice(
      1,
      Math.max(
        1,
        tries.findIndex(({ name }) => name === answered),
      ),
    );
    this.see(key, { at, was: held, ...(isOver ? {} : { try: { ...tries[0]!, earlier } }) });
    const isSent = last?.isSent === true && tries.some(({ name }) => name === last.try);
    if (isSent || !isSame(next, this.cached(key))) this.cache(key, next, isSent);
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
    for (const { key, draft, try: name } of saves) {
      const answer = saved[key];
      const last = this.seen(key)?.try;
      const isAwaited = [last, ...(last?.earlier ?? [])].some((one) => one?.name === name);
      if (answer === undefined || !isAwaited) continue;
      this.take(key, answer.isTaken ? draft : (answer.draft ?? null), answer.state, name);
      const refusals = answer.isTaken ? 0 : (this.refusals.get(key) ?? 0) + 1;
      this.refusals.set(key, refusals);
      if (refusals >= REFUSALS_MAX) this.edited.delete(key);
    }
    noteAccountApplied();
  }

  /**
   * A message with the words `message` goes out of the draft cached under `cacheKey`. `saved` is
   * what its request names that draft by, once the account has it, and soon at the latest.
   */
  leave(cacheKey: string, message: string, entryId?: string): Leaving {
    const list = accountKeyOf(cacheKey, this.userId)!;
    const key = entryId === undefined ? list : `${list}:${entryId}`;
    const box = entryId === undefined ? this.cached(key) : fieldsOf(this.cached(key)).draft;
    this.leaving.set(key, String(fieldsOf(box).id));
    // Named at once, for what comes between: a parked copy, a reload.
    const name = randomHex(16);
    this.begin(key, name, message);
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
        const seen = this.seen(key);
        if (seen?.try !== undefined) this.see(key, { ...seen, try: { ...seen.try, to } });
      },
      end: () => {
        // The same save again, whose answer says whether the message went.
        this.leaving.delete(key);
        this.edited.add(key);
        for (const copy of [...this.edited]) {
          const { of, ...seen }: Seen = this.seen(copy) ?? { at: null };
          if (of?.key === key) this.see(copy, seen);
        }
        this.saveSoon(0);
      },
    };
  }
}

/** Whether the account takes no draft of this size. */
const isTooLarge = (draft: unknown): boolean =>
  JSON.stringify(draft).length > DRAFT_VALUE_MAX_CHARS;

const wasSent = ({ try: last }: Seen, state: DraftState | undefined): boolean =>
  last !== undefined && state?.mine?.try === last.name && state.mine.isSent === true;

/** A message on its way out of a draft. */
export interface Leaving {
  /** The query its request names the draft by. */
  saved: Promise<string>;
  postedTo: (to: PostedTo) => void;
  /** Its answer is in, or will not come. */
  end: () => void;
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
