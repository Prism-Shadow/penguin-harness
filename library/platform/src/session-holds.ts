/**
 * Who holds a Session: the commands that wait for it right now (`penguin run`, `penguin session
 * input`), each for as long as its event stream is open (GET /sessions/:id/stream?hold=1). A
 * background Session is `attached` while somebody holds it and `detached` otherwise
 * (`sessionAttachment`).
 *
 * The table lives in the runtime's state (AgentState.holds), so a hold survives a hot swap as its
 * stream does; nothing is stored, and after a restart nobody holds anything — the commands were
 * children of the process that ended.
 */
import { randomUUID } from "node:crypto";
import type {
  RunStarter,
  SessionHolder,
  SessionHoldTable,
} from "@prismshadow/penguin-library-session";

/**
 * How long a hold outlives its stream: a stream the network cut is opened again within this, and
 * the Session must not read as let go of in between.
 */
export const HOLD_GRACE_MS = 3000;

/** The state the holds are kept on: the table, and the generation told when one changes. */
interface HoldState {
  holds?: SessionHoldTable;
  readonly current: Pick<RunStarter, "holdChanged"> | null;
}

export class SessionHolds {
  constructor(
    private readonly state: HoldState,
    private readonly graceMs: number = HOLD_GRACE_MS,
  ) {
    // A state an older generation made has no table yet.
    state.holds ??= new Map();
  }

  private table(): SessionHoldTable {
    return (this.state.holds ??= new Map());
  }

  /**
   * Holds `sessionId` for the caller, `holder` being the conversation whose command it is (null
   * for a person's own terminal). The answer ends the hold, after the grace; calling it again
   * does nothing.
   */
  hold(sessionId: string, holder: SessionHolder | null): () => void {
    const before = this.describe(sessionId);
    const token = randomUUID();
    const holds = this.table().get(sessionId) ?? new Map<string, SessionHolder | null>();
    holds.set(token, holder);
    this.table().set(sessionId, holds);
    this.changedFrom(sessionId, before);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      setTimeout(() => this.drop(sessionId, token), this.graceMs).unref?.();
    };
  }

  isHeld(sessionId: string): boolean {
    return (this.table().get(sessionId)?.size ?? 0) > 0;
  }

  /** The conversation that holds the Session: the first one that took hold, of several. */
  holderOf(sessionId: string): SessionHolder | null {
    for (const holder of this.table().get(sessionId)?.values() ?? []) {
      if (holder !== null) return holder;
    }
    return null;
  }

  private drop(sessionId: string, token: string): void {
    const before = this.describe(sessionId);
    const holds = this.table().get(sessionId);
    if (!holds?.delete(token)) return;
    if (holds.size === 0) this.table().delete(sessionId);
    this.changedFrom(sessionId, before);
  }

  private describe(sessionId: string): string {
    return this.isHeld(sessionId) ? `held:${this.holderOf(sessionId)?.sessionId ?? ""}` : "free";
  }

  /** Tells the generation at work now, when what a reader sees moved. */
  private changedFrom(sessionId: string, before: string): void {
    if (this.describe(sessionId) !== before) this.state.current?.holdChanged?.(sessionId);
  }
}
