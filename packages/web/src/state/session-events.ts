/**
 * The session list's server-event routing, as a seam (state/sessions.tsx's dispatch, held
 * generically): whatever a feature opens a stream for — the machines aggregate, say — hands its
 * server events here, and the session list routes each as if it had arrived on its own channel:
 * into its rows, then the contributed handlers, exactly as the local entry-server stream's
 * events go. Nothing routes until the list's provider is mounted, so a stream that starts before
 * the list loses nothing that matters — the list rebuilds wholesale on its first read.
 *
 * The seam carries server events only; the wrapper shapes a feature invents for its channel
 * (the machines aggregate's `machine_event`, say) stay with it.
 */
import type { ServerEvent } from "@prismshadow/penguin-server/api";

/** Routes one server event into the session list, `source` the machine it came from (null: this server). */
type SessionEventRouter = (ev: ServerEvent, source: string | null) => void;

let router: SessionEventRouter | null = null;

/** Installs the routing (the session list's provider mounts); null uninstalls it. */
export function setSessionEventRouter(next: SessionEventRouter | null): void {
  router = next;
}

/** Hands one server event to the session list's routing; nothing, while no provider is mounted. */
export function routeSessionEvent(ev: ServerEvent, source: string | null): void {
  router?.(ev, source);
}
