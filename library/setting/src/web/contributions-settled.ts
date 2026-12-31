/**
 * Whether the contributed pages are known: the server's running list (or the last one seen) is in,
 * or it has been long enough that an answer without one (an older server) is not coming. Until
 * then a page only a contribution brings is not known to be missing, so its address waits rather
 * than falling back to another page.
 */
import { useEffect, useState } from "react";
import { runningModulesKnown } from "@prismshadow/penguin-web/internal";

/** How long an address only a contribution can place waits for the running list. */
const CONTRIBUTIONS_WAIT_MS = 4000;

export function useContributionsSettled(): boolean {
  const [waited, setWaited] = useState(false);
  const known = runningModulesKnown();
  useEffect(() => {
    if (known) return;
    const timer = window.setTimeout(() => setWaited(true), CONTRIBUTIONS_WAIT_MS);
    return () => clearTimeout(timer);
  }, [known]);
  return known || waited;
}
