import { useEffect, useState } from "react";

import type { useMainSidebarSettledRows } from "./main-sidebar-settled-rows";

/** How long the search waits for the next key before it asks the servers. */
const ASK_DELAY_MS = 160;

/** One answered search. */
export interface AnsweredSearch {
  query: string;
  /** Whom it asked, and which try it was: an answer to another ask says nothing about this one. */
  asked: string;
  /** The servers that did not answer: null for this one, else a machine's id. */
  missing: readonly (string | null)[];
}

/**
 * The answer that settles `query`, or null while it has to be asked for. A whole answer (every
 * server gave one) also settles every query that holds its words: those match a part of the rows
 * it already brought, so typing on asks nothing.
 */
export function searchAnswer(
  answered: AnsweredSearch | null,
  query: string,
  asked: string,
): AnsweredSearch | null {
  if (answered === null || answered.asked !== asked) return null;
  if (answered.query === query) return answered;
  return answered.missing.length === 0 && query.includes(answered.query) ? answered : null;
}

/**
 * The servers' part of the list's search. The loaded rows filter as the person types
 * (filterRows); once the typing pauses, every server is asked for the matching conversations no
 * page has loaded, and the store holds what they answer (searchFor), so those rows join the
 * filtered list as they land. A query that changed, or a machine that came or went, asks again
 * and supersedes the ask before it.
 */
export function useMainSidebarSearch(scope: ReturnType<typeof useMainSidebarSettledRows>) {
  const { searchQuery, currentProjectId, loading, machineIds, searchFor, endSearch } = scope;
  const query = searchQuery.trim().toLowerCase();
  const [attempt, setAttempt] = useState(0);
  const asked = JSON.stringify([currentProjectId, machineIds, attempt]);
  const [answered, setAnswered] = useState<AnsweredSearch | null>(null);
  const open = query !== "";
  // What the search brought in goes when it closes, and its answers with it.
  useEffect(() => {
    if (!open) return;
    return () => {
      endSearch();
      setAnswered(null);
    };
  }, [open, endSearch]);
  const done = searchAnswer(answered, query, asked);
  const settled = done !== null;
  useEffect(() => {
    // The list itself is not in yet: nothing is known of whom to ask.
    if (!open || loading || settled) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      void searchFor(query, stop.signal).then(({ missing }) => {
        if (!stop.signal.aborted) setAnswered({ query, asked, missing });
      });
    }, ASK_DELAY_MS);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [open, loading, settled, query, asked, searchFor]);
  return {
    ...scope,
    /** The servers have not all answered this query yet. */
    searchAsking: open && !settled,
    /** The servers this query got no answer from: null for this one, else a machine's id. */
    searchMissing: done?.missing ?? [],
    retrySearch: () => setAttempt((n) => n + 1),
  };
}
