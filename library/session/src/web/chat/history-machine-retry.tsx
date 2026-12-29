import { api, toastApiError, useMachines } from "@prismshadow/penguin-web/internal";
import { retryStatus } from "@prismshadow/penguin-web/internal-hub";
import type { MachineAway } from "./machine-away";
import { RetryRow, type RetryPress } from "./body/transcript-parts";

/**
 * The machine's retry: its attempt, the countdown, and what can be pressed. `rest`: the press in
 * place of Stop retrying once nothing runs. `reason`: the last failure.
 */
export function HistoryMachineRetry({
  projectId,
  away,
  rest = null,
  reason = true,
}: {
  projectId: string | null;
  away: MachineAway;
  rest?: RetryPress | null;
  reason?: boolean;
}) {
  const machines = useMachines();
  if (!away.retry || !away.machine || !projectId) return null;
  const entry = away.machine;
  const ask = async (send: typeof api.reconnectMachine) => {
    try {
      machines.accept(await send(projectId, entry.id));
    } catch (err) {
      toastApiError(err);
      throw err;
    }
  };
  const row = retryStatus(away.retry, {
    onRetry: () => ask(api.reconnectMachine),
    onStop: () => ask(api.stopReconnectingMachine),
    held: false,
    size: "sm",
    ...(reason ? {} : { reason: null }),
  });
  return (
    <RetryRow
      {...row}
      secondary={row.secondary ?? (away.retry.offers.stop ? null : rest)}
      centered
    />
  );
}
