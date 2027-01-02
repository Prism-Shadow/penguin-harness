/**
 * The user's live terminals, as a tiny module-level store. Every shell the user has is in
 * here, each filed under the conversation that opened it (`sessionId`) and the server scope it
 * lives on (`scopeId` from `ScopeNodes`, `null` for this server): a conversation's terminal
 * panel lists exactly its own (`terminalsOf`) — never another conversation's, machine's or
 * Project's.
 */
import type { TerminalInfo } from "./terminal-view";
import { probeSession, ANSWER_TIMEOUT_MS } from "@prismshadow/penguin-web/internal";
import { terminalApiUrl, type TerminalTarget } from "./terminal-http";

/**
 * Shell titles usually open with a `user@host` marker (bash and zsh default title
 * strings). The host says nothing useful in a single-server UI and eats the tab's width,
 * so it is dropped at display time only — the stored title stays untouched.
 */
export function displayTitle(title: string | null | undefined): string {
  return (title ?? "")
    .trim()
    .replace(/^[^@\s]+@[^:\s]+:?\s*/, "")
    .trim();
}

export interface TerminalSource {
  readonly scopeId: number;
  readonly machineId: string;
}

const POLL_MS = 30_000;

/** Raw live list as the servers report it (creation order), each stamped with its `scopeId`. */
let raw: TerminalInfo[] = [];
/** Remote server scopes published from `MachinesResponse.machines` (authoritative `ScopeNodes` IDs). */
let remoteSources: readonly TerminalSource[] = [];
/** Bumped by every local mutation (create, reown, kill) so a predating list does not overwrite it. */
let localChanges = 0;
/** Stable snapshot (same reference until contents change) for useSyncExternalStore. */
let terminals: TerminalInfo[] = [];
let fingerprint = "";
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();
/** Listeners that only hear changes and start no polling of their own (watchTerminals). */
const watchers = new Set<() => void>();
let pollTimer: ReturnType<typeof setInterval> | null = null;
/** True once the server answered 404 for the terminal API (an older runtime). */
let unsupported = false;
/** Whether the last list read heard from every configured source. */
let complete = false;
/** Which scopeIds (`null` = this server) answered the last whole round. */
let heard = new Map<number | null, boolean>();

const pendingKills = new Map<string, { deadline: number; scopeId: number | null }>();

function isPendingKill(id: string): boolean {
  const entry = pendingKills.get(id);
  if (entry === undefined) return false;
  if (Date.now() > entry.deadline) {
    pendingKills.delete(id);
    return false;
  }
  return true;
}

function commit(next: TerminalInfo[]): void {
  raw = next;
  const nextFingerprint = JSON.stringify(next);
  if (nextFingerprint === fingerprint) return;
  terminals = next;
  fingerprint = nextFingerprint;
  notify();
}

function notify(): void {
  for (const listener of [...listeners, ...watchers]) listener();
}

/** Publishes the connected remote machines' authoritative `ScopeNodes` `scopeId`s from `MachinesResponse`. */
export function setTerminalSources(next: readonly TerminalSource[]): void {
  const same =
    next.length === remoteSources.length &&
    next.every(
      (item, index) =>
        item.scopeId === remoteSources[index]?.scopeId &&
        item.machineId === remoteSources[index]?.machineId,
    );
  if (same) return;
  remoteSources = [...next];
  notify();
}

/** Resolves a target (`null` = local, `number` = scopeId, `string` = machineId from session scope) to a scopeId. */
export function terminalScopeOf(target: TerminalTarget): number | null | undefined {
  if (target === null) return null;
  if (typeof target === "number") return target;
  return remoteSources.find((source) => source.machineId === target)?.scopeId;
}

/** Live title update from the attached client's own xterm (OSC parsed locally). */
export function noteTerminalTitle(id: string, title: string): void {
  if (!raw.some((t) => t.id === id && (t.title ?? "") !== title)) return;
  commit(raw.map((t) => (t.id === id ? { ...t, title } : t)));
}

/** Live terminals, ordered by creation time (the server's list order). */
export function liveTerminals(): TerminalInfo[] {
  return terminals;
}

/** A conversation's own live shells on `target`, in creation order. */
export function terminalsOf(sessionId: string, target: TerminalTarget): TerminalInfo[] {
  const scope = terminalScopeOf(target);
  if (scope === undefined) return [];
  return terminals.filter(
    (t) => t.alive && t.sessionId === sessionId && (t.scopeId ?? null) === scope,
  );
}

/** Whether the last list read heard from every source. */
export function terminalListComplete(): boolean {
  return complete;
}

/** Whether the last whole round asked `target` (`null`: this server) and heard back from it. */
export function terminalSourceAnswered(target: TerminalTarget): boolean {
  const scope = terminalScopeOf(target);
  return scope !== undefined && heard.get(scope) === true;
}

/** Whether this server serves the terminal API at all (false on an older runtime). */
export function terminalApiSupported(): boolean {
  return !unsupported;
}

/** Re-reads the list from this server and each remote scopeId; concurrent calls share one round. */
export function refreshTerminals(): Promise<void> {
  if (inflight) return inflight;
  const changesAtStart = localChanges;
  let stale = false;
  inflight = (async () => {
    try {
      const scopes: (number | null)[] = [null, ...remoteSources.map((source) => source.scopeId)];
      const parts = new Map<number | null, { terminals: TerminalInfo[] } | null>();
      const ask = async (scopeId: number | null) => {
        const giveUp = new AbortController();
        const timer = scopeId === null ? null : setTimeout(() => giveUp.abort(), ANSWER_TIMEOUT_MS);
        const res = await fetch(terminalApiUrl("/api/terminals", scopeId), {
          credentials: "same-origin",
          signal: giveUp.signal,
        })
          .catch(() => null)
          .finally(() => {
            if (timer !== null) clearTimeout(timer);
          });
        const part =
          res !== null && res.ok
            ? ((await res.json().catch(() => null)) as { terminals: TerminalInfo[] } | null)
            : null;
        parts.set(scopeId, part);
        return { scopeId, res };
      };

      const here = (await ask(null)).res;
      if (here?.status === 404 && !unsupported) {
        unsupported = true;
        notify();
        return;
      }
      if (here?.status === 401) {
        void probeSession();
        return;
      }
      if (here === null || !here.ok) return;
      unsupported = false;

      const listFrom = (
        out: ReadonlySet<number | null>,
        answeredScopes: ReadonlySet<number | null>,
      ): TerminalInfo[] => {
        const next: TerminalInfo[] = [];
        for (const scopeId of scopes) {
          if (out.has(scopeId)) {
            next.push(...raw.filter((t) => (t.scopeId ?? null) === scopeId));
            continue;
          }
          for (const terminal of parts.get(scopeId)?.terminals ?? []) {
            next.push(scopeId === null ? { ...terminal, scopeId: null } : { ...terminal, scopeId });
          }
        }
        const listed = new Set(next.map((t) => t.id));
        for (const [id, pending] of pendingKills) {
          if (!listed.has(id) && answeredScopes.has(pending.scopeId)) pendingKills.delete(id);
        }
        return next.filter((t) => t.alive && !isPendingKill(t.id));
      };

      const show = (
        out: ReadonlySet<number | null>,
        answeredScopes: ReadonlySet<number | null>,
        answeredAll: boolean,
      ): boolean => {
        stale = localChanges !== changesAtStart;
        if (stale) return false;
        const live = listFrom(out, answeredScopes);
        const flipped = answeredAll !== complete;
        complete = answeredAll;
        commit(live);
        if (flipped) notify();
        return true;
      };

      const remotes = scopes.filter((scopeId): scopeId is number => scopeId !== null);
      if (remotes.length > 0 && !show(new Set(remotes), new Set([null]), false)) return;
      const answers = await Promise.all(remotes.map(ask));
      const whole = answers.every((a) => a.res !== null && a.res.ok);
      const nextHeard = new Map<number | null, boolean>([[null, true]]);
      const answeredScopes = new Set<number | null>([null]);
      for (const a of answers) {
        const ok = a.res !== null && a.res.ok;
        nextHeard.set(a.scopeId, ok);
        if (ok) answeredScopes.add(a.scopeId);
      }
      const prevFingerprint = fingerprint;
      if (!show(new Set(), answeredScopes, whole)) return;
      const before = heard;
      heard = nextHeard;
      const asked = new Set([...before.keys(), ...heard.keys()]);
      const heardChanged = [...asked].some((scopeId) => before.get(scopeId) !== heard.get(scopeId));
      if (heardChanged && fingerprint === prevFingerprint) notify();
    } catch {
      // Network hiccup: the next poll/focus refresh will catch up.
    } finally {
      inflight = null;
    }
  })().then(async () => {
    if (stale) await refreshTerminals();
  });
  return inflight;
}

const onFocus = (): void => void refreshTerminals();

export function watchTerminals(listener: () => void): () => void {
  watchers.add(listener);
  return () => {
    watchers.delete(listener);
  };
}

export function subscribeTerminals(listener: () => void): () => void {
  if (listeners.size === 0) {
    void refreshTerminals();
    pollTimer = setInterval(() => void refreshTerminals(), POLL_MS);
    window.addEventListener("focus", onFocus);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
      window.removeEventListener("focus", onFocus);
    }
  };
}

/** Records a newly created terminal immediately so tabs/counts react before the reconciling poll. */
export function noteTerminalCreated(info: TerminalInfo): void {
  localChanges += 1;
  const scopeId = info.scopeId ?? null;
  const normalized = { ...info, scopeId };
  const index = raw.findIndex((t) => t.id === info.id && (t.scopeId ?? null) === scopeId);
  if (index !== -1) {
    commit(raw.map((t, i) => (i === index ? normalized : t)));
    return;
  }
  commit([...raw, normalized]);
}

/** Updates a terminal's owning conversation in place (PATCH answer in hand). */
export function noteTerminalReowned(id: string, sessionId: string | null): void {
  localChanges += 1;
  commit(raw.map((t) => (t.id === id ? { ...t, sessionId } : t)));
}

/** Kills a terminal optimistically and sends DELETE to its `scopeId` (or explicit target). */
export async function killTerminal(id: string, target?: TerminalTarget): Promise<void> {
  localChanges += 1;
  const listedScope = raw.find((t) => t.id === id)?.scopeId ?? null;
  const resolved = target !== undefined ? target : listedScope;
  const pendingScope =
    typeof resolved === "number" ? resolved : resolved === null ? null : listedScope;
  pendingKills.set(id, { deadline: Date.now() + 10_000, scopeId: pendingScope });
  commit(raw.filter((t) => t.id !== id));
  try {
    await fetch(terminalApiUrl(`/api/terminals/${encodeURIComponent(id)}`, resolved), {
      method: "DELETE",
      credentials: "same-origin",
    });
  } catch {
    // The delayed refreshes below still reconcile with whatever the server thinks.
  }
  for (const delay of [300, 1500]) {
    setTimeout(() => void refreshTerminals(), delay);
  }
}
