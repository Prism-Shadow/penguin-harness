/**
 * The docks' live terminal views, pooled OUTSIDE the dock components.
 *
 * Each shown terminal renders one TerminalView through a portal into a per-terminal
 * container div that this module owns and never destroys while the terminal is shown.
 * The terminal panel's body adopts the container with a plain appendChild. Because both the
 * React element (keyed by terminal id) and the DOM subtree survive any dock change,
 * moving the terminal panel between docks — or moving a whole dock to the other edge — never
 * remounts xterm and never drops the WebSocket; the dock chrome around it is all that
 * re-renders.
 *
 * Which terminals are on screen is the bodies' to say: a body shows a shell's view
 * (showTerminalView) for as long as it is there itself, so the pool needs to know nothing about
 * docks, tabs or conversations.
 *
 * A view that leaves the screen is kept, parked at the size it had, with its screen, its place in
 * the scrollback and its connection: coming back shows it in the first frame, and output that ran
 * on meanwhile is in it. Only the KEPT_VIEWS that left last are; an older one is let go and
 * attaches again when it is shown, and one whose conversation is archived or deleted goes with it.
 * A shell that ends while its view is parked is not dropped unsaid: the view stays with its last
 * screen, which says so, until it has been looked at.
 *
 * The pool also owns the per-terminal view state (status/info) consumers display.
 */
import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  getSessionReleaseGen,
  onSessionCacheRelease,
} from "@prismshadow/penguin-library-session/web/lib/session-cache-release";
import { TerminalView, probeJson, type TerminalInfo, type TerminalStatus } from "./terminal-view";
import { liveTerminals, noteTerminalTitle, refreshTerminals, wasKilledHere } from "./terminal-list";

export interface TerminalViewState {
  status: TerminalStatus;
  info: TerminalInfo | null;
}

const containers = new Map<string, HTMLDivElement>();
const viewStates = new Map<string, TerminalViewState>();
const stateListeners = new Set<() => void>();

function notifyViewStates(): void {
  for (const listener of [...stateListeners]) listener();
}

export function subscribeTerminalViewStates(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => stateListeners.delete(listener);
}

const IDLE_STATE: TerminalViewState = { status: "connecting", info: null };

/**
 * Listeners for a shown terminal asking to be closed (the terminal.close shortcut inside it,
 * ⌃⌥` / Ctrl+Alt+` by default). A view knows only its own id, while the terminal panel owns
 * the close path — the confirm-then-kill its tab's × runs — so the request is relayed by id to
 * the panel listing that shell.
 */
const closeRequestListeners = new Set<(id: string) => void>();

export function subscribeTerminalCloseRequests(listener: (id: string) => void): () => void {
  closeRequestListeners.add(listener);
  return () => closeRequestListeners.delete(listener);
}

function requestTerminalClose(id: string): void {
  for (const listener of [...closeRequestListeners]) listener(id);
}

export function terminalViewState(id: string | null): TerminalViewState {
  return (id !== null ? viewStates.get(id) : undefined) ?? IDLE_STATE;
}

/** The stable DOM node a pane adopts to display a terminal. */
export function terminalViewContainer(id: string): HTMLDivElement {
  let container = containers.get(id);
  if (!container) {
    container = document.createElement("div");
    container.className = "flex h-full w-full min-h-0 flex-col";
    containers.set(id, container);
  }
  return container;
}

function setViewState(id: string, patch: Partial<TerminalViewState>): void {
  const current = viewStates.get(id) ?? { ...IDLE_STATE };
  viewStates.set(id, { ...current, ...patch });
  notifyViewStates();
}

/**
 * How many shells keep their view after leaving the screen. One costs 2 to 13 MB, by how much of
 * its scrollback is full, and its socket; it draws nothing while it is parked.
 */
export const KEPT_VIEWS = 5;

/** Each view's size as its body last had it: a parked view keeps it, so nothing is laid out anew. */
const sizes = new Map<Element, { width: number; height: number }>();
let sizeObserver: ResizeObserver | null = null;
/** Where views stand off screen: in the document, or their scroll position would be lost. */
let parking: HTMLDivElement | null = null;

/** Moves a view with its scroll position where the browser can; it never leaves the document then. */
function moveInto(place: HTMLElement, container: HTMLElement): void {
  const to = place as HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void };
  if (to.moveBefore && to.isConnected && container.isConnected) to.moveBefore(container, null);
  else place.appendChild(container);
}

function park(container: HTMLElement): void {
  if (!parking) {
    parking = document.createElement("div");
    parking.dataset.terminalParking = "";
    parking.inert = true;
    parking.className = "pointer-events-none invisible fixed top-0 left-0 size-0 overflow-hidden";
  }
  if (!parking.isConnected) document.body.appendChild(parking);
  sizeObserver?.unobserve(container);
  const size = sizes.get(container);
  if (size) {
    container.style.width = `${size.width}px`;
    container.style.height = `${size.height}px`;
  }
  moveInto(parking, container);
}

/** Gives terminal `id` the keyboard; a view still opening takes it by itself. */
export function focusTerminalView(id: string): void {
  terminalViewContainer(id)
    .querySelector<HTMLTextAreaElement>(".xterm-helper-textarea")
    ?.focus({ preventScroll: true });
}

/** Puts terminal `id`'s view into `body` until the returned function is called. */
export function showTerminalView(id: string, body: HTMLElement): () => void {
  const release = claimTerminalView(id);
  const container = terminalViewContainer(id);
  container.style.width = "";
  container.style.height = "";
  moveInto(body, container);
  if (typeof ResizeObserver === "function") {
    sizeObserver ??= new ResizeObserver((entries) => {
      for (const { target, contentRect } of entries)
        if (contentRect.width > 0 && contentRect.height > 0) sizes.set(target, contentRect);
    });
    sizeObserver.observe(container);
  }
  focusTerminalView(id);
  return () => {
    if (container.parentElement === body) park(container);
    release();
  };
}

/** Attach-only ensure: pane logic creates terminals; the pool only ever attaches by id. */
function attachById(id: string) {
  return async (): Promise<TerminalInfo> => {
    const info = await probeJson<TerminalInfo>(`/api/terminals/${encodeURIComponent(id)}`);
    if (!info) throw new Error("Terminal no longer exists.");
    return info;
  };
}

/**
 * The terminals on screen right now, each claimed by the body showing it: a shell behind another
 * tab is not, nor one whose dock is hidden. A count per id, so a body handing over to another in
 * the same commit (the dock moving) keeps the view on screen in between.
 */
const claims = new Map<string, number>();
/** Those that left the screen and are kept, the latest first. */
let kept: string[] = [];
const claimListeners = new Set<() => void>();
interface PooledView {
  id: string;
  shown: boolean;
}
let views: PooledView[] = [];

function publishClaims(): void {
  // In the order they came: a view that changes its place in the list is one React moves.
  const ids = new Set([...claims.keys(), ...kept]);
  const order = new Set([...views.map(({ id }) => id).filter((id) => ids.has(id)), ...ids]);
  views = [...order].map((id) => ({ id, shown: claims.has(id) }));
  for (const listener of [...claimListeners]) listener();
}

/** Lets a parked view go. */
function letGo(id: string): void {
  if (!kept.includes(id)) return;
  kept = kept.filter((other) => other !== id);
  publishClaims();
}

/** The shells that ended while their view was parked, as the list had them last. */
let ended: TerminalInfo[] = [];

/** The ended shells still to be looked at; subscribeTerminalViewStates tells of a change. */
export function endedTerminals(): TerminalInfo[] {
  return ended;
}

/** An ended shell has been looked at, or closed: its view goes with it. */
export function dismissEndedTerminal(id: string): void {
  if (!ended.some((shell) => shell.id === id)) return;
  ended = ended.filter((shell) => shell.id !== id);
  letGo(id);
  notifyViewStates();
}

/** What is known of a shell, from the list or, once it has left that, from its view. */
const shellOf = (id: string): TerminalInfo | null =>
  liveTerminals().find((other) => other.id === id) ?? terminalViewState(id).info;

/** The conversation a shell is filed under. */
const sessionOf = (id: string): string | null => shellOf(id)?.sessionId ?? null;

/** A conversation was archived or deleted: nobody comes back to its views. */
onSessionCacheRelease((session) => {
  ended = ended.filter((shell) => shell.sessionId !== session);
  for (const id of kept) if (sessionOf(id) === session) letGo(id);
});

function noteExit(id: string): void {
  const shell = shellOf(id);
  if (kept.includes(id) && shell !== null && !wasKilledHere(id)) ended = [...ended, shell];
  else letGo(id);
  setViewState(id, { status: "exited" });
  void refreshTerminals();
}

/** A body shows terminal `id`; the returned function releases the claim. */
function claimTerminalView(id: string): () => void {
  const released = getSessionReleaseGen(sessionOf(id));
  claims.set(id, (claims.get(id) ?? 0) + 1);
  if (claims.get(id) === 1) {
    kept = kept.filter((other) => other !== id);
    publishClaims();
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const left = (claims.get(id) ?? 1) - 1;
    if (left > 0) claims.set(id, left);
    else {
      claims.delete(id);
      const { status } = terminalViewState(id);
      const lookedAt = ended.some((shell) => shell.id === id);
      const lives = status !== "exited" && status !== "error" && !wasKilledHere(id);
      const gone = getSessionReleaseGen(sessionOf(id)) !== released;
      if ((lookedAt || lives) && !gone) kept = [id, ...kept];
      publishClaims();
      // Not at once: the body that takes over from this one claims its view only after this.
      setTimeout(() => {
        if (lookedAt && !claims.has(id)) dismissEndedTerminal(id);
        for (const oldest of kept.slice(KEPT_VIEWS)) letGo(oldest);
      });
    }
  };
}

function subscribeClaims(listener: () => void): () => void {
  claimListeners.add(listener);
  return () => claimListeners.delete(listener);
}

function pooledViews(): PooledView[] {
  return views;
}

export function TerminalDockRuntime() {
  const pooled = useSyncExternalStore(subscribeClaims, pooledViews);

  // (The terminal toggle is a module-scope command handler in dock-terminal.ts — binding it
  // in an effect here left a post-paint window where the shortcut was dead.)

  // Containers and view state of terminals that are neither shown nor kept can go; one shown
  // again later attaches anew (server-side restore) with a fresh container.
  useEffect(() => {
    for (const [id, container] of [...containers]) {
      if (!pooled.some((view) => view.id === id)) {
        container.remove();
        sizeObserver?.unobserve(container);
        sizes.delete(container);
        containers.delete(id);
        viewStates.delete(id);
        dismissEndedTerminal(id);
      }
    }
    notifyViewStates();
  }, [pooled]);
  // What is kept is kept for the person signed in: it goes with the app shell.
  useEffect(
    () => () => {
      kept = [];
      ended = [];
      publishClaims();
    },
    [],
  );

  return (
    <>
      {pooled.map(({ id, shown }) =>
        createPortal(
          <TerminalView
            key={id}
            shown={shown}
            ensure={attachById(id)}
            onStatus={(status) => {
              if (status === "exited") return noteExit(id);
              setViewState(id, { status });
              if (status === "error") letGo(id);
            }}
            onInfo={(info) => {
              setViewState(id, { info });
              void refreshTerminals();
            }}
            onTitle={(title) => noteTerminalTitle(id, title)}
            onCloseRequest={() => requestTerminalClose(id)}
            className="min-h-0 flex-1 overflow-hidden"
          />,
          terminalViewContainer(id),
          id,
        ),
      )}
    </>
  );
}
