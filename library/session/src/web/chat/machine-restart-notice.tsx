/**
 * The line above a conversation's composer while the machine it runs on needs a restart: its
 * history loads, and the replies it writes from now on do not arrive until that machine runs this
 * server's version — the stream behind them keeps asking, and opens once it does. Its action opens
 * the Machines page, where the machine's card says the same and its dialog offers the Restart,
 * the Update and the reinstall.
 *
 * Its own component, reading the machines account itself: the chat page does not re-render on
 * every change to the machines list, a running job's log lines among them.
 */
import { useNavigate } from "react-router";
import { Alert, AlertAction, AlertDescription, Button } from "@prismshadow/penguin-kit";
import { RotateCwIcon } from "lucide-react";
import { S, useMachines } from "@prismshadow/penguin-web/internal";

import { machineRestartNeeded } from "./machine-away";

export function MachineRestartNotice({ machineId }: { machineId: string }) {
  const machines = useMachines();
  const navigate = useNavigate();
  const machine = machineRestartNeeded(machines.state, machineId);
  if (machine === null) return null;
  const words = S.chat.machineRestartNeeded;
  return (
    <Alert variant="warning" role="status" className="mb-2">
      <RotateCwIcon />
      <AlertDescription>{words.body(machine.alias)}</AlertDescription>
      <AlertAction>
        <Button type="button" size="xs" variant="outline" onClick={() => navigate("/machines")}>
          {words.open}
        </Button>
      </AlertAction>
    </Alert>
  );
}
