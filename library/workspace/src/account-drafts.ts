/**
 * The drafts an account keeps, and who may write over what: two windows, two devices, and a message
 * that leaves its draft.
 *
 * EVERY DRAFT IS IN A STATE: a number the server counts up with each change, in a chain with a
 * random name. A save names the state its page has seen. Is that the current one, it is taken; else
 * nothing changes, and the page gets what is stored, joins its own words to it and saves again. So
 * within a chain each state was written by one who knew the state before, and what stood in an
 * earlier one and is gone was taken away by somebody who had it in front of them.
 *
 * A chain ends when somebody writes without having looked: a page or a server of an earlier version.
 * Nobody can say then what was taken away, and a page keeps both texts.
 *
 * An answer can get lost. A browser has one save of a draft under way at a time, and repeats that
 * one: the state names the last save of each browser that was taken.
 *
 * A MESSAGE LEAVES ITS DRAFT HERE (`sent`), once the server has accepted it: the page that sent it
 * can be gone by then. What stays in the draft is another one, with an id of its own. Did New chat park
 * the draft meanwhile, it leaves the parked one, which has the id still.
 *
 * PARKED DRAFTS have a row each, and none has a say about another. Builds up to 0.2.23 know them as
 * one list in one row. That row is kept as a copy, so that a person who goes back a version finds
 * them there; and when such a build has changed it, its list is taken over. The copy, and what a
 * page of such a version sends (`writeOld`), can go in 0.3.0.
 *
 * A row that can't be read is left alone: it is no draft, and stops nobody.
 */
import { createHash, randomBytes } from "node:crypto";
import type {
  AccountDrafts as AccountDraftsPort,
  DraftRows,
  DraftStateRow,
  DraftTable,
  DraftsChanged,
  UserDraftsStore,
} from "@prismshadow/penguin-library-auth";
import type { DraftAt, DraftSave, DraftSaved, DraftSend, DraftState } from "./drafts.js";
import { joinText, joinUnknown } from "./join-text.js";
import {
  DRAFTS_MAX_COUNT,
  DRAFTS_MAX_TOTAL_CHARS,
  draftOwnerOf,
  isList,
  parseBrowser,
  parseDraftsPatch,
} from "./user-drafts.js";

/** Emptied drafts whose state is remembered, the ones changed last. */
const EMPTIED_MAX = 200;
/** Browsers whose last save a draft remembers, the ones that saved last. */
const BROWSERS_MAX = 20;
/** Messages of a browser that a draft remembers, the ones sent last. */
const MESSAGES_MAX = 5;
/** Parked drafts that a build up to 0.2.23 keeps: it drops the ones behind. */
const OLD_LIST_MAX = 50;

type Fields = Record<string, unknown>;
/** The last save of a browser that was taken, and the messages it sent out of the draft lately. */
interface Try {
  name: string;
  number: number;
  messages?: Message[];
}
/** A message by its save. */
interface Message {
  name: string;
  /** The draft it was written in. */
  id?: unknown;
  /** Its words, until it is accepted; from then on their digest and their number of characters. */
  text?: string;
  words?: string;
  length?: number;
}
type Tries = Record<string, Try>;

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const digest = (text: string): string =>
  text === "" ? "" : createHash("sha256").update(text).digest("base64url").slice(0, 16);
const newName = (): string => randomBytes(8).toString("hex");

/** Undefined for a text that is no JSON. */
function parsed(json: string | null): unknown {
  try {
    return JSON.parse(json ?? "null");
  } catch {
    return undefined;
  }
}

const listOf = (key: string): string => key.slice(0, key.indexOf(":", "parked:".length));
const tableOf = (key: string): DraftTable => (key.startsWith("parked:") ? "parked" : "drafts");
/** The box of a stored value: a parked draft has it beside the time it was parked. */
const boxOf = (key: string, value: unknown): Fields => {
  const box = tableOf(key) === "parked" && isFields(value) ? value.draft : value;
  return isFields(box) ? box : {};
};
const textOf = (key: string, value: unknown): string => {
  const { text } = boxOf(key, value);
  return typeof text === "string" ? text : "";
};
const withBox = (key: string, value: unknown, box: Fields): Fields =>
  tableOf(key) === "parked" && isFields(value) ? { ...value, draft: box } : box;

/** What stays of a draft that a message has left, with the words `text` still in it. */
function restOf(key: string, value: unknown, text: string): unknown {
  const { modelRef, sentOn = [], tookBack = [], ...box } = boxOf(key, value);
  // The words of these have gone along: only the server has still to be told (use-session-draft.ts).
  const ids = [sentOn, tookBack].flatMap((ids) => (Array.isArray(ids) ? ids : []));
  const kept = {
    ...(ids.length > 0 ? { sentOn: ids } : {}),
    // New chat goes on with the model.
    ...(modelRef !== undefined && (text !== "" || key.startsWith("chat:")) ? { modelRef } : {}),
  };
  if (text === "") {
    return tableOf(key) === "parked" || Object.keys(kept).length === 0 ? null : kept;
  }
  // Another draft from here on: the same message, sent again, is a second one (`messageKey`).
  const { skills: _s, steeringSkills: _t, goal: _g, handoffAgentId: _h, ...left } = box;
  const { switchModelRef: _m, ...rest } = left;
  return withBox(key, value, { ...rest, ...kept, id: newName(), text });
}

const triesOf = ({ triesJson }: DraftStateRow): Tries => {
  const tries = parsed(triesJson);
  return isFields(tries) ? (tries as Tries) : {};
};

/** What a browser did: its save, a message on its way, or one that was accepted. */
interface Act {
  browser: string;
  name?: string;
  message?: Message;
  /** What is left of the draft `from` is `to` now. */
  renamed?: { from: unknown; to: unknown };
}

function withAct(row: DraftStateRow | null, number: number, act?: Act): Tries {
  let tries = row === null ? {} : triesOf(row);
  if (act === undefined) return tries;
  const { browser, name, message, renamed } = act;
  if (renamed !== undefined) {
    // Other messages on their way out of it go with what is left.
    const follow = (one: Message) =>
      one.text !== undefined && one.id === renamed.from ? { ...one, id: renamed.to } : one;
    tries = Object.fromEntries(
      Object.entries(tries).map(([who, { messages, ...last }]) => [
        who,
        { ...last, ...(messages === undefined ? {} : { messages: messages.map(follow) }) },
      ]),
    );
  }
  const { [browser]: before = { name: "", number: 0 }, ...others } = tries;
  const { messages = [], ...last } = before;
  const all = message
    ? [message, ...messages.filter((one) => one.name !== message.name)].slice(0, MESSAGES_MAX)
    : messages;
  const next = {
    ...(name === undefined ? last : { name, number }),
    ...(all.length > 0 ? { messages: all } : {}),
  };
  return Object.fromEntries([...Object.entries(others).slice(1 - BROWSERS_MAX), [browser, next]]);
}

/** One draft as it stands, with the state it is in; what another build wrote since is a new chain. */
interface Current {
  value: unknown;
  row: DraftStateRow | null;
}

class AccountDrafts {
  /** The drafts that changed, for the pages that show them. */
  readonly changed = new Map<string, DraftAt>();
  /** The Projects' lists of parked drafts whose copy is no longer right. */
  private readonly lists = new Set<string>();

  constructor(private readonly rows: DraftRows) {}

  private begin(key: string, json: string, over: string | null): DraftStateRow {
    const words = digest(textOf(key, parsed(json)));
    const chain = { chain: newName(), number: 1, mark: digest(json), words, over, triesJson: "{}" };
    this.rows.putState(key, chain);
    return chain;
  }

  current(key: string): Current {
    const json = this.rows.get(tableOf(key), key);
    const value = parsed(json) ?? null;
    const row = this.rows.state(key);
    if (json === null || value === null) {
      if (row === null || row.mark === "") return { value: null, row };
      // Gone without a word: dropped to make room, or by another build.
      this.rows.removeState(key);
      return { value: null, row: null };
    }
    if (row?.mark === digest(json)) return { value, row };
    return { value, row: this.begin(key, json, row?.mark ? row.chain : null) };
  }

  /** Stores `value` as the next state, by a `browser` whose save it was. */
  private put(key: string, value: unknown, { row }: Current, act?: Act): DraftStateRow {
    const json = value === null ? "" : JSON.stringify(value);
    const number = (row?.number ?? 0) + 1;
    const tries = withAct(row, number, act);
    const text = textOf(key, value);
    const next: DraftStateRow = {
      chain: row?.chain ?? newName(),
      number,
      mark: digest(json),
      words: text === "" ? (row?.words ?? "") : digest(text),
      over: row?.over ?? null,
      triesJson: JSON.stringify(tries),
    };
    this.rows.putState(key, next);
    this.store(key, value);
    return next;
  }

  private store(key: string, value: unknown): void {
    if (value === null) this.rows.remove(tableOf(key), key);
    else this.rows.put(tableOf(key), key, draftOwnerOf(key)!, JSON.stringify(value));
    const { chain, number } = this.rows.state(key)!;
    this.changed.set(key, { chain, number });
    if (tableOf(key) === "parked") this.lists.add(listOf(key));
  }

  save({ key, draft, at, try: name, message }: DraftSave, browser: string): DraftSaved {
    const now = this.current(key);
    const { row, value } = now;
    const answer = (row: DraftStateRow, isTaken: boolean): DraftSaved => ({
      isTaken,
      ...(isTaken ? {} : { draft: value }),
      state: stateFor(row, browser),
    });
    const last = row === null ? undefined : triesOf(row)[browser];
    // Taken before, and the answer got lost.
    if (last?.name === name) return answer(row!, last.number === row!.number);
    // Its message went ahead of it, and it must not bring the words after that.
    if (last?.messages?.some((one) => one.name === name && one.text === undefined))
      return answer(row!, false);
    const isKnown = row === null || (at?.chain === row.chain && at.number === row.number);
    if (!isKnown) return answer(row, false);
    const words =
      message === undefined ? {} : { message: { name, text: message, id: boxOf(key, draft).id } };
    const taken = answer(this.put(key, draft, now, { browser, name, ...words }), true);
    if (row === null && tableOf(key) === "parked") this.parkedLate(key, draft);
    return taken;
  }

  /**
   * New chat was asked for on two devices, or its draft was sent on one of them, before they heard
   * of each other: the same draft, by its id, is not parked behind that.
   */
  private parkedLate(key: string, value: unknown): void {
    const { id } = boxOf(key, value);
    const text = textOf(key, value).trim();
    if (id === undefined || text === "") return;
    const list = listOf(key);
    const { row } = this.current(`chat:${draftOwnerOf(key)!.projectId}`);
    const messages = Object.values(row === null ? {} : triesOf(row)).flatMap(
      (one) => one.messages ?? [],
    );
    const sent = messages.find(
      (one) =>
        one.id === id &&
        one.words === digest(text.slice(0, one.length)) &&
        /^(\s|$)/.test(text.slice(one.length)),
    );
    const isParked = this.parked(list).some(
      (one) =>
        one.key !== key &&
        boxOf(one.key, one.value).id === id &&
        textOf(one.key, one.value).trim() === text,
    );
    if (sent === undefined && !isParked) return;
    const left = isParked ? "" : text.slice(sent!.length).trim();
    this.put(key, restOf(key, value, left), this.current(key));
  }

  /**
   * Takes an accepted message out of the draft it was written in, which its page saved before it
   * sent it. What was written into that one since stays. The same message comes again when its
   * answer got lost, and leaves only once.
   */
  sent({ key, browser, try: name }: DraftSend): void {
    const now = this.current(key);
    const { messages = [] } = (now.row === null ? {} : triesOf(now.row))[browser] ?? {};
    const message = messages.find((one) => one.name === name);
    if (message !== undefined && message.text === undefined) return;
    // Another draft can say the same words again, and is none of the message's business.
    const isThere = message !== undefined && message.id === boxOf(key, now.value).id;
    const value = isThere
      ? restOf(key, now.value, joinText(message.text!, textOf(key, now.value), "").text.trim())
      : now.value;
    // The state counts up in any case. Is the save not here yet, the page takes the words out, and
    // what it saved before must not bring them back.
    const { id: to } = boxOf(key, value);
    const renamed = isThere && to !== undefined ? { renamed: { from: message.id, to } } : {};
    const text = message?.text?.trim() ?? "";
    const left = { id: message?.id, words: digest(text), length: text.length };
    const accepted = { name, ...(message === undefined ? {} : left) };
    this.put(key, value, now, { browser, message: accepted, ...renamed });
    if (message !== undefined && !isThere) this.sentParked(key, message);
  }

  /** New chat can have parked the message's draft meanwhile, on another device: it kept its id. */
  private sentParked(from: string, { text, id }: Message): void {
    if (!from.startsWith("chat:") || id === undefined) return;
    const list = `parked:${draftOwnerOf(from)!.projectId}`;
    const row = this.parked(list).find(({ key, value }) => boxOf(key, value).id === id);
    if (row === undefined) return;
    const now = this.current(row.key);
    const left = joinText(text!, textOf(row.key, now.value), "").text.trim();
    this.put(row.key, restOf(row.key, now.value, left), now);
  }

  /** What a page of an earlier version sends: it has not looked, and the last save wins. */
  writeOld(key: string, value: unknown): void {
    if (isList(key)) return this.writeOldList(key, value);
    const { value: stored, row } = this.current(key);
    const json = value === null ? "" : JSON.stringify(value);
    if (value === null ? stored === null : row?.mark === digest(json)) return;
    this.begin(key, json, stored === null ? null : row!.chain);
    this.store(key, value);
  }

  /** Its list can lack drafts parked elsewhere since, so it adds and changes, and removes none. */
  private writeOldList(list: string, value: unknown): void {
    for (const { id, savedAt, draft } of entriesOf(value).read) {
      const key = `${list}:${id}`;
      const now = this.current(key);
      const [text, held] = [textOf(key, { draft }), textOf(key, now.value)];
      // It was sent or deleted since, and this page has not heard of it.
      if (now.value === null && now.row !== null && now.row.words === digest(text)) continue;
      if (now.value === null) this.put(key, { savedAt, draft }, now);
      else if (text !== held) {
        const joined = joinUnknown(held, text).text;
        const box = { ...boxOf(key, now.value), text: joined };
        if (joined !== held) this.put(key, withBox(key, now.value, box), now);
      }
    }
  }

  /** The drafts of the Project's list, and the ones a build up to 0.2.23 wrote into it since. */
  takeOverLists(): void {
    const states = this.rows.states().filter(({ key }) => isList(key));
    const lists = this.rows.list("drafts", "parked:").filter(({ key }) => isList(key));
    for (const list of new Set([...states, ...lists].map(({ key }) => key))) {
      const json = this.rows.get("drafts", list);
      const copied = this.rows.state(list)?.mark ?? null;
      if ((copied ?? "") === digest(json ?? "")) continue;
      const { read, isRead } = entriesOf(parsed(json));
      if (!isRead) continue;
      // It had a whole copy, up to where it cuts the list: what is missing there was deleted there.
      const had = copied === null ? [] : this.parked(list).slice(0, OLD_LIST_MAX);
      for (const { key } of had) {
        if (read.some(({ id }) => `${list}:${id}` === key)) continue;
        this.put(key, null, this.current(key));
      }
      for (const { id, savedAt, draft } of read) {
        const key = `${list}:${id}`;
        const now = this.current(key);
        const value = { savedAt, draft };
        if (JSON.stringify(value) !== JSON.stringify(now.value)) this.put(key, value, now);
      }
      this.copy(list);
    }
  }

  /** The Project's parked drafts, newest first. */
  private parked(list: string): { key: string; value: Fields }[] {
    return this.rows
      .list("parked", `${list}:`)
      .map(({ key, valueJson }) => ({ key, value: parsed(valueJson) }))
      .filter((row): row is { key: string; value: Fields } => isFields(row.value))
      .sort((a, b) => String(b.value.savedAt).localeCompare(String(a.value.savedAt)));
  }

  /** Writes the list that builds up to 0.2.23 read, with what stood in it that can't be read. */
  private copy(list: string): void {
    const { unread } = entriesOf(parsed(this.rows.get("drafts", list)));
    const parked = this.parked(list).map(({ key, value }) => ({
      id: key.slice(list.length + 1),
      ...value,
    }));
    const entries = [...parked, ...unread];
    const json = entries.length === 0 ? "" : JSON.stringify(entries);
    if (json === "") this.rows.remove("drafts", list);
    else this.rows.put("drafts", list, draftOwnerOf(list)!, json);
    const mark = { chain: "copy", number: 0, mark: digest(json), words: "" };
    this.rows.putState(list, { ...mark, over: null, triesJson: "{}" });
  }

  /** Brings the copies up to date, and keeps the account within its bounds. */
  finish(): void {
    // What another version kept in the row of an emptied draft: it is none, and costs none its place.
    for (const { table, key, chars } of this.rows.sizes()) {
      if (chars === 4 && this.rows.get(table, key) === "null") this.rows.remove(table, key);
    }
    const bound = { count: DRAFTS_MAX_COUNT, chars: DRAFTS_MAX_TOTAL_CHARS };
    const own = this.rows.sizes().filter(({ table, key }) => table === "parked" || !isList(key));
    let chars = own.reduce((sum, row) => sum + row.chars, 0);
    let count = own.length;
    for (const { table, key, chars: size } of own) {
      if (count <= bound.count && chars <= bound.chars) break;
      // What a page has just saved must be there when it reads it back.
      if (this.changed.has(key)) continue;
      this.rows.remove(table, key);
      this.rows.removeState(key);
      if (table === "parked") this.lists.add(listOf(key));
      count -= 1;
      chars -= size;
    }
    for (const list of this.lists) this.copy(list);
    const emptied = this.rows.states().filter(({ key, mark }) => mark === "" && !isList(key));
    for (const { key } of emptied.slice(EMPTIED_MAX)) this.rows.removeState(key);
  }
}

/** The entries of a parked list that are drafts, and the others. */
function entriesOf(value: unknown): {
  read: { id: string; savedAt: string; draft: Fields }[];
  unread: unknown[];
  isRead: boolean;
} {
  const entries = Array.isArray(value) ? value : [];
  const isDraft = (entry: unknown): boolean =>
    isFields(entry) && /^draft-[\w-]{1,64}$/.test(String(entry.id)) && isFields(entry.draft);
  return {
    read: entries.filter(isDraft).map(({ id, savedAt, draft }) => ({
      id,
      savedAt: typeof savedAt === "string" ? savedAt : "",
      draft,
    })),
    unread: entries.filter((entry) => !isDraft(entry)),
    isRead: value === null || Array.isArray(value),
  };
}

function mineOf({ name, number, messages = [] }: Try): NonNullable<DraftState["mine"]> {
  const sent = messages.filter(({ text }) => text === undefined).map((one) => one.name);
  return { try: name, number, ...(sent.length > 0 ? { sent } : {}) };
}

function stateFor(row: DraftStateRow, browser: string | null): DraftState {
  const last = browser === null ? undefined : triesOf(row)[browser];
  return {
    chain: row.chain,
    number: row.number,
    ...(last !== undefined ? { mine: mineOf(last) } : {}),
    ...(row.over !== null ? { over: row.over } : {}),
  };
}

/** Every draft of the account; the states also of the ones emptied last, of which none is stored. */
function read(rows: DraftRows, browser: string | null, only?: string) {
  const account = new AccountDrafts(rows);
  account.takeOverLists();
  account.finish();
  const stored = [...rows.list("drafts"), ...rows.list("parked")];
  const drafts: Record<string, unknown> = {};
  const states: Record<string, DraftState> = {};
  for (const key of new Set([...stored, ...rows.states()].map(({ key }) => key))) {
    if (isList(key) || (only !== undefined && key !== only)) continue;
    const { value, row } = account.current(key);
    if (value !== null) drafts[key] = value;
    if (row !== null) states[key] = stateFor(row, browser);
  }
  return { drafts, states };
}

/** The same for a page of an earlier version: a Project's parked drafts as one list. */
function readOld(rows: DraftRows): { drafts: Record<string, unknown> } {
  const { drafts } = read(rows, null);
  const own = Object.entries(drafts).filter(([key]) => tableOf(key) !== "parked");
  const lists = rows
    .list("drafts", "parked:")
    .map(({ key, valueJson }) => [key, parsed(valueJson)] as const)
    .filter(([key, value]) => isList(key) && Array.isArray(value));
  return { drafts: Object.fromEntries([...own, ...lists]) };
}

/** The drafts of the accounts, as the routes ask for them; `announce` tells a user's open pages. */
export function accountDrafts(
  store: UserDraftsStore,
  announce: (userId: string, changed: DraftsChanged) => void,
): AccountDraftsPort & { sent: (userId: string, send: DraftSend) => void } {
  const change = <T>(userId: string, work: (account: AccountDrafts) => T): T => {
    const { result, changed } = store.change(userId, (rows) => {
      const account = new AccountDrafts(rows);
      account.takeOverLists();
      const result = work(account);
      account.finish();
      return { result, changed: account.changed };
    });
    if (changed.size > 0) announce(userId, Object.fromEntries(changed));
    return result;
  };
  return {
    read: (userId, { browser, key }) =>
      store.change(userId, (rows) =>
        browser === undefined ? readOld(rows) : read(rows, parseBrowser(browser), key),
      ),
    patch: (userId, body) => {
      const patch = parseDraftsPatch(body);
      return change(userId, (account) => {
        if ("saves" in patch) {
          const saved = patch.saves.map((save) => [save.key, account.save(save, patch.browser)]);
          return { saved: Object.fromEntries(saved) as Record<string, DraftSaved> };
        }
        for (const { key, value } of patch.old) account.writeOld(key, value);
        return null;
      });
    },
    sent: (userId, send) => change(userId, (account) => account.sent(send)),
  };
}
