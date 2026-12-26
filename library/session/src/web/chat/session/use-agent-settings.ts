/**
 * The two settings a conversation shows of its Agent, and the change of one of them: the
 * configured thinking level ("" = unset/loading), which the in-session picker DISPLAYS while the
 * user hasn't picked a level (auto-follow — sending still omits the level until touched), and the
 * compaction threshold, which the composer's context ring fills against and its small-window
 * notice is judged by.
 *
 * They are read from and written to the machine the Agent lives on (`machineId`; null for this
 * server): the Agent of the same id on another server is another Agent. Every value is held under
 * the server it came from, so a page that moves between the two never draws one's for the other.
 *
 * Until the read answers, both stand as the last page read them for this Agent (last-read.ts).
 * Without that, and after a failed read, both are unset: the picker shows an em dash, the ring
 * fills against the model's window and the notice stays down.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  configuredCompactionLimit,
  keepEqual,
  machineLink,
  scopeKey,
  scoped,
  scopedValue,
  useMachines,
  type Scoped,
} from "@prismshadow/penguin-web/internal";
import { type AgentConfigRefresher, createAgentConfigRefresher } from "../agent-config-refresh";
import { changeCompactionLimit } from "./change-compaction-limit";
import { lastAgentSettings, type AgentSettingsRead } from "./last-read";

export function useAgentSettings(
  userId: string | undefined,
  projectId: string | null,
  agentId: string | null,
  machineId: string | null,
) {
  const scope = scopeKey(projectId, agentId, machineId);
  const machines = useMachines();
  const link = machineId === null ? null : machineLink(machines.state, machines.settled, machineId);
  const reachable = link === null || link === "connected";
  const [held, setHeld] = useState<Scoped<AgentSettingsRead> | null>(null);
  /** Whose read failed. */
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const settings = scopedValue(held, scope) ?? lastAgentSettings.get(userId, scope);
  const compactionLimit = settings?.compactionLimit;

  // Read again when the machine comes back, and on focus: the threshold is edited on another
  // page, so the value held here can go stale under it. Routing to the settings page and back
  // remounts this page and refetches anyway; the focus listener covers the other tab editing the
  // same Agent. The listener starts the read itself rather than bumping state: see
  // agent-config-refresh.ts for what that saves.
  const refresher = useRef<AgentConfigRefresher | null>(null);
  useEffect(() => {
    if (projectId === null || agentId === null || scope === null || !reachable) return;
    const own = createAgentConfigRefresher(
      () => api.getAgentConfig(projectId, agentId, machineId),
      (res) => {
        const read = {
          thinkingLevel: res.config.model?.thinkingLevel ?? "",
          compactionLimit: configuredCompactionLimit(res.config.compaction?.maxContextLength),
        };
        lastAgentSettings.set(userId, scope, read);
        setHeld((before) => keepEqual(before, scoped(scope, read)));
      },
      () => setFailedFor(scope),
    );
    refresher.current = own;
    own.refresh();
    const onFocus = () => own.refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      own.dispose();
      if (refresher.current === own) refresher.current = null;
    };
  }, [userId, projectId, agentId, machineId, scope, reachable]);

  /**
   * Commits the threshold the context panel's menu proposed, then re-reads the Agent config
   * this page holds so the ring, the panel and the small-window notice all move together.
   *
   * Compaction settings are re-read by the engine at every compaction checkpoint, so this
   * applies to the conversation on screen without waiting for a rotation. Rejecting rather than
   * swallowing the failure is what keeps the dialog open on the value the user typed.
   */
  const onChangeCompactionLimit = useCallback(
    async (to: number): Promise<void> => {
      // Both ways to change it show only once the threshold is known.
      if (projectId === null || agentId === null || scope === null) return;
      if (compactionLimit === undefined) return;
      await changeCompactionLimit({
        projectId,
        agentId,
        machineId,
        from: compactionLimit,
        to,
        onSaved: (tokens) => {
          // Undo can come after the page went on to a conversation of another Agent: the value
          // goes to the Agent it was changed for, and the next visit starts from it.
          const before = lastAgentSettings.get(userId, scope);
          const read = { thinkingLevel: before?.thinkingLevel ?? "", compactionLimit: tokens };
          lastAgentSettings.set(userId, scope, read);
          setHeld((now) => (now?.scope === scope ? scoped(scope, read) : now));
          refresher.current?.refresh(true);
        },
      });
    },
    [userId, projectId, agentId, machineId, scope, compactionLimit],
  );

  return {
    agentThinkingLevel: settings?.thinkingLevel ?? "",
    compactionLimit,
    /** Nothing more is on its way: they were read, or can't be; a refusal is an answer. */
    agentSettingsRead:
      settings !== null || failedFor === scope || (!reachable && link !== "unknown"),
    onChangeCompactionLimit,
  };
}
