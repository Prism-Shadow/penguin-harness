import type { SessionInfo } from "@prismshadow/penguin-server/api";

/**
 * Which of two things said about a Session is the newer one. What the app hears (a server's event, a
 * change made here) is numbered as it comes. A Session's row remembers the question it answers, since
 * the server may have read it before anything heard after that question; the sessions store lays
 * that news over it (state/sessions.tsx), whoever asked and however long they kept the row.
 */
export interface Question {
  /** The number of the last thing heard when it was asked. */
  readonly asked: number;
  /** The fields the question itself sets: its answer is the last word on them. */
  readonly sets: readonly string[];
}

let heard = 0;
const questions = new WeakMap<SessionInfo, Question>();
const MADE_HERE: Question = { asked: Infinity, sets: [] };

/** The number of something heard now. */
export const nextNews = (): number => ++heard;

/** A question that goes out now. */
export const question = (sets: readonly string[] = []): Question => ({ asked: heard, sets });

/** Asks for one Session and notes on its row what it was asked by. */
export async function askedBy<T extends { session: SessionInfo }>(
  asking: Question,
  answer: Promise<T>,
): Promise<T> {
  const got = await answer;
  questions.set(got.session, asking);
  return got;
}

/** What a row answers; one that no such answer brought was made here, and is new. */
export const questionOf = (row: SessionInfo): Question => questions.get(row) ?? MADE_HERE;
