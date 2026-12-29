/**
 * How the docks' old header, menus and tiles draw a panel's icon: as a component, at a size of
 * theirs. A panel that nothing has registered yet has none of its own and gets the puzzle piece.
 */
import type { ReactNode } from "react";
import { PuzzleIcon } from "lucide-react";
import type { DockPanelDefinition } from "./panel-registry";

export function drawnAt(
  Icon: DockPanelDefinition["icon"] | undefined = PuzzleIcon,
  size: number,
): ReactNode {
  return (
    <span aria-hidden className="grid *:size-full" style={{ width: size, height: size }}>
      <Icon />
    </span>
  );
}
