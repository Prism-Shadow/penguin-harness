/**
 * The chat page's direct lookup of the routed Session: what opens a deep-linked conversation
 * without waiting for the sidebar's list, and what decides that a Session the list does not
 * hold is gone.
 *
 * The page drives it from one effect, which re-runs on every list change. Three things follow
 * from that, and this keeps all three out of the effect's closure:
 *
 * - One lookup per Session is in flight at a time. Re-issuing it on every re-run fired a dozen
 *   identical requests for one deep link.
 * - Whether the list is still loading is read when a lookup SETTLES, not when it left. A lookup
 *   that fails while the list's first load is still running decides nothing (a Session created
 *   a moment ago can be neither listed nor answered for yet): the slot is freed, and the page
 *   asks again once the list settles. But a lookup that left during that load and fails after
 *   it is a verdict; read from the closure that sent it, it was taken for a mid-load failure,
 *   and since nothing re-runs the effect for it, a deep link to a deleted Session stayed on the
 *   skeleton.
 * - An answer about a Session the page has since left is dropped.
 * - A row found while the list is still loading is handed over with that fact: the page shows
 *   it at once, but must not add it to the list until the list has settled (see chat-page.tsx).
 */
export interface RouteProbeHandlers<T> {
  /** The lookup found the routed Session; `listLoading`: the Session list had not settled yet. */
  found(row: T, listLoading: boolean): void;
  /**
   * The lookup settled it after the list had: the Session is not there. `cause` is the lookup's
   * rejection, or null when it answered with a row the page may not show. `listFailed`: there is
   * no list to have settled, because it could not be read.
   */
  gone(cause: unknown, listFailed: boolean): void;
}

export class RouteProbe {
  private inFlight: string | null = null;
  private routed: string | null = null;
  private listLoading = true;
  private listFailed = false;

  /**
   * What the page shows now: the routed Session's probe key (null on none), whether the Session
   * list is still loading, and whether it is loading for want of an answer: a list that could not
   * be read decides nothing, so the lookup's own answer does. Called on every run of the page's
   * effect, before anything else, so a lookup settling later reads the page as it is then.
   */
  track(routeKey: string | null, listLoading: boolean, listFailed = false): void {
    this.routed = routeKey;
    this.listLoading = listLoading;
    this.listFailed = listFailed;
  }

  /**
   * Look up the Session `key` names, unless a lookup for it is already in flight. `lookup`
   * resolves to the row, or to null when the answer is not one the page may show (a Session of
   * another Project); a null or a rejection is a failure.
   */
  run<T>(key: string, lookup: () => Promise<T | null>, on: RouteProbeHandlers<T>): void {
    if (this.inFlight === key) return;
    this.inFlight = key;
    const settle = (row: T | null, cause: unknown) => {
      if (this.inFlight === key) this.inFlight = null;
      if (this.routed !== key) return;
      if (row !== null) on.found(row, this.listLoading);
      else if (!this.listLoading || this.listFailed) on.gone(cause, this.listFailed);
    };
    lookup().then(
      (row) => settle(row, null),
      (err: unknown) => settle(null, err),
    );
  }
}
