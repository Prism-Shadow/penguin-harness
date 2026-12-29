/**
 * Where a conversation came from, in place of the block the harness wrote into its first message.
 * The line leads back to that conversation.
 */
import { useNavigate } from "react-router";
import { ArrowLeftRightIcon, RepeatIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import type { HandoffOrigin, ModelSwitchOrigin } from "./agent-handoff";
import { HarnessNote } from "./body/transcript-parts";

/** The agent's name with its id where they differ. */
function agentLabel(origin: HandoffOrigin): string {
  return origin.agentName && origin.agentName !== origin.agentId
    ? `${origin.agentName} (${origin.agentId})`
    : origin.agentId;
}

export function HandoffBanner({ origin }: { origin: HandoffOrigin }) {
  const navigate = useNavigate();
  const agent = agentLabel(origin);
  // A handoff initiated from draft state has no source Session: only the origin is shown, with nowhere to jump to.
  const sessionId = origin.sessionId;
  return (
    <HarnessNote
      icon={<ArrowLeftRightIcon />}
      label={S.chat.handoffLabel}
      subject={agent}
      {...(sessionId
        ? {
            action: {
              onClick: () => navigate(`/chat/${sessionId}`),
              hint: S.chat.handoffBack(origin.sessionTitle),
              name: S.chat.handoffFrom(agent),
            },
          }
        : {})}
    />
  );
}

/** The same after a change of model. */
export function ModelSwitchBanner({ origin }: { origin: ModelSwitchOrigin }) {
  const navigate = useNavigate();
  const sessionId = origin.sessionId;
  return (
    <HarnessNote
      icon={<RepeatIcon />}
      label={S.chat.modelSwitchLabel}
      {...(origin.prevModelId ? { subject: S.chat.modelSwitchPrev(origin.prevModelId) } : {})}
      action={{
        onClick: () => navigate(`/chat/${sessionId}`),
        hint: S.chat.handoffBack(origin.sessionTitle),
        name: S.chat.modelSwitchFrom(origin.prevModelId),
      }}
    />
  );
}
