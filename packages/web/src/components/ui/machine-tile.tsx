/**
 * What stands before a machine's name: the server icon on a small tile in the machine's own color. The
 * same machine is listed under many Agents and in several places, always in one color, and up to four
 * machines of a Project have a color each (`kindColorsOf`). The name beside the tile says which it is.
 * This server's own tile is grey.
 */
import { useMemo } from "react";
import {
  IconTile,
  ItemMedia,
  kindColorOf,
  kindColorsOf,
  type KindColor,
} from "@prismshadow/penguin-kit";
import { ServerIcon } from "lucide-react";
import { useMachines } from "../../state/machines";

/** A machine's color, by its `machineId`, or its entry's id while nothing is installed on it; none for this server (null). */
function useMachineColor(id: string | null): KindColor | undefined {
  const { state } = useMachines();
  const colors = useMemo(
    () =>
      kindColorsOf(
        (state?.machines ?? [])
          .filter((machine) => !machine.local)
          .map((machine) => machine.machineId ?? machine.id)
          .sort(),
      ),
    [state],
  );
  return id === null ? undefined : (colors.get(id) ?? kindColorOf(id));
}

/** Before a machine's name, within a line or a heading. */
export function MachineTile({ id }: { id: string | null }) {
  return (
    <IconTile size={20} color={useMachineColor(id)}>
      <ServerIcon className="size-3" />
    </IconTile>
  );
}

/** The same mark as what leads a machine's own row. */
export function MachineMedia({ id }: { id: string | null }) {
  return (
    <ItemMedia variant="icon" color={useMachineColor(id)}>
      <ServerIcon />
    </ItemMedia>
  );
}
