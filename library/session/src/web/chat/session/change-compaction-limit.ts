/**
 * Changes an Agent's compaction threshold from its conversation: the context panel's cutter, and
 * the button of the notice about a model that can't hold it. The setting is the Agent's and holds
 * in all its conversations: the toast says so, with Undo to put the old value back.
 */
import { toastSuccess } from "@prismshadow/penguin-ui";
import { S, api, humanizeTokens, toastApiError } from "@prismshadow/penguin-web/internal";

export async function changeCompactionLimit({
  projectId,
  agentId,
  machineId,
  from,
  to,
  onSaved,
}: {
  projectId: string;
  agentId: string;
  machineId: string | null;
  from: number;
  to: number;
  /** Runs after the change, and again after Undo. */
  onSaved: (tokens: number) => void;
}): Promise<void> {
  /** A failure is said here, and thrown on: the cutter's dialog and the notice then stay. */
  const save = async (maxContextLength: number) => {
    try {
      await api.putAgentConfig(
        projectId,
        agentId,
        { config: { compaction: { maxContextLength } } },
        machineId,
      );
    } catch (e) {
      toastApiError(e);
      throw e;
    }
    onSaved(maxContextLength);
  };
  const undo = () =>
    save(from).then(
      () => toastSuccess(S.chat.contextThresholdRestored(humanizeTokens(from))),
      () => {},
    );
  await save(to);
  toastSuccess(S.chat.contextThresholdChanged(humanizeTokens(from), humanizeTokens(to)), {
    action: { label: S.common.undo, onPress: () => void undo() },
  });
}
