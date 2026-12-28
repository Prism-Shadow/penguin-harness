/**
 * Inline approval prompt coordinator for the TUI (`runTui`).
 *
 * Bridges `watchTask`'s serialized `approvalPrompt` callback to `PenguinTuiScreen.requestApproval`
 * while guaranteeing that external resolution (another surface deciding the tool call), run
 * completion/abort, detach, session switching, or exit always settle with `undefined` instead of
 * letting `screen.clearApproval()`'s synthetic `"deny"` trigger a bogus `POST /approvals/:id`.
 *
 * While an answer is on its way and another approval waits, the answered panel stays: keys for
 * the next approval must not reach the composer and send a half-written draft.
 */
import type {
  AmspRecord,
  ApprovalDecision,
  MessageOrigin,
  ToolCallPayload,
} from "@prismshadow/penguin-core";
import { isApprovalOriginLive } from "@prismshadow/penguin-cli-runtime/approval-liveness";
import {
  callKey,
  normalizeOrigin,
  type PendingApproval,
  type Transcript,
} from "@prismshadow/penguin-cli-runtime/transcript";
import { projectApprovalRequest } from "./projection.js";
import type { PenguinTuiScreen } from "./screen/types.js";

/** How long an answered panel waits for the next approval before the composer comes back. */
const KEEP_ANSWERED_MS = 1000;

interface KeptPanel {
  readonly key: string;
  readonly transcript: Transcript;
  readonly timer: ReturnType<typeof setTimeout>;
}

interface ActiveApprovalState {
  readonly key: string;
  readonly origin: readonly MessageOrigin[] | undefined;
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

function isApprovalLive(
  transcript: Transcript,
  origin: readonly MessageOrigin[] | undefined,
): boolean {
  return isApprovalOriginLive(transcript.status, transcript.subagentRuntime, origin);
}

function findPendingApproval(
  transcript: Transcript,
  tc: AmspRecord<ToolCallPayload>,
): { readonly key: string; readonly pending: PendingApproval } | null {
  const origin = normalizeOrigin(tc.origin);
  const key = callKey(tc.payload.tool_call_id, origin);
  const direct = transcript.pendingApprovals.get(key);
  if (direct !== undefined) return { key, pending: direct };
  for (const pending of transcript.pendingApprovals.values()) {
    if (pending.toolCall === tc) return { key: pending.key, pending };
  }
  if (origin === undefined) {
    for (const pending of transcript.pendingApprovals.values()) {
      if (pending.toolCallId === tc.payload.tool_call_id) {
        return { key: pending.key, pending };
      }
    }
  }
  return null;
}

/** Coordinates at most one active inline approval prompt against live transcript state. */
export function createApprovalFlow(deps: ApprovalFlowDeps): ApprovalFlow {
  let active: ActiveApprovalState | null = null;
  let kept: KeptPanel | null = null;

  /** Whether another live approval waits behind the one with `key`. */
  const othersWait = (transcript: Transcript, key: string): boolean =>
    [...transcript.pendingApprovals.values()].some(
      (p) => p.key !== key && isApprovalLive(transcript, normalizeOrigin(p.origin)),
    );

  const forgetKept = (): void => {
    if (kept !== null) clearTimeout(kept.timer);
    kept = null;
  };

  const keepAnswered = (transcript: Transcript, key: string): boolean => {
    if (deps.isLeaving() || deps.getTranscript() !== transcript || !othersWait(transcript, key)) {
      return false;
    }
    forgetKept();
    kept = { key, transcript, timer: setTimeout(clear, KEEP_ANSWERED_MS) };
    return true;
  };

  const isActive = (): boolean => active !== null || deps.getScreen()?.hasActiveApproval() === true;

  const clear = (): void => {
    forgetKept();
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
    if (
      kept !== null &&
      (deps.getTranscript() !== kept.transcript || !othersWait(kept.transcript, kept.key))
    ) {
      clear();
    }
    const current = active;
    if (current === null) return;
    const transcript = deps.getTranscript();
    if (transcript !== current.transcript) {
      current.settleExternal();
      return;
    }
    const entry = transcript.findToolCall(current.tc.payload.tool_call_id, current.origin);
    if (
      entry?.decision !== undefined ||
      !isApprovalLive(transcript, current.origin) ||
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
    const match = findPendingApproval(transcript, tc);
    if (match === null) {
      return undefined;
    }

    const origin = normalizeOrigin(match.pending.origin) ?? normalizeOrigin(tc.origin);
    const existing = transcript.findToolCall(tc.payload.tool_call_id, origin)?.decision;
    if (existing !== undefined || !isApprovalLive(transcript, origin)) {
      return undefined;
    }

    const effectiveTc: AmspRecord<ToolCallPayload> =
      origin !== undefined &&
      (tc.origin === undefined ||
        tc.origin.length !== origin.length ||
        !tc.origin.every((hop, i) => hop === origin[i]))
        ? { ...tc, origin: [...origin] }
        : tc;

    // Approvals take precedence over non-blocking overlays (Help / Pickers) without touching draft.
    deps.onBeforePrompt?.();
    if (screen.hasOverlay()) {
      screen.closeOverlay();
    }

    forgetKept();
    const req = projectApprovalRequest(effectiveTc, match.pending);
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
      origin,
      tc: effectiveTc,
      transcript,
      settleExternal: () => settle(undefined, true),
    };

    void screen
      .requestApproval(req, () => keepAnswered(transcript, match.key))
      .then(
        (res) => {
          if (settled) return;
          const currentTranscript = deps.getTranscript();
          const stillValid =
            !deps.isLeaving() &&
            !isStale() &&
            currentTranscript === transcript &&
            currentTranscript.findToolCall(effectiveTc.payload.tool_call_id, origin)?.decision ===
              undefined &&
            currentTranscript.pendingApprovals.has(match.key) &&
            isApprovalLive(currentTranscript, origin);
          settle(stillValid ? res.decision : undefined, false);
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
