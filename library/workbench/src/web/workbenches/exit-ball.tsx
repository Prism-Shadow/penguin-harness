/**
 * The full-page workbench's exit: the UI package's `FloatingBall` with the exit-full-screen glyph,
 * under the window band. It rests in the bottom-right corner until the reader drags it to the
 * other edge or tucks it away there; that placement is this browser's preference
 * (exit-ball-state.ts), read once on mount and written on every change the reader makes.
 *
 * On a page as narrow as a phone's it is tucked away each time the page opens, whatever was
 * stored: an app's own "Add" or "Save" stands along the bottom there, and the ball would lie on
 * it. The handle is wider there, as a finger presses it.
 */
import { useState } from "react";
import { FloatingBall, GlyphIcon, ICONS, ICON_SIZE } from "@prismshadow/penguin-ui";
import { S, useNarrow } from "@prismshadow/penguin-web/internal";
import { readExitBall, writeExitBall } from "./exit-ball-state";

/** The tucked handle's width on a narrow page (px): the least a finger finds. */
const NARROW_HANDLE_WIDTH = 24;

export interface WorkbenchExitBallProps {
  /** The exit's name: the ball's accessible name and hover hint. */
  label: string;
  onExit: () => void;
}

export function WorkbenchExitBall({ label, onExit }: WorkbenchExitBallProps) {
  const narrow = useNarrow();
  const [placement, setPlacement] = useState(() => {
    const stored = readExitBall();
    return narrow ? { ...stored, tucked: true } : stored;
  });
  return (
    <FloatingBall
      surface="accent"
      placement={placement}
      onChange={(next) => {
        writeExitBall(next);
        setPlacement(next);
      }}
      onActivate={onExit}
      glyph={<GlyphIcon d={ICONS.cornersIn} size={ICON_SIZE.launcherEntry} />}
      label={label}
      tuckLabel={S.workbenches.exitBallTuck}
      showLabel={S.workbenches.exitBallShow}
      handleWidth={narrow ? NARROW_HANDLE_WIDTH : undefined}
      areaTop="var(--window-band-height, 0px)"
      testId="workbench-exit-ball"
    />
  );
}
