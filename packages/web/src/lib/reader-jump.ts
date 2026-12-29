/**
 * Said on what the app is about to scroll to because the reader asked for it: a hit of the search,
 * an entry of the outline, the card an approval's key is for. The press for it can lie anywhere on
 * the page, so the transcript could not tell the jump from a view that layout has moved, and a
 * reply being written would take the reader back to its end (message-stream.tsx in the session
 * library).
 */
export const READER_JUMP = "penguin:reader-jump";

export function sayReaderJump(to: Element | null | undefined): void {
  to?.dispatchEvent(new Event(READER_JUMP));
}

/**
 * Said on a transcript that keeps its reader's place itself (`data-holds-place`), after the page has
 * been laid out anew: it puts its view there now. By itself it does so as the frame ends, which is too
 * late for the sidebar's fold: that has to know where everything stands, and then draws the text on
 * its way there (web-app/fold-snapshot.ts).
 */
export const HOLD_PLACE = "penguin:hold-place";
