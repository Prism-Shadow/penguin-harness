/**
 * The unified cascade-deletion slot (PRFC-0029's single-writer ownership implies one owner
 * tears a scope down): every domain holding data INSIDE a scope contributes a participant,
 * and the owning domain drives the cascade through `ScopeLifecycle` instead of naming each
 * holder itself. This is the seam that lets Project, Agent and Organization deletion grow
 * one shared ordering instead of each hard-depending on the next.
 *
 * Three steps, deliberately asymmetric:
 *   - `onScopeDeleting` runs in contribution order BEFORE anything is removed. A throw
 *     aborts the cascade before the owner touches anything: the scope stays, nothing was
 *     torn down yet, the caller reports the failure.
 *   - the owner-supplied `performDelete` runs exactly once, between the two hook phases —
 *     it is the only step that actually removes the scope's data, because single-writer
 *     ownership means only the owning domain knows how. A throw there skips the deleted
 *     phase entirely and is reported as the outcome's failure: cleanup over data the owner
 *     failed to remove would be a lie.
 *   - `onScopeDeleted` runs in REVERSE order AFTER the owner's removal succeeded — cleanup
 *     of what the removal left behind — and its failures are collected, never propagated:
 *     cleanup is best-effort, one participant's broken sweep must not hide the others' work.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { ScopeLayout } from "./layout.js";
import type { Scope } from "./scope.js";

/** Why a scope is going away. */
export type ScopeDeletionReason = "user_delete" | "admin_destroy" | "cascade" | "purge";

/**
 * "soft" (default): stop active runs, clear ephemeral UI state, and tombstone the scope while
 * retaining durable domain data and disk files. "purge": irreversibly wipe domain rows and files.
 */
export type ScopeDeletionMode = "soft" | "purge";

/** What a cascade hands its participants. */
export interface ScopeLifecycleContext {
  reason: ScopeDeletionReason;
  mode?: ScopeDeletionMode;
  /** Immutable VFS inode id of the scope being deleted (when mounted in scope_inodes). */
  scopeId?: number;
  /** Immutable inode ids of the scope and all live descendants being torn down. */
  subtreeIds?: readonly number[];
  /** Resolved filesystem layout for this scope (dir and optional runDir). */
  layout?: ScopeLayout | null;
  /** Progress lines, when the caller wants them. */
  log?(line: string): void;
}

/** One domain's stake in a scope's deletion. Either hook may be left off. */
export interface ScopeLifecycleParticipant {
  /** Runs when a new scope is created or adopted (in order). */
  onScopeCreated?(scope: Scope): void | Promise<void>;
  /** Runs before the scope's data is removed; throwing aborts the cascade. */
  onScopeDeleting?(scope: Scope, ctx: ScopeLifecycleContext): void | Promise<void>;
  /** Runs after removal, best-effort; failures are collected in the outcome. */
  onScopeDeleted?(scope: Scope, ctx: ScopeLifecycleContext): void | Promise<void>;
}

/** Who registered, as the outcome and diagnostics name them. */
export interface ScopeLifecycleParticipantInfo {
  /** The contribution id. */
  id: string;
  /** The display label the contribution carried. */
  label: string;
}

/** What a cascade ended with. `deleted` is the one field that decides what the caller may do next. */
export interface ScopeDeletionOutcome {
  /** Whether the scope was released: true even when cleanup later failed. */
  deleted: boolean;
  /**
   * `"deleting"` when a participant's pre-removal hook aborted the cascade before the owner
   * removed anything, `"removing"` when the owner-supplied removal itself failed — the
   * scope's fate is then the owner's to report, not cleanup's to guess.
   */
  phase?: "deleting" | "removing";
  /** Who threw: a participant id, or `"owner"` when the owner-supplied removal failed. */
  failed?: string;
  /** The abort's message. */
  error?: string;
  /** One line per failed `onScopeDeleted`, in run order. */
  cleanupErrors: string[];
}

/** The cascade driver the ScopeModule provides: the lifecycle slot's owner-side service. */
@Interface()
export abstract class ScopeLifecycle {
  /** Who registered, in contribution order — the order the deleting phase runs in. */
  abstract participants(): ScopeLifecycleParticipantInfo[];
  /**
   * Runs the unified cascade over `scope`: the deleting phase in contribution order (first
   * throw aborts, `performDelete` never runs), then the owner-supplied `performDelete` — the
   * one step that actually removes the scope's data — then the deleted phase in reverse with
   * failures collected. Never throws — the outcome carries what went wrong.
   */
  /** Runs each participant's `onScopeCreated` hook in order after a scope is created or adopted. */
  abstract notifyCreated(scope: Scope): Promise<void>;
  abstract deleteScope(
    scope: Scope,
    ctx: ScopeLifecycleContext,
    performDelete: () => Promise<void> | void,
  ): Promise<ScopeDeletionOutcome>;
}

/** One registered participant, as the implementation holds it. */
export interface RegisteredLifecycleParticipant {
  id: string;
  label: string;
  order?: number;
  participant: ScopeLifecycleParticipant;
}

function messageOf(err: unknown): string {
  try {
    if (err instanceof Error) return typeof err.message === "string" ? err.message : "Error";
    return String(err);
  } catch {
    return "[unprintable error]";
  }
}

/** The default cascade: the contribution order in, the reverse order out. */
export class DefaultScopeLifecycle implements ScopeLifecycle {
  constructor(private readonly entries: RegisteredLifecycleParticipant[]) {}

  participants(): ScopeLifecycleParticipantInfo[] {
    return this.entries.map(({ id, label }) => ({ id, label }));
  }

  async notifyCreated(scope: Scope): Promise<void> {
    for (const { participant } of this.entries) {
      if (participant.onScopeCreated === undefined) continue;
      await participant.onScopeCreated(scope);
    }
  }

  async deleteScope(
    scope: Scope,
    ctx: ScopeLifecycleContext,
    performDelete: () => Promise<void> | void,
  ): Promise<ScopeDeletionOutcome> {
    const cleanupErrors: string[] = [];
    for (const { id, participant } of this.entries) {
      if (participant.onScopeDeleting === undefined) continue;
      try {
        await participant.onScopeDeleting(scope, ctx);
      } catch (err) {
        return {
          deleted: false,
          phase: "deleting",
          failed: id,
          error: messageOf(err),
          cleanupErrors,
        };
      }
    }
    try {
      await performDelete();
    } catch (err) {
      // the data may or may not still be there — the owner reports that, cleanup must not guess
      return {
        deleted: false,
        phase: "removing",
        failed: "owner",
        error: messageOf(err),
        cleanupErrors,
      };
    }
    for (const { id, participant } of [...this.entries].reverse()) {
      if (participant.onScopeDeleted === undefined) continue;
      try {
        await participant.onScopeDeleted(scope, ctx);
      } catch (err) {
        cleanupErrors.push(`${id}: ${messageOf(err)}`);
      }
    }
    return { deleted: true, cleanupErrors };
  }
}
