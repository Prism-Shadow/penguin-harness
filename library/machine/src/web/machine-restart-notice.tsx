/**
 * The line above a conversation's composer while the machine it runs on needs a restart: its
 * history loads, and the replies it writes from now on do not arrive until that machine runs this
 * server's version — the stream behind them keeps asking, and opens once it does. Its action opens
 * the Machines page, where the machine's card says the same and its dialog offers the Restart,
 * the Update and the reinstall.
 *
 * Its own component, reading the machines account itself: the chat page does not re-render on
 * every change to the machines list, a running job's log lines among them. A conversation on this
 * server (machineId null) has nothing to say.
 */
import { useNavigate } from "react-router";
import { Notice } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { useMachines } from "./machines-account";
import type { ComposerNoticeProps } from "@prismshadow/penguin-web-plugin";

import { machineRestartNeeded } from "./machine-away";

export function MachineRestartNotice({ machineId }: ComposerNoticeProps) {
  const machines = useMachines();
  const navigate = useNavigate();
  const machine = machineId !== null ? machineRestartNeeded(machines.state, machineId) : null;
  if (machine === null) return null;
  const words = S.chat.machineRestartNeeded;
  return (
    <Notice
      tone="attention"
      role="status"
      className="mb-2"
      action={{ label: words.open, onClick: () => navigate("/machines") }}
    >
      {words.body(machine.alias)}
    </Notice>
  );
}
