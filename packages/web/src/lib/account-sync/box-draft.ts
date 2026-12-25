/**
 * A message box on screen and the draft cached for it, which the account or another window of this
 * browser can change while this one is typed in.
 *
 * The box remembers how its own draft read when the two were last joined (`was`). A save joins what
 * was changed in the box since to what is cached by now, so it never writes over words that this box
 * has not seen, whether it can show them yet or not: an input method composes, a message is on its
 * way out.
 */
import type { Place } from "@prismshadow/penguin-server/api";
import { fieldsOf, isSame, joinBox, textOf, type Fields } from "./join-drafts";

/** Where a box's draft is cached, as JSON text. Neither throws; a write can fail silently. */
export interface DraftSlot<T> {
  read: () => string | null;
  write: (draft: T) => void;
  /**
   * Whether this browser knows of a draft there, or of one that was. It forgets a draft that goes
   * with its conversation, and nobody took the words out of that one.
   */
  isKnown?: () => boolean;
}

/** Puts a text in the box, whose places move by `place`; false while the box can't take it. */
export type ShowText = (text: string, place: Place) => boolean;

/** What a box takes over from elsewhere. Its chips and options are its own: it shows no others. */
const shared = ({ id, text, tookBack, sentOn }: Fields): Fields => ({ id, text, tookBack, sentOn });

export class BoxDraft<T extends { id?: string; text?: string }> {
  /** Whether the box has yet to be given words from elsewhere. */
  isBehind = false;
  /** Whether the last save is cached: a browser can be full, or keep nothing. */
  isStored = true;

  constructor(
    private readonly slot: DraftSlot<T>,
    /** The draft the box opens with, as it is cached: one that is not there has no id. */
    private was: T,
  ) {}

  /** The box's text as its last save left it: what is cached and differs came from elsewhere. */
  get saved(): string {
    return textOf(this.was as Fields);
  }

  /**
   * Caches `mine`, the box's draft as it is now, together with what was written elsewhere, and
   * gives the box those words. Returns the draft the page holds then, and null while the box can't
   * show it.
   */
  save(mine: T, show: ShowText): T | null {
    const found = this.slot.read();
    const theirs = fieldsOf(JSON.parse(found ?? "null"));
    // With no draft there, this box's options are nobody else's to have changed.
    const was = found === null ? shared(this.was as Fields) : (this.was as Fields);
    // It never got into the cache, or went with its conversation: nobody took its words away there.
    const isMissing = found === null && !(this.isStored && (this.slot.isKnown?.() ?? true));
    const { draft, place } = joinBox(isMissing ? {} : was, theirs, mine as Fields);
    if (!isSame(draft, theirs)) this.slot.write(draft as T);
    const written = fieldsOf(JSON.parse(this.slot.read() ?? "null"));
    this.isStored = textOf(written) === textOf(draft);
    if (!this.isStored) return mine;
    this.isBehind = textOf(draft) !== textOf(mine) && !show(textOf(draft), place);
    // The box goes on from its own words until it has got the others.
    this.was = this.isBehind ? mine : ({ ...mine, ...shared(draft) } as T);
    return this.isBehind ? null : this.was;
  }
}
