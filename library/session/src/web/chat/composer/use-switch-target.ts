/** The `/agent` or `/model` pick that waits as a chip for the send: one of the two at a time. */
import { useEffect, useRef, useState } from "react";
import type { AgentSummary, ModelInfo } from "@prismshadow/penguin-server/api";
import { sameModelRef } from "@prismshadow/penguin-web/internal-hub";

import type { ChatInputProps } from "./props";

export function useSwitchTarget(
  {
    agents,
    models,
    modelRef,
    onSwitchModel,
    initialHandoffTargetId,
    initialPendingModelRef,
    onHandoffTargetChange,
    onPendingModelChange,
  }: ChatInputProps,
  goalOn: boolean,
) {
  const [agent, setAgent] = useState<AgentSummary | null>(null);
  const [model, setModel] = useState<ModelInfo | null>(null);

  // They come back with the draft once their lists are there. What the person has chosen by then
  // stands.
  const hasChosen = agent !== null || model !== null || goalOn;
  const agentRestored = useRef(false);
  useEffect(() => {
    if (agentRestored.current || !initialHandoffTargetId || agents.length === 0) return;
    agentRestored.current = true;
    if (!hasChosen) setAgent(agents.find((a) => a.agentId === initialHandoffTargetId) ?? null);
  }, [agents, initialHandoffTargetId, hasChosen]);
  const modelRestored = useRef(false);
  useEffect(() => {
    if (modelRestored.current || !initialPendingModelRef || !models?.length) return;
    modelRestored.current = true;
    // Not the one the conversation runs on by now: that would only lose the conversation.
    if (hasChosen || !onSwitchModel || sameModelRef(initialPendingModelRef, modelRef)) return;
    const named = models.find(
      (m) => m.chatEligible !== false && sameModelRef(m, initialPendingModelRef),
    );
    setModel(named ?? null);
  }, [models, initialPendingModelRef, modelRef, onSwitchModel, hasChosen]);

  const stage = (agent: AgentSummary | null, model: ModelInfo | null) => {
    setAgent(agent);
    setModel(model);
    onHandoffTargetChange?.(agent?.agentId ?? null);
    onPendingModelChange?.(model && { provider: model.provider, modelId: model.modelId });
  };
  return {
    agent,
    model,
    isStaged: agent !== null || model !== null,
    pickAgent: (agent: AgentSummary) => stage(agent, null),
    /** False for the model already in use, which only takes the pick back. */
    pickModel: (model: ModelInfo): boolean => {
      const isNew = !sameModelRef(model, modelRef);
      stage(isNew ? null : agent, isNew ? model : null);
      return isNew;
    },
    drop: () => stage(null, null),
    /** They went out with a message: the page knows. */
    clear: () => {
      setAgent(null);
      setModel(null);
    },
  };
}
