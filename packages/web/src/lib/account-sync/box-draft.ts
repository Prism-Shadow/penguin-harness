/**
 * A message box on screen and the draft stored for it, which another device or another window can
 * change while this one is typed in.
 *
 * The box remembers how its own draft read when the two were last compared. Whatever has changed
 * in it since is applied to what is stored by now, so a save never overwrites words this box has
 * not seen, whether it can show them yet or not: an input method composes, a message is on its
 * way out.
 *
 * Another window can store its text over this box's last one before it has heard of that. The
 * stored draft then says so (versions.ts), and is compared with the box as it was when it last held
 * what the other window had seen: words that one never saw were not taken away.
 *
 * An emptied draft has ended, and the empty box is remembered as such a state: words written after
 * it are compared with nothing, though the old draft may have had the same ones.
 */
import { emptiedOf } from "./cache";
import { fieldsOf, joinBox, type Fields } from "./join-drafts";
import { commonWords, type Place } from "./join-text";
import {
  Writer,
  bothVersions,
  contains,
  endedVersions,
  versionsOf,
  type Versions,
} from "./versions";

/** Where a box's draft is stored, as JSON text. Neither throws; a write can fail silently. */
export interface DraftSlot<T> {
  read: () => string | null;
  /** `anew`: the draft was sent or deleted elsewhere, and this is what the box holds beyond it. */
  write: (draft: T, anew: boolean) => void;
}

/** What a box takes over from elsewhere. Its chips and options are its own: it shows no others. */
const TAKEN = ["id", "text", "tookBack", "sentOn"] as const;

/** Puts a text in the box, whose places move by `place`; false while the box can't take it. */
export type ShowText = (text: string, place: Place) => boolean;

/** Earlier states of a box that another window may still answer. */
const REMEMBERED = 50;

/** A draft as one text, however its fields are ordered, without its versions. */
const contentOf = (draft: object): string =>
  JSON.stringify(
    Object.entries(draft)
      .filter(([name, value]) => name !== "v" && value !== undefined && value !== "")
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

export class BoxDraft<T extends { id?: string; text?: string; v?: Versions }> {
  /** The stored draft when it was last compared. */
  private stored: string | null;
  /** Words from elsewhere are stored that the box has not been given. */
  private owes = false;
  private landed = true;
  /** The box's own draft whenever it was compared, and what was in it: the last one is now. */
  private readonly states: Array<{ seen: T; v: Versions }>;
  private readonly writer = new Writer();

  /** Whether the last save is stored: a browser can be full, or keep nothing. */
  get isStored(): boolean {
    return this.landed;
  }

  /** The box's words when it was last compared: some it holds by now may be stored nowhere yet. */
  get seenText(): string {
    return this.states.at(-1)!.seen.text ?? "";
  }

  /** Whether the box has yet to be given words from elsewhere. */
  get isBehind(): boolean {
    return this.owes;
  }

  constructor(
    private readonly slot: DraftSlot<T>,
    /** The box's own draft as it opens. */
    seen: T,
  ) {
    this.stored = this.read();
    this.states = [{ seen, v: versionsOf(seen) ?? {} }];
  }

  /** The stored draft; one that another window is emptying at this moment is gone already. */
  private read(): string | null {
    const stored = this.slot.read();
    return emptiedOf(stored) === false ? stored : null;
  }

  /** The box's own draft as the one who wrote `theirs` had seen it. */
  private seenBy(theirs: T, versions: Versions | undefined): T {
    const now = this.states.at(-1)!.seen;
    if (versions !== undefined) {
      const then = this.states.findLast(({ v }) => contains(versions, v)) ?? this.states[0]!;
      return { ...then.seen, v: then.v };
    }
    // A page that knows of no versions may have written over words it never saw: what it lacks was
    // not taken away. An empty draft was sent or cleared, and so was one that has another name now.
    const { text = "", id } = theirs;
    if (text === "" || (id !== undefined && now.id !== undefined && id !== now.id)) return now;
    return { ...now, text: commonWords(now.text ?? "", text) };
  }

  /**
   * Stores `mine`, the box's draft as it is now, together with what was written elsewhere, and
   * gives the box those words. Returns the draft the page holds then, and null while its words
   * differ from the stored ones. `gone`: the stored draft was sent or emptied elsewhere, with these
   * versions if known; one that is only missing had no room or lost its conversation, and costs the
   * box nothing. `replaced`: what stood in the store before the account's draft was put there.
   */
  save(
    mine: T,
    show: ShowText,
    gone: Versions | boolean = false,
    replaced?: string | null,
  ): T | null {
    const now = this.states.at(-1)!;
    const stored = this.read();
    const isGone = stored === null && gone !== false;
    const theirs = (stored !== null ? fieldsOf(JSON.parse(stored)) : isGone ? {} : now.seen) as T;
    const isNew = isGone || (stored !== null && stored !== this.stored);
    const named = versionsOf(isGone ? { v: gone } : theirs);
    const { draft, place } = joinBox(
      // The account's draft followed on the very one this box was compared with: it knew that.
      (isNew && replaced !== this.stored ? this.seenBy(theirs, named) : now.seen) as Fields,
      theirs as Fields,
      { ...mine, v: now.v } as Fields,
    );
    const joined = draft as unknown as T;
    const text = joined.text ?? "";
    let v = bothVersions(now.v, named);
    if (isGone) v = endedVersions(v);
    const ended = endedVersions(v);
    // Another window's text without this box's last words is written again with them.
    const isWhole = named !== undefined && contains(named, now.v);
    if (stored === null || (isNew && !isWhole) || contentOf(joined) !== contentOf(theirs)) {
      v = this.writer.next(v);
      this.slot.write({ ...joined, v }, isGone);
    }
    const after = this.read();
    // Not stored, for want of room or because the browser keeps nothing: compared again next time.
    this.landed = (after === null ? "" : ((JSON.parse(after) as T).text ?? "")) === text;
    if (!this.landed) return null;
    if (isGone || stored !== this.stored) this.owes = true;
    this.stored = after;
    const isShown = text === (mine.text ?? "") || (this.owes && show(text, place));
    if (isShown) this.owes = false;
    const taken = Object.fromEntries(TAKEN.map((name) => [name, draft[name]]));
    const seen = isShown ? { ...mine, ...taken } : mine;
    const hasEnded = isGone || (after === null && (now.seen.text ?? "") !== "");
    // One who has seen only that, and none of what this box adds to it, is compared with that.
    if (isNew && !isGone && isShown && named !== undefined)
      this.states.push({ seen: theirs, v: named });
    if (hasEnded) this.states.push({ seen: isShown ? ({} as T) : now.seen, v: ended });
    if (after !== null) this.states.push({ seen, v });
    // The first one stays: whatever this box wrote came after it.
    if (this.states.length > REMEMBERED) this.states.splice(1, 1);
    return isShown ? seen : null;
  }
}
