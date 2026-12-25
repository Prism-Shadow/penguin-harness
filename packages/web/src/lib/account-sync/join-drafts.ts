/**
 * Joins two states of one draft that began at the same one (join-text.ts), as the values the
 * account keeps: the words by what each side wrote and took away, everything else by who changed
 * it, this side first.
 *
 * A DRAFT IS KNOWN BY ITS ID. A message takes the one it was written in along, and so does emptying
 * the box: what is written then has another id, and can say the same words again. It is never
 * compared with the draft before it, or those words would go with that one.
 *
 * Two kinds are not joined, and this side's stays: the create-organization form and a reply's form
 * answers. Their fields are values, and two halves of a value make none.
 */
import {
  behindMessage,
  joinText,
  joinUnknown,
  type JoinedText,
} from "@prismshadow/penguin-server/api";
import { randomHex } from "../random-id";

export type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});
export const textOf = (box: unknown): string => {
  const { text } = fieldsOf(box);
  return typeof text === "string" ? text : "";
};

/** A value as one text, however its fields are ordered; an empty field counts as none. */
const contentOf = (value: unknown): string =>
  JSON.stringify(value ?? null, (_name, field: unknown) =>
    isFields(field)
      ? Object.fromEntries(
          Object.entries(field)
            .filter(([, inner]) => inner !== undefined && inner !== "")
            .sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : field,
  );
export const isSame = (a: unknown, b: unknown): boolean => contentOf(a) === contentOf(b);

/** Names that either side added and none took away. */
function joinNames(was: unknown, theirs: unknown, mine: unknown): unknown[] {
  const names = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const [t, m] = [names(theirs), names(mine)];
  const gone = names(was).filter((name) => !t.includes(name) || !m.includes(name));
  return [...new Set([...t, ...m])].filter((name) => !gone.includes(name));
}

/** Whether the words of the message that `mark` stands for are out of the stored draft already. */
const isGone = (stored: unknown, mark: unknown): boolean => {
  const { sentAt, text } = fieldsOf(stored);
  return text === "" && sentAt === fieldsOf(mark).sentAt;
};

const isAnother = (was: Fields, mine: Fields): boolean =>
  was.id !== undefined && mine.id !== undefined && mine.id !== was.id;

/** The words of a box, by what both sides did since `was`. */
function joinWords(was: Fields | undefined, theirs: Fields, mine: Fields): JoinedText {
  if (was === undefined) return joinUnknown(textOf(theirs), textOf(mine));
  // Its message has gone since: what was typed right behind that is no part of its last word.
  const message = textOf(was.sending);
  // What is left has a name of its own, and can say the message's words again by chance.
  const isOut = theirs.id !== was.id || !textOf(theirs).includes(message);
  if (message !== "" && isOut) {
    const apart = (box: Fields) => ({ ...box, text: behindMessage(textOf(box), message) });
    const { text, place } = joinWords({ ...apart(was), sending: null }, theirs, apart(mine));
    const isMoved = textOf(mine).startsWith(message);
    return { text, place: (at) => place(isMoved && at > message.length ? at + 1 : at) };
  }
  if (!isAnother(was, mine)) return joinText(textOf(was), textOf(theirs), textOf(mine));
  const added = joinText(textOf(was), textOf(theirs), "").text.trim();
  return theirs.id === mine.id
    ? joinUnknown(added, textOf(mine))
    : joinText("", added, textOf(mine));
}

/**
 * A draft is named as it is there by now, for both send it under one name. Is none there any more,
 * what the box began since keeps its id, and what is left of the one that went gets a new one.
 * Words without an id would be compared with a message that has gone.
 */
function idOf(was: Fields, theirs: Fields, mine: Fields, text: string): unknown {
  if (isSame(theirs.id, was.id)) return mine.id;
  if (theirs.id !== undefined || text === "") return theirs.id;
  const isNew = isAnother(was, mine) || textOf(was) === "";
  return (isNew ? mine.id : undefined) ?? randomHex(16);
}

/** A message box's draft. `was` is undefined when nobody can say where the two began. */
export function joinBox(
  was: Fields | undefined,
  theirs: Fields,
  mine: Fields,
): { draft: Fields; place: JoinedText["place"] } {
  const before = was ?? {};
  const { text, place } = joinWords(was, theirs, mine);
  const id = idOf(before, theirs, mine, text);
  const joined: Fields = id === undefined ? { text } : { id, text };
  // A path names a folder on its machine only: the two are one value.
  const folder = (box: Fields) => [box.workspace, box.machineId];
  const { workspace, machineId } = isSame(folder(mine), folder(before)) ? theirs : mine;
  if (workspace !== undefined) joined.workspace = workspace;
  if (machineId !== undefined) joined.machineId = machineId;
  for (const name of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    if (["id", "text", "workspace", "machineId"].includes(name)) continue;
    // The mark of an untouched prompt from "Create with AI" goes with the first other word.
    if (name === "aiPrefill" && text !== textOf(mine)) continue;
    const value =
      name === "tookBack" || name === "sentOn"
        ? joinNames(before[name], theirs[name], mine[name])
        : isSame(mine[name], before[name])
          ? theirs[name]
          : mine[name];
    if (name === "sending" && isGone(theirs.sending, value)) {
      joined.sending = theirs.sending;
      continue;
    }
    if (value !== undefined && !(Array.isArray(value) && value.length === 0)) joined[name] = value;
  }
  return { draft: joined, place };
}

/** Whether nothing is left in a box that its draft would keep. */
const isEmpty = (box: Fields): boolean =>
  textOf(box) === "" && Object.keys(box).every((name) => ["id", "text"].includes(name));

/** What the draft `key` of the account holds now that it was changed there and here; null: nothing. */
export function joinDraft(key: string, was: unknown, theirs: unknown, mine: unknown): unknown {
  if (/^(org|a2ui):/.test(key)) return mine;
  const box = (value: unknown) =>
    key.startsWith("parked:") ? fieldsOf(fieldsOf(value).draft) : fieldsOf(value);
  const { draft } = joinBox(was === undefined ? undefined : box(was), box(theirs), box(mine));
  if (!key.startsWith("parked:")) return isEmpty(draft) ? null : draft;
  return textOf(draft).trim() === "" ? null : { ...fieldsOf(theirs), ...fieldsOf(mine), draft };
}
