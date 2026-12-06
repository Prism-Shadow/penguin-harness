/** Unified scope cascade slot: onScopeDeleting (in order) -> performDelete -> onScopeDeleted (reverse). */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { ScopeLayout } from "./layout.js";
import type { Scope } from "./scope.js";

export type ScopeDeletionReason = "user_delete" | "admin_destroy" | "cascade" | "purge";

export interface ScopeLifecycleContext {
  reason: ScopeDeletionReason;
  layout?: ScopeLayout | null;
  log?(line: string): void;
}

export interface ScopeLifecycleParticipant {
  onScopeDeleting?(scope: Scope, ctx: ScopeLifecycleContext): void | Promise<void>;
  onScopeDeleted?(scope: Scope, ctx: ScopeLifecycleContext): void | Promise<void>;
}

export interface ScopeLifecycleParticipantInfo {
  id: string;
  label: string;
}

export interface ScopeDeletionOutcome {
  deleted: boolean;
  phase?: "deleting" | "removing";
  failed?: string;
  error?: string;
  cleanupErrors: string[];
}

@Interface()
export abstract class ScopeLifecycle {
  abstract participants(): ScopeLifecycleParticipantInfo[];
  abstract deleteScope(
    scope: Scope,
    ctx: ScopeLifecycleContext,
    performDelete: () => Promise<void> | void,
  ): Promise<ScopeDeletionOutcome>;
}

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

export class DefaultScopeLifecycle implements ScopeLifecycle {
  constructor(private readonly entries: RegisteredLifecycleParticipant[]) {}

  participants(): ScopeLifecycleParticipantInfo[] {
    return this.entries.map(({ id, label }) => ({ id, label }));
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
