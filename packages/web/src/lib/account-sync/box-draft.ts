/**
 * A message box on screen and the draft stored for it, which another device or another window can
 * change while this one is typed in.
 *
 * The box remembers how its own draft read when the two were last compared. Whatever has changed
 * in it since is applied to what is stored by now, so a save never overwrites words this box has
 * not seen, whether it can show them yet or not: an input method composes, a message is on its
 * way out, or their insertion was undone here.
 */
import { EMPTIED } from "./cache";
import { fieldsOf, joinBox } from "./join-drafts";
import type { Place } from "./join-text";

/** Where a box's draft is stored, as JSON text. Neither throws; a write can fail silently. */
export interface DraftSlot<T> {
  read: () => string | null;
  write: (draft: T) => void;
}

/** What a box takes over from elsewhere. Its chips and options are its own: it shows no others. */
const TAKEN = ["id", "text", "tookBack", "sentOn"] as const;

/** Puts a text in the box, whose places move by `place`; false while the box can't take it. */
export type ShowText = (text: string, place: Place) => boolean;

export class BoxDraft<T extends { text?: string }> {
  /** The stored draft when it was last compared. */
  private stored: string | null;
  /** Words from elsewhere are stored that the box has not been given. */
  private owes = false;

  private landed = true;

  /** Whether the last save is stored: a browser can be full, or keep nothing. */
  get isStored(): boolean {
    return this.landed;
  }

  /** Whether the box has yet to be given words from elsewhere. */
  get isBehind(): boolean {
    return this.owes;
  }

  constructor(
    private readonly slot: DraftSlot<T>,
    /** The box's own draft when it was last compared. */
    private seen: T,
  ) {
    this.stored = this.read();
  }

  /** The stored draft; one that another window is emptying at this moment is gone already. */
  private read(): string | null {
    const stored = this.slot.read();
    return stored === EMPTIED ? null : stored;
  }

  /**
   * Stores `mine`, the box's draft as it is now, together with what was written elsewhere, and
   * gives the box those words. Returns the draft the page holds then, and null while its words
   * differ from the stored ones. `gone`: the stored draft was sent or emptied elsewhere; one that is only
   * missing had no room or lost its conversation, and costs the box nothing.
   */
  save(mine: T, show: ShowText, gone = false): T | null {
    const stored = this.read();
    const theirs = stored !== null ? fieldsOf(JSON.parse(stored)) : gone ? {} : this.seen;
    const { draft, place } = joinBox(
      this.seen as Record<string, unknown>,
      theirs as Record<string, unknown>,
      mine as Record<string, unknown>,
    );
    const joined = draft as unknown as T;
    const text = joined.text ?? "";
    if (stored === null || JSON.stringify(joined) !== stored) this.slot.write(joined);
    const now = this.read();
    // Not stored, for want of room or because the browser keeps nothing: compared again next time.
    this.landed = (now === null ? "" : (JSON.parse(now) as T).text) === text;
    if (!this.landed) return null;
    if (gone || stored !== this.stored) this.owes = true;
    this.stored = now;
    this.seen = mine;
    if (text !== (mine.text ?? "") && !(this.owes && show(text, place))) return null;
    this.owes = false;
    const taken = Object.fromEntries(TAKEN.map((name) => [name, draft[name]]));
    this.seen = { ...mine, ...taken };
    return this.seen;
  }

  /**
   * The person undid the insertion of words from elsewhere: the box reads `text`, as before. They
   * stay stored, for the other device's box still has them.
   */
  undone(text: string): void {
    this.seen = { ...this.seen, text };
    this.owes = false;
  }
}
