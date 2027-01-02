/**
 * What the open conversation reads off its Agent's config: the thinking level and the compaction
 * threshold, re-read on focus.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toastSuccess } from "@prismshadow/penguin-ui";
import { S, api, humanizeTokens, toastApiError } from "@prismshadow/penguin-web/internal";
import { type AgentConfigRefresher, createAgentConfigRefresher } from "../agent-config-refresh";

/**
 * The machine the selected Session's Agent lives on (null: this server). A Session on a
 * machine runs that machine's Agent: its settings — the thinking level and compaction threshold
 * the composer shows and edits, the settings page it links to — are that Agent's, read and
 * written over there. The same id on this server is another Agent.
 */
export function useAgentConfig(
  projectId: string | null,
  selectedAgentId: string | null,
  selectedAgentMachine: string | null,
) {
  // Two readouts come off the session Agent's config, via the same agent-config endpoint the
  // draft picker uses. The configured thinking level ("" = unset/loading) is what the in-session
  // picker DISPLAYS while the user hasn't picked a level (auto-follow — sending still omits the
  // level until touched, see turnThinkingLevel). The configured compaction threshold is the
  // basis the composer's context ring fills against, and the number its small-window notice is
  // judged against; null is automatic. A failed fetch leaves both unset (the picker shows an em
  // dash until picked; the ring falls back to the model window and the notice stays down).
  const [agentThinkingLevel, setAgentThinkingLevel] = useState("");
  const [compactionLimit, setCompactionLimit] = useState<number | null | undefined>(undefined);
  // Cleared on an Agent switch only. A plain refresh must not blank values that are about to
  // come back unchanged: doing that inside the fetch effect would flash the thinking picker's
  // em dash and drop the ring to the window basis on every refetch.
  useEffect(() => {
    setAgentThinkingLevel("");
    setCompactionLimit(undefined);
  }, [projectId, selectedAgentId, selectedAgentMachine]);
  // Re-read on focus as well as on an Agent switch: the threshold is edited on another page, so
  // the value this composer holds can go stale under it. Routing to the settings page and back
  // remounts this page and refetches anyway; the focus listener covers the other tab editing the
  // same Agent. (`models` has no such refresh — a model entry is not edited mid-conversation the
  // way a threshold is, and it already listens for its own change event.) The listener starts the
  // read itself rather than bumping state: see agent-config-refresh.ts for what that saves.
  const agentConfigRefresher = useRef<AgentConfigRefresher | null>(null);
  useEffect(() => {
    if (!projectId || !selectedAgentId) return;
    const refresher = createAgentConfigRefresher(
      () => api.getAgentConfig(projectId, selectedAgentId, selectedAgentMachine),
      (res) => {
        setAgentThinkingLevel(res.config.model?.thinkingLevel ?? "");
        setCompactionLimit(res.config.compaction?.maxContextLength ?? null);
      },
    );
    agentConfigRefresher.current = refresher;
    refresher.refresh();
    const onFocus = () => refresher.refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      refresher.dispose();
      if (agentConfigRefresher.current === refresher) agentConfigRefresher.current = null;
    };
  }, [projectId, selectedAgentId, selectedAgentMachine]);
  /**
   * Commits the threshold the context panel's cutter proposed, then re-reads the Agent config
   * this page holds so the ring, the cutter and the small-window notice all move together.
   *
   * Compaction settings are re-read by the engine at every compaction checkpoint, so this
   * applies to the conversation on screen without waiting for a rotation — which is what the
   * toast says. Rejecting rather than swallowing the failure is what keeps the dialog open on
   * the value the user typed.
   */
  const onChangeCompactionLimit = useCallback(
    async (maxContextLength: number | null): Promise<void> => {
      if (!projectId || !selectedAgentId) return;
      try {
        await api.putAgentConfig(
          projectId,
          selectedAgentId,
          { config: { compaction: { maxContextLength } } },
          selectedAgentMachine,
        );
      } catch (e) {
        toastApiError(e);
        throw e;
      }
      setCompactionLimit(maxContextLength);
      agentConfigRefresher.current?.refresh(true);
      toastSuccess(
        maxContextLength === null
          ? S.chat.contextThresholdSavedAutomatic
          : S.chat.contextThresholdSaved(humanizeTokens(maxContextLength)),
      );
    },
    [projectId, selectedAgentId, selectedAgentMachine],
  );
  return { agentThinkingLevel, compactionLimit, onChangeCompactionLimit };
}
