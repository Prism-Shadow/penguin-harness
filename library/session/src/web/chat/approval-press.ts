/**
 * One press of an approval's button answers one question.
 *
 * The server can ask about the same call again the moment it is allowed (its path leads elsewhere
 * by then), and the new card stands where the old one stood. The second press of a double click
 * would answer it unread, so a call takes no other answer while one is on its way, nor as long
 * after it as a double click takes.
 */
const DOUBLE_CLICK_MS = 500;

/** The calls that take no other answer now. */
const held = new Set<string>();

/** Runs `send`, the answer to `call`, unless one was sent for that call a moment ago. */
export async function answerOnce(call: string, send: () => Promise<void>): Promise<void> {
  if (held.has(call)) return;
  held.add(call);
  try {
    await send();
  } finally {
    setTimeout(() => held.delete(call), DOUBLE_CLICK_MS);
  }
}
