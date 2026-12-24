/** Where a panel can lie over the page without hiding what belongs to the choice. */

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Room {
  side: "left" | "right";
  top: number;
  height: number;
}

/** Lower than this a panel says too little: then it covers something rather than shrink more. */
export const LEAST = 260;
const GAP = 8;

/** The highest free stretch along either edge of `view`, `width` wide; the right one if equal. */
export function roomFor(marked: readonly Box[], view: Box, width: number): Room {
  const along = (side: Room["side"]): Room => {
    const taken = marked
      .filter(({ left, right, top, bottom }) => {
        const beside = side === "left" ? left < view.left + width : right > view.right - width;
        return beside && bottom > view.top && top < view.bottom;
      })
      .sort((a, b) => a.top - b.top);
    let best: Room = { side, top: view.top, height: 0 };
    let from = view.top;
    for (const { top, bottom } of [...taken, { top: view.bottom + GAP, bottom: view.bottom }]) {
      const height = top - GAP - from;
      if (height > best.height) best = { side, top: from, height };
      from = Math.max(from, bottom + GAP);
    }
    return best;
  };
  const right = along("right");
  const left = along("left");
  const best = left.height > right.height ? left : right;
  return best.height >= LEAST
    ? best
    : { side: best.side, top: view.top, height: view.bottom - view.top };
}
