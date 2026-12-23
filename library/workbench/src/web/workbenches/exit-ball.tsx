/**
 * The full-page workbench's exit: the kit's `FloatingBall` with the exit-full-screen glyph, under
 * the window band. It rests in the bottom-right corner until the reader drags it to the other edge
 * or tucks it away there; that placement is this browser's preference (exit-ball-state.ts), read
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
  /** What the edge handle of a tucked ball is called. */
  showLabel: string;
  onExit: () => void;
}

export function WorkbenchExitBall({ label, showLabel, onExit }: WorkbenchExitBallProps) {
  const [placement, setPlacement] = useState(() => readExitBall());
  return (
    <FloatingBall
      className="top-(--window-band-height,0px)"
      data-testid="workbench-exit-ball"
      showLabel={showLabel}
      value={{ side: placement.side, y: placement.ratio, tucked: placement.tucked }}
      onValueChange={({ side, y, tucked }) => {
        const next = { side, ratio: y, tucked };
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
