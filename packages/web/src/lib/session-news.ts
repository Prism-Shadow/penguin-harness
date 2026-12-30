import type { SessionInfo } from "@prismshadow/penguin-server/api";

/**
 * Which of two things said about a Session is the newer one. What the app hears (a server's event, a
 * change made here) is numbered as it comes. A Session's row remembers the question it answers, since
 * the server may have read it before anything heard after that question; the sessions store lays
 * that news over it (state/sessions-store.ts), whoever asked and however long they kept the row.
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

/** What only the server's events move: a row that `replace` brings may be behind them. */
export const RUN_FIELDS: ReadonlySet<string> = new Set([
  "status",
  "lastActiveAt",
  "hasTrace",
  "backgroundTasks",
  "pendingApprovalCount",
  "pendingFollowUpCount",
  "unsaved",
] satisfies (keyof SessionInfo)[]);

/** Puts an id last in a set or a map that keeps its `most` newest. */
export function newest(
  ids: Set<string> | Map<string, unknown>,
  id: string,
  most: number,
  value?: unknown,
) {
  ids.delete(id);
  if (ids instanceof Map) ids.set(id, value);
  else ids.add(id);
  if (ids.size > most) ids.delete(ids.keys().next().value!);
}

/** The most Sessions whose news is remembered: an answer is seconds away. */
const NEWS_MAX = 500;

/**
 * What was heard of each Session besides the answers to a list's own questions, field by field and
 * in order: `withNews` lays it over an answer that was read before it.
 */
export function heardOf() {
  const news = new Map<string, { fields: Partial<SessionInfo>; at: Record<string, number> }>();
  const hear = (sessionId: string, fields: Partial<SessionInfo>) => {
    const now = nextNews();
    const known = news.get(sessionId);
    const at = Object.fromEntries(Object.keys(fields).map((name) => [name, now]));
    newest(news, sessionId, NEWS_MAX, {
      fields: { ...known?.fields, ...fields },
      at: { ...known?.at, ...at },
    });
  };
  const withNews = (row: SessionInfo, { asked, sets } = questionOf(row)): SessionInfo => {
    const known = news.get(row.sessionId);
    if (known === undefined) return row;
    const since = Object.entries(known.fields).filter(
      ([name]) => (known.at[name] ?? 0) > asked && !sets.includes(name),
    );
    return since.length === 0 ? row : { ...row, ...Object.fromEntries(since) };
  };
  return { hear, withNews };
}
