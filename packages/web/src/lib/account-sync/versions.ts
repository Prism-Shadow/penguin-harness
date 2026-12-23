/**
 * Which writes a stored draft contains: for each page that wrote it, the number of its last write
 * whose words are in there. Two windows of a browser can write the same draft without having seen
 * each other's text; by this a page tells words that were taken away from words that the writer
 * never saw, whatever came first.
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

/** What a text joined from both contains. */
export function bothVersions(a: Versions = {}, b: Versions = {}): Versions {
  const higher = ([page, write]: [string, number]): [string, number] => [
    page,
    Math.max(write, a[page] ?? 0),
  ];
  const others = Object.entries(a).filter(([page]) => !Object.hasOwn(b, page));
  return latest([...others, ...Object.entries(b).map(higher)]);
}

/** Whether a draft with the versions `a` contains everything one with `b` does. */
export function contains(a: Versions, b: Versions): boolean {
  // A full list has forgotten who wrote before the pages it names.
  const isFull = Object.keys(a).length >= PAGES_MAX;
  return Object.entries(b).every(([page, write]) =>
    Object.hasOwn(a, page) ? a[page]! >= write : isFull,
  );
}

/** Whether `a` and `b` hold a write in common that `was` did not. */
export const shareWrites = (was: Versions = {}, a: Versions = {}, b: Versions = {}): boolean =>
  Object.keys(a).some((page) => Math.min(a[page]!, b[page] ?? 0) > (was[page] ?? 0));

/** Whether someone who wrote one of these wrote the other as well. */
export const shareWriters = (a: Versions, b: Versions): boolean =>
  Object.keys(a).some((page) => Object.hasOwn(b, page));

/** One who writes drafts: each box of each page is its own, and a new one for each draft. */
export class Writer {
  private readonly name = randomHex(6);
  private writes = 0;

  /** `versions` with a new write. */
  next(versions: Versions): Versions {
    this.writes += 1;
    const others = Object.entries(versions).filter(([page]) => page !== this.name);
    return latest([...others, [this.name, this.writes]]);
  }
}
