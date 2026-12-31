/**
 * The full-page workbench's exit: the kit's `FloatingBall` with the exit-full-screen glyph, under
 * the window band. It rests low on the left edge until the reader drags it somewhere else
 * along either edge, and can't be put away: it is the way out. That placement is this browser's preference (exit-ball-state.ts), read
 * once on mount and written on every change the reader makes.
 */
import { useState } from "react";
import {
  FloatingBall,
  FloatingBallTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { Minimize2Icon } from "lucide-react";
import { readExitBall, writeExitBall } from "./exit-ball-state";

export interface WorkbenchExitBallProps {
  /** The exit's name: the ball's accessible name and hover hint. */
  label: string;
  onExit: () => void;
}

export function WorkbenchExitBall({ label, onExit }: WorkbenchExitBallProps) {
  const [placement, setPlacement] = useState(() => readExitBall());
  return (
    <FloatingBall
      className="style-penguin top-(--window-band-height,0px)"
      data-testid="workbench-exit-ball"
      tuckable={false}
      value={{ side: placement.side, y: placement.ratio, tucked: false }}
      onValueChange={({ side, y }) => {
        const next = { side, ratio: y };
        writeExitBall(next);
        setPlacement(next);
      }}
    >
      <Tooltip>
        <TooltipTrigger render={<FloatingBallTrigger aria-label={label} onClick={onExit} />}>
          <Minimize2Icon />
        </TooltipTrigger>
        <TooltipContent side={placement.side === "left" ? "right" : "left"}>{label}</TooltipContent>
      </Tooltip>
    </FloatingBall>
  );
}
