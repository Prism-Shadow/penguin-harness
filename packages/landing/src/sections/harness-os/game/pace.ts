/**
 * Keeps the picture fluent on the machine it runs on. It watches how long frames take, lowers the
 * quality a step at a time while they take too long, and says so when even the lowest is too slow.
 */

export interface Quality {
  /** Device pixels per CSS pixel, at most, and pixels of the whole picture, at most. */
  ratio: number;
  pixels: number;
  /** Samples per pixel along edges. */
  samples: number;
  /** Looks along the smear of the lens. */
  taps: number;
  /** Share of the rain that is drawn. */
  rain: number;
}

export const QUALITIES: readonly Quality[] = [
  { ratio: 2, pixels: 2_000_000, samples: 4, taps: 7, rain: 1 },
  { ratio: 1.5, pixels: 1_100_000, samples: 4, taps: 5, rain: 0.8 },
  { ratio: 1.15, pixels: 620_000, samples: 2, taps: 4, rain: 0.6 },
  { ratio: 0.8, pixels: 330_000, samples: 0, taps: 3, rain: 0.4 },
];

/** Frames that are looked at together, or as many as come in a time, in ms, and no fewer than. */
const WINDOW = 24;
const WAIT = 700;
const FEWEST = 6;
/** Longer than this, in ms, and the next quality is tried: anything under some 48 a second. */
const SLOW = 21;
/** At the lowest quality still slower than this: no game here. */
const HOPELESS = 60;

/** Fluent looks in a row, some three seconds, before a better picture gets another chance. */
const FLUENT = 8;
/** Hopeless looks in a row before the game goes: a page that is still starting is slow, too. */
const PATIENCE = 3;

export class Pace {
  level = 0;
  private frames: number[] = [];
  /** What a frame took one step higher, while the last step down is on trial. */
  private before: number | null = null;
  private from = 0;
  private settled = false;
  private fluent = 0;
  private hopeless = 0;
  /** How often each quality was too slow: the second time is the last. */
  private failed = QUALITIES.map(() => 0);

  /** Forgets what it saw, after a pause that was not the machine's fault. */
  rest() {
    this.frames = [];
  }

  /** Takes the time since the last frame, in ms, and says what to do about it. */
  frame(ms: number): "keep" | "change" | "stop" {
    if (this.settled) return "keep";
    // A single long gap is a tab coming back or another part of the page at work.
    if (ms > 1000) return "keep";
    this.frames.push(ms);
    const { length } = this.frames;
    const waited = this.frames.reduce((sum, one) => sum + one, 0);
    if (length < WINDOW && (length < FEWEST || waited < WAIT)) return "keep";
    const middle = [...this.frames].sort((a, b) => a - b)[length >> 1]!;
    this.frames = [];
    return middle <= SLOW ? this.good() : this.slow(middle);
  }

  private good() {
    this.before = null;
    this.hopeless = 0;
    this.fluent += 1;
    if (this.fluent < FLUENT || this.level === 0 || this.failed[this.level - 1]! > 1) return "keep";
    this.fluent = 0;
    this.level -= 1;
    return "change";
  }

  private slow(middle: number) {
    this.fluent = 0;
    if (this.before !== null && middle > this.before * 0.9 && middle < 40) {
      // Lower quality made no difference: the browser itself draws no faster (battery saving).
      this.settled = true;
      this.level = this.from;
      return "change";
    }
    const last = QUALITIES.length - 1;
    if (this.level === last) {
      this.hopeless = middle > HOPELESS ? this.hopeless + 1 : 0;
      return this.hopeless < PATIENCE ? "keep" : "stop";
    }
    this.failed[this.level]! += 1;
    this.from = this.level;
    // Far too slow: do not walk down step by step.
    this.level = Math.min(last, this.level + (middle > 45 ? 2 : 1));
    this.before = middle;
    return "change";
  }
}

/** The picture's size in device pixels for a box in CSS pixels. */
export function sizeOf({ ratio, pixels }: Quality, width: number, height: number, screen: number) {
  const scale = Math.min(ratio, screen, Math.sqrt(pixels / (width * height)));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))] as const;
}
