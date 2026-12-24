/**
 * Joins two states of one draft that began at the same one (join-text.ts), as the values the
 * account keeps: the words by what each side wrote and took away, everything else by who changed
 * it, this side first.
 *
 * Known and accepted: when both sides write and empty the draft at the same moment, a word that one
 * of them removed can come back. No word that nobody removed is ever lost for it.
 *
 * Two kinds are not joined, and the last save wins as before: the create-organization form and a
 * reply's form answers. Their fields are values, and two halves of a value make none.
 */
import type { DraftKind } from "@prismshadow/penguin-server/api";
import { hasArrived, joinText, withShared, type JoinedText } from "./join-text";
import { bothVersions, hasEnded, shareWrites, versionsOf } from "./versions";

export type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});
const textOf = (box: unknown): string => {
  const { text } = fieldsOf(box);
  return typeof text === "string" ? text : "";
};
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export const kindOf = (accountKey: string): DraftKind =>
  accountKey.slice(0, accountKey.indexOf(":")) as DraftKind;

/** Whether a message is on its way out of this draft: its words are about to leave it. */
export const isSending = (value: unknown): boolean => fieldsOf(value).sending !== undefined;

/** Names that either side added and none took away. */
function joinNames(was: unknown, theirs: unknown, mine: unknown): unknown[] {
  const names = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const before = names(was);
  const kept = (side: unknown[]) => before.filter((name) => side.includes(name));
  const [t, m] = [names(theirs), names(mine)];
  const gone = before.filter((name) => !kept(t).includes(name) || !kept(m).includes(name));
  return [...new Set([...t, ...m])].filter((name) => !gone.includes(name));
}

/**
 * The words of both sides. One that emptied the draft and wrote on has taken all of it away, and
 * not put its new words in the place of the old ones: those would stand beside the other's then.
 */
function joinWords(was: Fields, theirs: Fields, mine: Fields): JoinedText {
  const v = versionsOf(was);
  const [their, my] = [versionsOf(theirs), versionsOf(mine)];
  const join = (from: string, a: string, b: string) =>
    joinText(shareWrites(v, their, my) ? withShared(from, a, b) : from, a, b);
  const [from, a, b] = [textOf(was), textOf(theirs), textOf(mine)];
  const [theyEnded, iEnded] = [hasEnded(v, their), hasEnded(v, my)];
  if (iEnded) return join("", theyEnded ? a : joinText(from, a, "").text, b);
  if (!theyEnded) return join(from, a, b);
  const left = joinText(from, "", b);
  const { text, place } = join("", a, left.text);
  return { text, place: (at) => place(left.place(at)) };
}

/** A message box's draft: one conversation's, New chat's, a channel's, or a parked one's. */
export function joinBox(
  was: Fields,
  theirs: Fields,
  mine: Fields,
): { draft: Fields; place: JoinedText["place"] } {
  const { text, place } = joinWords(was, theirs, mine);
  // Named as it is there by now, for both send it under one name. One that was sent there has no
  // name any more: what is left here is another draft, and the box names it.
  const id = same(theirs.id, was.id) ? mine.id : theirs.id;
  const joined: Fields = id === undefined ? { text } : { id, text };
  const v = bothVersions(versionsOf(theirs), versionsOf(mine));
  if (Object.keys(v).length > 0) joined.v = v;
  // A path names a folder on its machine only: the two are one value.
  const folder = (box: Fields) => [box.workspace, box.machineId];
  const { workspace, machineId } = same(folder(mine), folder(was)) ? theirs : mine;
  if (workspace !== undefined) joined.workspace = workspace;
  if (machineId !== undefined) joined.machineId = machineId;
  for (const name of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    if (["id", "text", "v", "workspace", "machineId"].includes(name)) continue;
    // The mark of an untouched prompt from "Create with AI" goes with the first other word.
    if (name === "aiPrefill" && text !== textOf(mine)) continue;
    const value =
      name === "tookBack" || name === "sentOn"
        ? joinNames(was[name], theirs[name], mine[name])
        : same(mine[name], was[name])
          ? theirs[name]
          : mine[name];
    if (value !== undefined && !(Array.isArray(value) && value.length === 0)) joined[name] = value;
  }
  return { draft: joined, place };
}

/** Whether nothing is left in a box that its draft would keep. */
const isEmpty = (box: Fields): boolean =>
  textOf(box) === "" && Object.keys(box).every((name) => ["id", "text", "v"].includes(name));

interface ParkedEntry extends Fields {
  id: string;
}

/** The parked drafts of a Project, entry by entry. */
function joinParked(was: unknown, theirs: unknown, mine: unknown): ParkedEntry[] {
  const entries = (value: unknown): ParkedEntry[] =>
    (Array.isArray(value) ? value : []).filter(
      (entry): entry is ParkedEntry => isFields(entry) && typeof entry.id === "string",
    );
  const [w, t, m] = [entries(was), entries(theirs), entries(mine)];
  const find = (side: ParkedEntry[], id: string) => side.find((entry) => entry.id === id);
  const ids = [...new Set([...m, ...t].map(({ id }) => id))];
  const joined = ids.flatMap((id) => {
    const [before, their, my] = [find(w, id), find(t, id), find(m, id)];
    if (their === undefined || my === undefined) {
      const left = (their ?? my)!;
      if (before === undefined) return [left];
      // Sent or deleted on the other side; what was written since stays.
      const { draft } = joinBox(fieldsOf(before.draft), {}, fieldsOf(left.draft));
      return textOf(draft).trim() === "" ? [] : [{ ...left, draft }];
    }
    const { draft } = joinBox(fieldsOf(before?.draft), fieldsOf(their.draft), fieldsOf(my.draft));
    return [{ ...their, ...my, draft }];
  });
  return joined.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
}

/** What a draft of `kind` holds now that it was changed there and here; null when it is empty. */
export function joinDrafts(kind: DraftKind, was: unknown, theirs: unknown, mine: unknown): unknown {
  if (kind === "org" || kind === "a2ui") return mine;
  if (kind === "parked") {
    const entries = joinParked(was, theirs, mine);
    return entries.length > 0 ? entries : null;
  }
  const { draft } = joinBox(fieldsOf(was), fieldsOf(theirs), fieldsOf(mine));
  return isEmpty(draft) && kind !== "chat" ? null : draft;
}

/** The words of a draft by the entry they stand in; a box has one. */
const wordsOf = (value: unknown): Map<string, string> =>
  Array.isArray(value)
    ? new Map(value.map((entry) => [String(fieldsOf(entry).id), textOf(fieldsOf(entry).draft)]))
    : new Map([["", textOf(value)]]);

/**
 * Whether the words that `sent` had more than `was` stand in `now`. A save whose answer was lost
 * may have got through all the same; its words are then in both, and must not come twice.
 */
export function wordsArrived(was: unknown, sent: unknown, now: unknown): boolean {
  const [before, there] = [wordsOf(was), wordsOf(now)];
  const changed = [...wordsOf(sent)].filter(([id, text]) => text !== (before.get(id) ?? ""));
  return (
    changed.length > 0 &&
    changed.every(([id, text]) => hasArrived(before.get(id) ?? "", text, there.get(id) ?? ""))
  );
}
