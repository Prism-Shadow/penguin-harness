/**
 * UI-neutral approval and abort coordination for interactive sessions.
 *
 * - `ApprovalGate`: serializes pending tool-call approval resolution with synchronous state
 *   hooks so a surface (readline REPL or a full-screen TUI) can restore input state in the same
 *   tick a decision arrives while resolving the promise awaited by `watchTask`.
 * - `abortSessionTurn`: best-effort `POST /api/sessions/:id/abort`.
 * - `submitApprovalDecision`: `POST /api/sessions/:id/approvals/:toolCallId` for surfaces that
 *   answer approvals directly.
 */
import type { ApprovalDecision, AmspRecord, ToolCallPayload } from "@prismshadow/penguin-core";
import { parseApprovalAnswer, type ServerClient } from "@prismshadow/penguin-server/cli";

const enc = encodeURIComponent;

/**
 * How long (ms) after an approval closes Enter doesn't send the draft. Longer than the usual 500 ms
 * before a held key repeats, so that the Enter that answered can't send it either.
 */
export const ENTER_AFTER_APPROVAL_MS = 700;

export interface ApprovalRequestCallbacks {
  /** Runs synchronously right before the awaiting Promise resolves (e.g., restore terminal state). */
  onBeforeResolve?: (decision: ApprovalDecision) => void;
  /** Runs synchronously right after the awaiting Promise resolves (e.g., schedule prompt redraw). */
  onAfterResolve?: (decision: ApprovalDecision) => void;
}

interface ActiveApproval {
  toolCall: AmspRecord<ToolCallPayload>;
  resolve: (decision: ApprovalDecision) => void;
  onBeforeResolve?: (decision: ApprovalDecision) => void;
  onAfterResolve?: (decision: ApprovalDecision) => void;
}

/**
 * Tracks a single active tool-call approval awaiting a user decision.
 * Safe against double-resolution: once settled, subsequent calls return `false`.
 */
export class ApprovalGate {
  private active: ActiveApproval | null = null;

  /** Whether a tool-call approval is currently waiting for a decision. */
  get isPending(): boolean {
    return this.active !== null;
  }

  /** The tool call currently awaiting approval, or null when idle. */
  get currentToolCall(): AmspRecord<ToolCallPayload> | null {
    return this.active?.toolCall ?? null;
  }

  /** Begins waiting for a decision on `toolCall`. */
  request(
    toolCall: AmspRecord<ToolCallPayload>,
    callbacks: ApprovalRequestCallbacks = {},
  ): Promise<ApprovalDecision> {
    return new Promise((resolve) => {
      this.active = {
        toolCall,
        resolve,
        ...(callbacks.onBeforeResolve ? { onBeforeResolve: callbacks.onBeforeResolve } : {}),
        ...(callbacks.onAfterResolve ? { onAfterResolve: callbacks.onAfterResolve } : {}),
      };
    });
  }

  /** Settles the active approval with an explicit decision; returns false if none is pending. */
  resolve(decision: ApprovalDecision): boolean {
    const current = this.active;
    if (current === null) return false;
    this.active = null;
    current.onBeforeResolve?.(decision);
    current.resolve(decision);
    current.onAfterResolve?.(decision);
    return true;
  }

  /** Parses a textual answer (`y`/`n`/empty) using `fallback` and settles the active approval. */
  resolveAnswer(line: string, fallback: ApprovalDecision = "allow"): boolean {
    if (this.active === null) return false;
    return this.resolve(parseApprovalAnswer(line, fallback));
  }

  /** Denies the active approval (e.g. on Ctrl-C / cancel); returns false if none is pending. */
  deny(): boolean {
    return this.resolve("deny");
  }
}

/** Sends a best-effort abort request for the Session's active run. */
export async function abortSessionTurn(client: ServerClient, sessionId: string): Promise<void> {
  await client.request("POST", `/api/sessions/${enc(sessionId)}/abort`).catch(() => undefined);
}

/** Submits an approval decision directly to the server for one tool call. */
export async function submitApprovalDecision(
  client: ServerClient,
  sessionId: string,
  toolCallId: string,
  decision: ApprovalDecision,
): Promise<void> {
  await client.request("POST", `/api/sessions/${enc(sessionId)}/approvals/${enc(toolCallId)}`, {
    decision,
  });
}
