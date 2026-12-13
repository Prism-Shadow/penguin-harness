/**
 * Inline approval prompt coordinator for the TUI (`runTui`).
 *
 * Bridges `watchTask`'s serialized `approvalPrompt` callback to `PenguinTuiScreen.requestApproval`
 * while guaranteeing that external resolution (another surface deciding the tool call), run
 * completion/abort, detach, session switching, or exit always settle with `undefined` instead of
 * letting `screen.clearApproval()`'s synthetic `"deny"` trigger a bogus `POST /approvals/:id`.
 */
import type { AmspRecord, ApprovalDecision, ToolCallPayload } from "@prismshadow/penguin-core";
import { callKey, type PendingApproval, type Transcript } from "../transcript/index.js";
import { projectApprovalRequest } from "./projection.js";
import type { PenguinTuiScreen } from "./screen/types.js";

interface ActiveApprovalState {
  readonly key: string;
  readonly tc: AmspRecord<ToolCallPayload>;
  readonly transcript: Transcript;
  readonly settleExternal: () => void;
}

export interface ApprovalFlowDeps {
  readonly getScreen: () => PenguinTuiScreen | undefined;
  readonly getTranscript: () => Transcript;
  readonly isLeaving: () => boolean;
  readonly onBeforePrompt?: () => void;
}

export interface ApprovalFlow {
  isActive(): boolean;
  prompt(
    tc: AmspRecord<ToolCallPayload>,
    isStale: () => boolean,
  ): Promise<ApprovalDecision | undefined>;
  settleIfResolved(): void;
  clear(): void;
}

function findPendingApproval(
  transcript: Transcript,
  tc: AmspRecord<ToolCallPayload>,
): { readonly key: string; readonly pending: PendingApproval } | null {
  const key = callKey(tc.payload.tool_call_id, tc.origin);
  const direct = transcript.pendingApprovals.get(key);
  if (direct !== undefined) return { key, pending: direct };
  for (const pending of transcript.pendingApprovals.values()) {
    if (pending.toolCall === tc) return { key: pending.key, pending };
  }
  return null;
}

/** Coordinates at most one active inline approval prompt against live transcript state. */
export function createApprovalFlow(deps: ApprovalFlowDeps): ApprovalFlow {
  let active: ActiveApprovalState | null = null;

  const isActive = (): boolean => active !== null || deps.getScreen()?.hasActiveApproval() === true;

  const clear = (): void => {
    const current = active;
    if (current !== null) {
      current.settleExternal();
      return;
    }
    const screen = deps.getScreen();
    if (screen?.hasActiveApproval()) {
      screen.clearApproval();
    }
  };

  const settleIfResolved = (): void => {
    const current = active;
    if (current === null) return;
    const transcript = deps.getTranscript();
    if (transcript !== current.transcript) {
      current.settleExternal();
      return;
    }
    const entry = transcript.findToolCall(current.tc.payload.tool_call_id, current.tc.origin);
    if (
      entry?.decision !== undefined ||
      transcript.status === "idle" ||
      !transcript.pendingApprovals.has(current.key)
    ) {
      current.settleExternal();
    }
  };

  const prompt = async (
    tc: AmspRecord<ToolCallPayload>,
    isStale: () => boolean,
  ): Promise<ApprovalDecision | undefined> => {
    const screen = deps.getScreen();
    if (!screen || deps.isLeaving() || isStale()) return undefined;

    const transcript = deps.getTranscript();
    const existing = transcript.findToolCall(tc.payload.tool_call_id, tc.origin)?.decision;
    if (existing !== undefined || transcript.status === "idle") {
      return undefined;
    }

    const match = findPendingApproval(transcript, tc);
    if (match === null) {
      return undefined;
    }

    // Approvals take precedence over non-blocking overlays (Help / Pickers) without touching draft.
    deps.onBeforePrompt?.();
    if (screen.hasOverlay()) {
      screen.closeOverlay();
    }

    const req = projectApprovalRequest(tc, match.pending);
    let resolveDecision!: (decision: ApprovalDecision | undefined) => void;
    const decisionPromise = new Promise<ApprovalDecision | undefined>((res) => {
      resolveDecision = res;
    });

    let settled = false;
    const settle = (decision: ApprovalDecision | undefined, clearScreen: boolean): void => {
      if (settled) return;
      settled = true;
      if (active?.key === match.key) {
        active = null;
      }
      // Resolve BEFORE clearing the screen so `screen.clearApproval()`'s synthetic "deny"
      // cannot win over external resolution, detach, or teardown.
      resolveDecision(decision);
      if (clearScreen && screen.hasActiveApproval()) {
        screen.clearApproval();
      }
    };

    active = {
      key: match.key,
      tc,
      transcript,
      settleExternal: () => settle(undefined, true),
    };

    void screen.requestApproval(req).then(
      (res) => {
        if (settled) return;
        settle(deps.isLeaving() || isStale() ? undefined : res.decision, false);
      },
      () => {
        if (settled) return;
        settle(undefined, false);
      },
    );

    try {
      const decision = await decisionPromise;
      if (deps.isLeaving() || isStale()) return undefined;
      return decision;
    } finally {
      settled = true;
      if (active?.key === match.key) {
        active = null;
      }
    }
  };

  return { isActive, prompt, settleIfResolved, clear };
}
