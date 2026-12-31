/**
 * What waits behind an entry that leads to it (a nav row, an app's card, the phone's menu button):
 * the sentence that names it, and how many things that is. The entry shows the count, with its word
 * where there is room for one (components/ui/corner-count.tsx, `S.todo.countUpdates` /
 * `countWaiting`); its hint and accessible name carry the sentence. A count is the mark because it
 * says something by itself: a dot would only say it by its colour.
 */
import { S } from "./strings";

export interface NavNote {
  /** The sentence for a hint and an accessible name. */
  text: string;
  /** How many things wait. */
  count: number;
  /** Everything counted is an update; otherwise some of it only waits to be looked at. */
  updates: boolean;
}

/** What one entry covering several notes says: their sentences and counts together; null for none. */
export function joinedNote(notes: Iterable<NavNote>): NavNote | null {
  const parts = [...notes];
  if (parts.length === 0) return null;
  return {
    text: S.todo.joined(parts.map((note) => note.text)),
    count: parts.reduce((sum, note) => sum + note.count, 0),
    updates: parts.every((note) => note.updates),
  };
}

/** The count with its word: "3 updates", "4 waiting". */
export function noteLabel(note: NavNote): string {
  return note.updates ? S.todo.countUpdates(note.count) : S.todo.countWaiting(note.count);
}
