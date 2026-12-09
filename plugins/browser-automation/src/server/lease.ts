/**
 * Turn leases: an agent's hold on the browser for one turn of its Session.
 *
 * A Session's first browser action of a turn starts its lease, and each action after renews it.
 * It ends when the turn ends or the Session stops (`running` answers false), or after `idleMs`
 * without an action — never while an action is under way, and never while the user holds control:
 * a user who took control keeps it until they hand it back or the turn ends. It covers every tab
 * the Session acted in during the turn, and pins the one it acted in last, so the user bringing
 * another tab to the front in the panel does not move the agent's `active` tab.
 *
 * A machine's Session runs on the machine, not here: its lease (`remote`) is renewed by the
 * machine's activity and ended by the machine's word, or by the idle time when that never comes.
 *
 * This module only keeps the books and says what changed; the runtime decides what a change does
 * (backend-runtime.ts: the input gate, the windows, the extension, the machines).
 */
import type { BuiltinBrowserControl, BuiltinBrowserLease } from "@prismshadow/penguin-server/api";
import { HttpError } from "@prismshadow/penguin-server/plugin";

/**
 * What a Session's browser command answers while the user holds control of its lease: the turn
 * goes on, and the agent says what it needs and waits rather than retrying.
 */
export function userInControlError(): HttpError {
  return new HttpError(
    409,
    "user_in_control",
    "The user took control of the browser. Say in the conversation what you need them to do there, then wait: do not retry; check penguin browser status now and then, or end your reply asking them to hand control back to you.",
  );
}

/** Without an action for this long, a lease the agent holds ends. */
export const DEFAULT_LEASE_IDLE_MS = 30_000;
/** How often the leases are checked against their Sessions' turns and the idle time. */
export const DEFAULT_LEASE_POLL_MS = 1_000;

interface Lease {
  sessionId: string;
  tabs: Set<number>;
  pinned: number | null;
  renewedAt: number;
  control: BuiltinBrowserControl;
  allowWhileDriving: boolean;
  /** Actions of the Session under way. */
  inflight: number;
  /** A machine's Session: its turn is not this server's to watch. */
  remote: boolean;
}

export interface TurnLeasesDeps {
  now(): number;
  idleMs?: number;
  pollMs?: number;
  /**
   * Whether the Session's turn is still running on this server. False ends its lease; undefined
   * (no such answer here) leaves the lease to its idle time.
   */
  running?(sessionId: string): boolean | undefined;
  /** The setting of the user the Session acts for ("Let me use the browser while the Agent drives"). */
  allowWhileDriving(sessionId: string): boolean;
  /** A lease started or changed (`lease`), or ended (null); `tabs` are those it covered before. */
  changed(sessionId: string, lease: BuiltinBrowserLease | null, before: readonly number[]): void;
}

export class TurnLeases {
  private readonly leases = new Map<string, Lease>();
  private readonly idleMs: number;
  private readonly pollMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: TurnLeasesDeps) {
    this.idleMs = deps.idleMs ?? DEFAULT_LEASE_IDLE_MS;
    this.pollMs = deps.pollMs ?? DEFAULT_LEASE_POLL_MS;
  }

  /** The Session's lease, or undefined. */
  get(sessionId: string): BuiltinBrowserLease | undefined {
    const lease = this.leases.get(sessionId);
    return lease === undefined ? undefined : view(lease);
  }

  /** The leases, or the Session's alone. */
  list(sessionId?: string): BuiltinBrowserLease[] {
    const all = [...this.leases.values()];
    return (sessionId === undefined ? all : all.filter((l) => l.sessionId === sessionId)).map(
      view,
    );
  }

  /** The tab the Session's lease pins, or null. */
  pinned(sessionId: string): number | null {
    return this.leases.get(sessionId)?.pinned ?? null;
  }

  /** The lease that covers a tab, or undefined. */
  ofTab(tabId: number): BuiltinBrowserLease | undefined {
    for (const lease of this.leases.values()) if (lease.tabs.has(tabId)) return view(lease);
    return undefined;
  }

  /** Whether the user's input to a tab is to be blocked: an agent holds it, with the setting off. */
  blocks(tabId: number): boolean {
    for (const lease of this.leases.values()) {
      if (lease.tabs.has(tabId) && lease.control === "agent" && !lease.allowWhileDriving) {
        return true;
      }
    }
    return false;
  }

  /**
   * An action of the Session in a tab starts: the lease starts (or is renewed), covers the tab
   * and pins it, and does not run out until `finish`.
   */
  begin(sessionId: string, tabId: number, remote = false): BuiltinBrowserLease {
    const lease = this.touchLease(sessionId, tabId, remote);
    lease.inflight += 1;
    return view(lease);
  }

  /** The action `begin` announced ended: the idle time counts from now. */
  finish(sessionId: string): void {
    const lease = this.leases.get(sessionId);
    if (lease === undefined) return;
    lease.inflight = Math.max(0, lease.inflight - 1);
    lease.renewedAt = this.deps.now();
  }

  /** The Session opened or switched to a tab, or a machine's agent acted in it (`remote`). */
  touch(sessionId: string, tabId: number, remote = false): BuiltinBrowserLease {
    return view(this.touchLease(sessionId, tabId, remote));
  }

  /** Who operates the Session's pages now. Answers the lease as it stands, or undefined without one. */
  setControl(sessionId: string, control: BuiltinBrowserControl): BuiltinBrowserLease | undefined {
    const lease = this.leases.get(sessionId);
    if (lease === undefined) return undefined;
    if (lease.control !== control) {
      lease.control = control;
      // Handing back starts the idle time afresh: the agent may be waiting for its next turn step.
      lease.renewedAt = this.deps.now();
      this.tell(lease, [...lease.tabs]);
    }
    return view(lease);
  }

  /** The users' settings may have changed: each lease takes its Session's again. */
  refreshSettings(): void {
    for (const lease of this.leases.values()) {
      const allow = this.deps.allowWhileDriving(lease.sessionId);
      if (allow === lease.allowWhileDriving) continue;
      lease.allowWhileDriving = allow;
      this.tell(lease, [...lease.tabs]);
    }
  }

  /** Ends the Session's lease; `before` are the tabs it covered, when not those it has now. */
  end(sessionId: string, before?: readonly number[]): void {
    const lease = this.leases.get(sessionId);
    if (lease === undefined) return;
    this.leases.delete(sessionId);
    this.deps.changed(sessionId, null, before ?? [...lease.tabs]);
    this.stopTimerIfIdle();
  }

  /** A tab is gone: no lease covers it any more, and a lease left with none ends. */
  dropTab(tabId: number): void {
    for (const lease of [...this.leases.values()]) {
      if (!lease.tabs.has(tabId)) continue;
      const before = [...lease.tabs];
      lease.tabs.delete(tabId);
      if (lease.pinned === tabId) lease.pinned = null;
      if (lease.tabs.size === 0) this.end(lease.sessionId, before);
      else this.tell(lease, before);
    }
  }

  /** Checks every lease against its Session's turn and the idle time (the timer runs this). */
  tick(): void {
    const now = this.deps.now();
    for (const lease of [...this.leases.values()]) {
      if (lease.inflight > 0) continue;
      const idle = lease.control === "agent" && now - lease.renewedAt >= this.idleMs;
      const over = !lease.remote && this.deps.running?.(lease.sessionId) === false;
      if (idle || over) this.end(lease.sessionId);
    }
  }

  dispose(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.leases.clear();
  }

  private touchLease(sessionId: string, tabId: number, remote: boolean): Lease {
    const existing = this.leases.get(sessionId);
    const now = this.deps.now();
    if (existing !== undefined) {
      existing.renewedAt = now;
      const before = [...existing.tabs];
      const grew = !existing.tabs.has(tabId);
      existing.tabs.add(tabId);
      existing.pinned = tabId;
      if (grew) this.tell(existing, before);
      return existing;
    }
    const lease: Lease = {
      sessionId,
      tabs: new Set([tabId]),
      pinned: tabId,
      renewedAt: now,
      control: "agent",
      allowWhileDriving: this.deps.allowWhileDriving(sessionId),
      inflight: 0,
      remote,
    };
    this.leases.set(sessionId, lease);
    this.startTimer();
    this.tell(lease, []);
    return lease;
  }

  private tell(lease: Lease, before: readonly number[]): void {
    this.deps.changed(lease.sessionId, view(lease), before);
  }

  private startTimer(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.tick(), this.pollMs);
    this.timer.unref?.();
  }

  private stopTimerIfIdle(): void {
    if (this.leases.size > 0 || this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
  }
}

function view(lease: Lease): BuiltinBrowserLease {
  return {
    sessionId: lease.sessionId,
    tabIds: [...lease.tabs].sort((a, b) => a - b),
    control: lease.control,
    allowWhileDriving: lease.allowWhileDriving,
  };
}
