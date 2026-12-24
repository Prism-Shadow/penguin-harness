/**
 * Which writes a stored draft contains: for each page that wrote it, the number of its last write
 * whose words are in there. Two windows of a browser can write the same draft without having seen
 * each other's text; by this a page tells words that were taken away from words that the writer
 * never saw, whatever came first.
 *
 * A draft ends when it is emptied. What is written next is another one, by new writers, and names
 * the ended writes below zero: the same words typed again are new ones, while a writer who hasn't
 * heard of the end still counts them above zero. Ended writes have a room of their own. However
 * many there are, they take none from the draft's own, and say nothing of a write they don't name.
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

type Writes = [page: string, write: number][];

/** The writes of the draft itself, and of the ones that ended before it. */
const liveOf = (versions: Versions): Writes => Object.entries(versions).filter(([, w]) => w >= 0);
const endedOf = (versions: Versions): Writes => Object.entries(versions).filter(([, w]) => w < 0);

const versionsWith = (ended: Writes, live: Writes): Versions =>
  Object.fromEntries([...ended.slice(-PAGES_MAX), ...live.slice(-PAGES_MAX)]);

/** What a text joined from both contains: ended for one of them is ended. */
export function bothVersions(a: Versions = {}, b: Versions = {}): Versions {
  const ended = new Map([...endedOf(a), ...endedOf(b)]);
  const live = new Map<string, number>();
  for (const [page, write] of [...liveOf(a), ...liveOf(b)]) {
    if (ended.has(page)) continue;
    const last = Math.max(write, live.get(page) ?? 0);
    // The ones that wrote last stand last.
    live.delete(page);
    live.set(page, last);
  }
  return versionsWith([...ended], [...live]);
}

/** `versions` once their draft was emptied. */
export const endedVersions = (versions: Versions): Versions =>
  versionsWith(
    [
      ...endedOf(versions),
      ...liveOf(versions).map(([page, write]): Writes[number] => [page, -Math.max(write, 1)]),
    ],
    [],
  );

/**
 * Whether the writer of a draft with the versions `a` knew everything one with `b` holds, and of
 * its end. Everyone knows of an end but those who go on with what has ended.
 */
export function contains(a: Versions, b: Versions): boolean {
  if (endedOf(b).some(([page]) => a[page]! >= 0)) return false;
  const live = liveOf(b);
  // A full list has forgotten who wrote before the pages it names, but not who wrote last.
  const isFull = liveOf(a).length >= PAGES_MAX;
  return live.every(([page, write], at) =>
    Object.hasOwn(a, page) ? Math.abs(a[page]!) >= write : isFull && at < live.length - 1,
  );
}

/** Whether all that is in a draft with the versions `was` has been emptied by the time of `now`. */
export const hasEnded = (was: Versions = {}, now: Versions = {}): boolean => {
  const live = liveOf(was);
  return live.length > 0 && live.every(([page, write]) => now[page]! < 0 && now[page]! <= -write);
};

/** Whether `a` and `b` hold a write in common that `was` did not. */
export const shareWrites = (was: Versions = {}, a: Versions = {}, b: Versions = {}): boolean =>
  liveOf(a).some(([page, write]) => Math.min(write, b[page] ?? 0) > Math.abs(was[page] ?? 0));

/** With a letter first: an object lists names that are whole numbers before all others. */
const newName = (): string => `w${randomHex(6)}`;

/** One who writes drafts: each box of each page is its own, and a new one for each draft. */
export class Writer {
  private name = newName();
  private writes = 0;

  /** `versions` with a new write; by a new name when what this one wrote is no part of them. */
  next(versions: Versions): Versions {
    if (this.writes > 0 && !(versions[this.name]! > 0)) {
      this.name = newName();
      this.writes = 0;
    }
    this.writes += 1;
    const others = liveOf(versions).filter(([page]) => page !== this.name);
    return versionsWith(endedOf(versions), [...others, [this.name, this.writes]]);
  }
}
