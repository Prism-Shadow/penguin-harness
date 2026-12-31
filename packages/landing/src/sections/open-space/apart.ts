/**
 * The window taken apart: where each piece belongs in the photographed window (px of it), and
 * where it stands in space while the window is open. `open` 1 is the exploded view, 0 the closed
 * window, and a little over 1 the pieces still on their way in.
 */
import { clamp, smooth } from "../../lib/space";
import type { Camera, Point } from "../../lib/space";

/** The photograph's size, px. */
export const WINDOW = { width: 1200, height: 750 } as const;

export interface Piece {
  /** What it is cut from the photograph. */
  cut: { x: number; y: number; width: number; height: number };
  /** Its seat in the closed view; the place it was cut from, unless said otherwise. */
  seat?: { x: number; y: number };
  /** How far off its seat it stands in the open view. */
  away: Point;
}

export const NAMES = ["sidebar", "chat", "app", "evaluation"] as const;
export type PieceName = (typeof NAMES)[number];

export interface View {
  /** The closed view's size, px. */
  width: number;
  height: number;
  pieces: Partial<Record<PieceName, Piece>>;
  pitch: number;
  yaw: number;
  /** How far the open view steps back and aside, px. */
  back: number;
  aside: number;
}

/** The whole window, taken apart along its seams. */
export const WIDE: View = {
  ...WINDOW,
  pieces: {
    sidebar: { cut: { x: 0, y: 0, width: 240, height: 750 }, away: { x: -94, y: 5, z: 40 } },
    chat: { cut: { x: 240, y: 0, width: 480, height: 750 }, away: { x: -134, y: 9, z: 130 } },
    app: { cut: { x: 720, y: 0, width: 480, height: 750 }, away: { x: -92, y: 13, z: 230 } },
    evaluation: {
      cut: { x: 244, y: 358, width: 470, height: 206 },
      away: { x: 548, y: -104, z: 420 },
    },
  },
  pitch: 6,
  yaw: -12,
  back: 90,
  aside: -6,
};

/** On a phone: what matters of each pane, one under the other, large enough to read. */
export const NARROW: View = {
  width: 480,
  height: 706,
  pieces: {
    chat: {
      cut: { x: 240, y: 62, width: 480, height: 250 },
      seat: { x: 0, y: 0 },
      away: { x: -10, y: 0, z: 20 },
    },
    app: {
      cut: { x: 720, y: 46, width: 480, height: 222 },
      seat: { x: 0, y: 264 },
      away: { x: 14, y: -6, z: 90 },
    },
    evaluation: {
      cut: { x: 242, y: 358, width: 476, height: 206 },
      seat: { x: 2, y: 500 },
      away: { x: -8, y: -14, z: 160 },
    },
  },
  pitch: 5,
  yaw: -11,
  back: 170,
  aside: 0,
};

/** A piece's place at `open`. */
export const placeOf = ({ cut, seat = cut, away }: Piece, open: number): Point => ({
  x: seat.x + away.x * open,
  y: seat.y + away.y * open,
  z: away.z * open,
});

/** The camera over a stage `width` px wide: turned while the window is open, square when closed. */
export function cameraAt(
  view: View,
  width: number,
  scale: number,
  top: number,
  open: number,
): Camera {
  return {
    x: width / 2 + view.aside * open,
    y: top + 200 * scale,
    z: -view.back * clamp(open),
    pitch: view.pitch * open,
    yaw: view.yaw * open,
    scale,
    pivot: { x: view.width / 2, y: 200, z: 0 },
  };
}

/** How open the window is once the reader has scrolled `progress` of the way to it. */
export const openAt = (progress: number) => 1 - smooth(progress);
