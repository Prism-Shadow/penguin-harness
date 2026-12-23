/**
 * Which writes a stored draft contains: for each page that wrote it, the number of its last write
 * whose words are in there. Two windows of a browser can write the same draft without having seen
 * each other's text; by this a page tells words that were taken away from words that the writer
 * never saw, whatever came first.
 *
 * A write counts below zero once its draft was emptied. What is written next is another draft, by
 * new writers, and says so with the ended writes it still names: the same words typed again are
 * new ones, while a writer who hasn't heard of the end still counts the old writes above zero.
 */
import { randomHex } from "../random-id";

export type Versions = Readonly<Record<string, number>>;

/** Pages a draft remembers: the ones that wrote it last. */
const PAGES_MAX = 8;

/** The versions named in a stored draft; undefined for one of a page that knows of none. */
export function versionsOf(draft: unknown): Versions | undefined {
  if (typeof draft !== "object" || draft === null) return undefined;
  const { v } = draft as { v?: unknown };
  if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined;
  return Object.fromEntries(
    Object.entries(v).filter((entry): entry is [string, number] => typeof entry[1] === "number"),
  );
}

const latest = (entries: [string, number][]): Versions =>
  Object.fromEntries(entries.slice(-PAGES_MAX));

/** What a text joined from both contains: ended for one of them is ended. */
export function bothVersions(a: Versions = {}, b: Versions = {}): Versions {
  const higher = ([page, write]: [string, number]): [string, number] => {
    const other = a[page] ?? 0;
    const last = Math.max(Math.abs(write), Math.abs(other));
    return [page, write < 0 || other < 0 ? -last : last];
  };
  const others = Object.entries(a).filter(([page]) => !Object.hasOwn(b, page));
  return latest([...others, ...Object.entries(b).map(higher)]);
}

/** `versions` once their draft was emptied. */
export const endedVersions = (versions: Versions): Versions =>
  Object.fromEntries(Object.entries(versions).map(([page, write]) => [page, -Math.abs(write)]));

/**
 * Whether the writer of a draft with the versions `a` knew everything one with `b` holds. An end
 * is known to everyone but those who go on with what has ended.
 */
export function contains(a: Versions, b: Versions): boolean {
  // A full list has forgotten who wrote before the pages it names.
  const isFull = Object.keys(a).length >= PAGES_MAX;
  return Object.entries(b).every(([page, write]) => {
    const known = a[page];
    if (write < 0) return known === undefined || known < 0;
    return known === undefined ? isFull : Math.abs(known) >= write;
  });
}

/** Whether `a` and `b` hold a write in common that `was` did not. */
export const shareWrites = (was: Versions = {}, a: Versions = {}, b: Versions = {}): boolean =>
  Object.keys(a).some((page) => Math.min(a[page]!, b[page] ?? 0) > Math.abs(was[page] ?? 0));

/** One who writes drafts: each box of each page is its own, and a new one for each draft. */
export class Writer {
  private name = randomHex(6);
  private writes = 0;

  /** `versions` with a new write; by a new name when what this one wrote has ended. */
  next(versions: Versions): Versions {
    if (versions[this.name]! < 0) {
      this.name = randomHex(6);
      this.writes = 0;
    }
    this.writes += 1;
    const others = Object.entries(versions).filter(([page]) => page !== this.name);
    return latest([...others, [this.name, this.writes]]);
  }
}
