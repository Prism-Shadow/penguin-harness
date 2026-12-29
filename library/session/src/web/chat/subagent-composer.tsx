/**
 * The child's message box, the main one in its form for a subagent. What is sent reaches the child
 * whatever it does: it steers a run, starts a round, or brings back one that was released. Stop
 * ends only the child's run. Its approvals go by the parent's mode.
 */
import { useRef, useState, type RefObject } from "react";
import type {
  ApprovalMode,
  ModelInfo,
  SessionPatchRequest,
  SessionSandbox,
} from "@prismshadow/penguin-server/api";
import type { TaskInputPart } from "@prismshadow/penguin-library-plugin/types";
import { toast } from "@prismshadow/penguin-kit";
import {
  S,
  abortSubagent,
  machineForSession,
  messageSubagent,
  patchSession,
  randomHex,
  shownPermission,
  toastApiError,
  useProject,
} from "@prismshadow/penguin-web/internal";
import type { NestedSessionMeta, PermissionPick } from "@prismshadow/penguin-web/internal";

import { ComposerFooter } from "./body/composer-footer";
import { ChatInput, type ComposerControl } from "./chat-input";
import { useListedAwayCover } from "./machine-cover";
import { ownSend } from "./own-send";
import { answerLost } from "./sent-draft";
import { useAgentSkills } from "./use-agent-skills";

export function SubagentComposer({
  controlRef,
  streamRef,
  sessionId,
  childSessionId,
  running,
  meta,
  contextNow,
  deliveredInputs,
  models,
  approvalMode,
  approvalModes,
  sandbox,
  onChangePermission,
  modeSaving,
  fallbackThinkingLevel,
}: {
  /** Handed to the ChatInput: the child stream's selection menu stages excerpts through it. */
  controlRef: RefObject<ComposerControl | null>;
  /** The child's transcript above, which a send takes to the message (own-send.ts). */
  streamRef: RefObject<HTMLDivElement | null>;
  sessionId: string;
  childSessionId: string;
  running: boolean;
  meta: NestedSessionMeta | null;
  contextNow: number;
  deliveredInputs: number;
  models: ModelInfo[];
  approvalMode: ApprovalMode;
  approvalModes: readonly ApprovalMode[];
  /** The PARENT session's sandbox policy. */
  sandbox: SessionSandbox;
  /** Edits the PARENT session's approval mode and sandbox policy — a child runs under its root's. */
  onChangePermission: (pick: PermissionPick) => void | Promise<unknown>;
  modeSaving: boolean;
  /** Display fallback for the thinking picker while the user hasn't picked: the spawn call's explicit level, else the parent session's effective level (what the child inherited). */
  fallbackThinkingLevel: string;
}) {
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const machine = machineForSession(sessionId);
  // Of the child's own Agent, on the machine of the parent's Workspace.
  const { skills, answer: skillsAnswer } = useAgentSkills(
    projectId,
    meta?.agentId ?? null,
    machine,
  );
  // The child runs on its parent's machine: while that machine is out of reach, the box says so
  // over what is typed, as the conversation's own box does.
  const cover = useListedAwayCover(projectId, machine);

  // The level picked for this child here; "" while it runs at its own.
  const [turnLevel, setTurnLevel] = useState("");
  const pinChildLevel = (level: string): void => {
    setTurnLevel(level);
    void patchSession(
      childSessionId,
      { thinkingLevel: level as SessionPatchRequest["thinkingLevel"] },
      machine,
    ).catch((err: unknown) => toastApiError(err));
  };

  const modelRef = meta ? { provider: meta.provider, modelId: meta.modelId } : null;
  const contextWindow = models.find(
    (m) => m.provider === modelRef?.provider && m.modelId === modelRef.modelId,
  )?.contextWindow;

  // The same words again, after a try that failed, are the same message: it goes once.
  const tried = useRef<{ text: string; messageKey: string } | null>(null);
  const send = async (text: string) => {
    if (tried.current?.text !== text) tried.current = { text, messageKey: randomHex(32) };
    await messageSubagent(sessionId, childSessionId, {
      ...tried.current,
      noLooserThan: shownPermission({ approvalMode, sandbox }),
    });
    tried.current = null;
  };
  const sendFailure = (err: unknown): void => {
    if (answerLost(err)) {
      toast.warning(S.chat.answerLostSubagent);
      return;
    }
    toastApiError(err, meta ? { modelId: meta.modelId } : undefined);
  };

  return (
    // The conversation's own foot: the box stands on the column of the messages over it, as far from
    // the edges as the main conversation's beside it.
    <ComposerFooter>
      <ChatInput
        variant="subagent"
        controlRef={controlRef}
        status={running ? "running" : "idle"}
        onSend={ownSend(streamRef, async (input: TaskInputPart[]) => {
          const text = input
            .filter((p): p is { type: "text"; text: string } => p.type === "text")
            .map((p) => p.text)
            .join("\n\n")
            .trim();
          if (!text) return false;
          try {
            await send(text);
            return true;
          } catch (err) {
            sendFailure(err);
            return false;
          }
        })}
        onSteer={ownSend(streamRef, async (text: string) => {
          try {
            await send(text);
            // However it was taken, it has reached the child.
            return "queued";
          } catch (err) {
            sendFailure(err);
            return "failed";
          }
        })}
        steeringDeliveredCount={deliveredInputs}
        onStop={() => abortSubagent(sessionId, childSessionId).catch(() => undefined)}
        modelRef={modelRef}
        models={models}
        // The pick, else what the child runs at: its own level or the one it got from its parent.
        turnThinkingLevel={turnLevel || fallbackThinkingLevel}
        onChangeTurnThinkingLevel={pinChildLevel}
        {...(contextWindow !== undefined ? { contextWindow } : {})}
        contextNow={contextNow}
        vision={false}
        approvalMode={approvalMode}
        approvalModes={approvalModes}
        sandbox={sandbox}
        machineId={machine}
        onChangePermission={onChangePermission}
        modeSaving={modeSaving}
        agents={[]}
        skills={skills}
        skillsAnswer={skillsAnswer}
        cover={cover}
      />
    </ComposerFooter>
  );
}
