/**
 * An answer that is read again and says what the last one said: the object that is held stays, so
 * that nothing is drawn again for it. A conversation that comes back on screen reads about ten
 * answers anew, and each new object would draw the whole page again.
 *
 * For what came from the server as JSON. As text the two are compared faster than by a walk over
 * their fields: under 1 ms for a list of 600 models.
 */
export function keepEqual<T>(held: T, answer: T): T {
  return held === answer || JSON.stringify(held) === JSON.stringify(answer) ? held : answer;
}
