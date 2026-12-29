import { saysTheSame } from "./keep-rows";

/**
 * An answer that is read again and says what the last one said: the object that is held stays, so
 * that nothing is drawn again for it. A conversation that comes back on screen reads about ten
 * answers anew, and each new object would draw the whole page again.
 */
export function keepEqual<T>(held: T, answer: T): T {
  return saysTheSame(held, answer) ? held : answer;
}
