/**
 * The messages this server has taken, by the key each was sent under (`messageKey` of a Task, of
 * a steering message, of one to a subagent, and of the Session a first message is to begin). A
 * connection can end after a message was taken and before its answer is out: the page then sends it
 * again, and has to be answered as if that were the first time.
 *
 * A key is the sender's own, and holds across Sessions: a first message sent again comes with a
 * Session of its own. A message that is refused gives its key back. The keys are kept in memory,
 * so a server that has started since knows of a message only while no run has recorded it
 * (SessionManager.holdsMessage); {@link SentMessages.keptMs} says how far back it can speak, and the
 * page asks the transcript about anything older.
 */
import { createHash } from "node:crypto";

/** Far more than anyone sends in a day; the oldest one goes first. */
const MOST = 10_000;

/** The id of a message, by who sent it and its key: the same after a restart, unlike the keys. */
export const messageIdOf = (userId: string, key: string): string =>
  createHash("sha256").update(nameOf(userId, key)).digest("hex").slice(0, 32);

export class SentMessages<Answer extends object> {
  readonly #taken = new Map<string, { at: number; answer: Promise<Answer> }>();
  #since: number;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly most = MOST,
  ) {
    this.#since = now();
  }

  /**
   * Takes a message in, or answers one that came before as it was answered then, while that answer
   * still `holds`.
   */
  async once(
    userId: string,
    key: string | undefined,
    take: () => Promise<Answer>,
    holds: (answer: Answer) => boolean = () => true,
  ): Promise<Answer> {
    if (key === undefined) return take();
    const name = nameOf(userId, key);
    for (let before = this.#taken.get(name); before; before = this.#taken.get(name)) {
      const answer = await before.answer.catch(() => null);
      if (answer !== null && holds(answer)) return answer;
      if (this.#taken.get(name) === before) this.#taken.delete(name);
    }
    const answer = take().catch((err: unknown) => {
      this.#taken.delete(name);
      throw err;
    });
    this.#taken.set(name, { at: this.now(), answer });
    if (this.#taken.size > this.most) {
      const [oldest, { at }] = this.#taken.entries().next().value!;
      this.#taken.delete(oldest);
      this.#since = at;
    }
    return answer;
  }

  /** What a message was answered with, once it is; null when none was taken under this key. */
  async answerTo(userId: string, key: string): Promise<Answer | null> {
    return (await this.#taken.get(nameOf(userId, key))?.answer.catch(() => null)) ?? null;
  }

  /** For how long (ms) every key has been kept. */
  keptMs(): number {
    return this.now() - this.#since;
  }
}

const nameOf = (userId: string, key: string): string => `${userId} ${key}`;
