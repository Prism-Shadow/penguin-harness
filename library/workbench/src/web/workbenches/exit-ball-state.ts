/**
 * Where the full-page workbench's exit ball rests: one browser preference, shared by every full-page workbench and never carried to the account
 * (lib/install-scope.ts registers the key as this browser's). The value is one JSON object,
 * `{"side":"left","ratio":0.8}` (`ratio` from 0 at the top of the page to 1 at the bottom: the kit
 * `FloatingBall`'s `y`). The ball could be put away once, and a value stored then also says
 * `tucked`: that is not read, as the ball is the way out and always in sight. Reading falls back to its first place on anything unusable, and
 * neither reading nor writing ever throws: blocked or full storage only costs persistence.
 */
/** Which edge the ball rests on, and how far down (0 top, 1 bottom). */
export interface FloatingBallPlacement {
  side: "left" | "right";
  ratio: number;
}

/** A stored value read as a placement; null for anything that is not one. */
function coerceFloatingBallPlacement(value: unknown): FloatingBallPlacement | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { side, ratio } = value as Record<string, unknown>;
  if (side !== "left" && side !== "right") return null;
  if (typeof ratio !== "number" || !Number.isFinite(ratio)) return null;
  return { side, ratio: Math.min(1, Math.max(0, ratio)) };
}

export const EXIT_BALL_KEY = "penguin.workbench.exitBall";

/**
 * Low on the left edge. An app has its settings and the send button of its message box on the
 * right, and in a narrow window that box fills the bottom from edge to edge.
 */
export const DEFAULT_EXIT_BALL: FloatingBallPlacement = { side: "left", ratio: 0.8 };

/** The storage the ball reads and writes — localStorage, or a stub in tests. */
export type ExitBallStorage = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): ExitBallStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // the accessor itself throws where site data is blocked
  }
}

/** Stored text read back as a placement; null for anything that is not one. */
export function parseExitBall(raw: string | null | undefined): FloatingBallPlacement | null {
  if (raw === null || raw === undefined) return null;
  try {
    return coerceFloatingBallPlacement(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** The stored placement, or its first place when nothing usable is stored. */
export function readExitBall(
  storage: ExitBallStorage | null = defaultStorage(),
): FloatingBallPlacement {
  try {
    return parseExitBall(storage?.getItem(EXIT_BALL_KEY)) ?? DEFAULT_EXIT_BALL;
  } catch {
    return DEFAULT_EXIT_BALL;
  }
}

export function writeExitBall(
  placement: FloatingBallPlacement,
  storage: ExitBallStorage | null = defaultStorage(),
): void {
  const { side, ratio } = placement;
  try {
    storage?.setItem(EXIT_BALL_KEY, JSON.stringify({ side, ratio }));
  } catch {
    // Private-mode or full storage only costs persistence; this page still follows the ball.
  }
}
