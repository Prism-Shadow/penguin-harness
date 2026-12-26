/**
 * The machine a conversation runs on, in the row under the message box: its mark and its name.
 * Nothing more while all is well; out of reach, a warning mark and its state in words, the last of
 * the row's words to go (the cover over the box says it too). On the home it is a picker (`onPress`).
 */
import { Button } from "@prismshadow/penguin-kit";
import { MonitorIcon, TriangleAlertIcon } from "lucide-react";
import { S, machineLinkWord, type MachineLink } from "@prismshadow/penguin-web/internal";
import { DetailTip } from "./detail-tip";

export function MachineFact({
  name,
  link,
  open,
  onPress,
}: {
  name: string;
  link: MachineLink | null;
  open?: boolean;
  onPress?: () => void;
}) {
  const state = machineLinkWord(link);
  const said = [name, state].filter(Boolean).join(", ");
  const words = (
    <>
      {state === null ? (
        <MonitorIcon aria-hidden />
      ) : (
        <TriangleAlertIcon aria-hidden className="text-warning-mark" />
      )}
      <span data-leave="1" className="max-w-40 truncate">
        {name}
      </span>
      {state !== null && <span data-leave="8">{state}</span>}
    </>
  );
  return (
    <DetailTip name={said} does={S.chat.start.machine}>
      {onPress ? (
        <Button
          type="button"
          variant="ghost"
          data-slot="session-machine"
          aria-label={S.chat.start.machinePill(said)}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={onPress}
        >
          {words}
        </Button>
      ) : (
        <span data-slot="session-machine">
          <span className="sr-only">{S.chat.start.machine}: </span>
          {words}
        </span>
      )}
    </DetailTip>
  );
}
