/**
 * The circuit board's drawing, in px: where the interface and the ten chips stand, and the traces
 * between their pins. On a wide board five chips stand above the interface and five below it; on a
 * narrow one the interface stands upright and five chips stand on each side of it. Traces run
 * straight or at 45° and never cross.
 */
export type Point = readonly [x: number, y: number];

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The side of a chip that faces the interface; lifted out, the chip moves the other way. */
export type Facing = "down" | "up" | "right" | "left";

export interface Place extends Box {
  facing: Facing;
  /** Its traces, each from its pin to the interface. */
  traces: readonly (readonly Point[])[];
}

export interface Board {
  width: number;
  height: number;
  across: boolean;
  hub: Box;
  places: readonly Place[];
}

/** From pin to pin, along a chip and along the interface. */
export const PITCH = 8;
/** How far a pin stands out of its chip. */
export const PIN = 6;
/** Below this, five chips do not fit side by side. */
const ACROSS_FROM = 680;

const PER_SIDE = 5;

/** `n` places around 0, a pitch apart. */
const around = (n: number): number[] =>
  Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * PITCH);
const toMultiple = (value: number, of: number): number => Math.round(value / of) * of;

function wide(width: number): Board {
  const height = 416;
  const edge = width < 900 ? 26 : 32;
  const chip = {
    width: Math.min(176, toMultiple((width - 2 * edge) / PER_SIDE - 20, 16)),
    height: 58,
  };
  const step = (width - 2 * edge - chip.width) / (PER_SIDE - 1);
  const middle = { x: width / 2, y: height / 2 };
  const hub = { width: toMultiple(2 * step + 8, 16), height: 120 };
  const pins = around(6);
  const top = Array.from({ length: PER_SIDE }, (_, i): Place => {
    const x = edge + chip.width / 2 + i * step;
    const from = edge + chip.height + PIN;
    const rim = middle.y - hub.height / 2 - PIN;
    const side = Math.sign(i - 2);
    const traces = pins.map((pin, p): Point[] => {
      const start: Point = [x + pin, from];
      if (side === 0) return [start, [x + pin, rim]];
      if (Math.abs(i - 2) === 1) {
        // Over the interface: a short way aside.
        const end = middle.x + side * toMultiple(step - 32, PITCH) + pin;
        const aside = Math.abs(end - start[0]);
        const turn = from + (rim - from - aside) / 2;
        return [start, [start[0], turn], [end, turn + aside], [end, rim]];
      }
      // Beyond it: down, and into its end. The pin nearest to it turns first, so none cross.
      const nth = side < 0 ? pins.length - 1 - p : p;
      const lane = middle.y - 48 + nth * PITCH;
      const bend = 14;
      return [
        start,
        [start[0], lane - bend],
        [start[0] - side * bend, lane],
        [middle.x + side * (hub.width / 2 + PIN), lane],
      ];
    });
    return { x: x - chip.width / 2, y: edge, ...chip, facing: "down", traces };
  });
  const bottom = top.map((place): Place => ({
    ...place,
    y: height - place.y - place.height,
    facing: "up",
    traces: place.traces.map((trace) => trace.map(([x, y]): Point => [x, height - y])),
  }));
  return {
    width,
    height,
    across: true,
    hub: { x: middle.x - hub.width / 2, y: middle.y - hub.height / 2, ...hub },
    places: [...top, ...bottom],
  };
}

function narrow(width: number): Board {
  const edge = 18;
  const gap = 22;
  const top = 46;
  const chip = {
    width: Math.min(150, Math.floor((width - 2 * edge - 56 - 2 * gap) / 2)),
    height: 64,
  };
  const step = 80;
  const hub = { width: 56, height: toMultiple(4 * step + chip.height, 16) };
  const height = top + hub.height + 16;
  const middle = width / 2;
  const pins = around(4);
  const left = Array.from({ length: PER_SIDE }, (_, i): Place => {
    const y = top + i * step;
    const from = middle - hub.width / 2 - gap + PIN;
    const rim = middle - hub.width / 2 - PIN;
    // Towards the middle of the interface, by a pitch.
    const aside = Math.sign(2 - i) * PITCH;
    const turn = from + (rim - from - Math.abs(aside)) / 2;
    const traces = pins.map((pin): Point[] => {
      const at = y + chip.height / 2 + pin;
      return aside === 0
        ? [
            [from, at],
            [rim, at],
          ]
        : [
            [from, at],
            [turn, at],
            [turn + Math.abs(aside), at + aside],
            [rim, at + aside],
          ];
    });
    return { x: from - PIN - chip.width, y, ...chip, facing: "right", traces };
  });
  const right = left.map((place): Place => ({
    ...place,
    x: width - place.x - place.width,
    facing: "left",
    traces: place.traces.map((trace) => trace.map(([x, y]): Point => [width - x, y])),
  }));
  return {
    width,
    height,
    across: false,
    hub: { x: middle - hub.width / 2, y: top, ...hub },
    places: [...left, ...right],
  };
}

export function layBoard(width: number): Board {
  return width >= ACROSS_FROM ? wide(width) : narrow(width);
}

export function pathOf(trace: readonly Point[]): string {
  return `M${trace.map(([x, y]) => `${x} ${y}`).join("L")}`;
}

/** Each corner of a trace with its share of the way, for a light that runs along it evenly. */
export function wayAlong(trace: readonly Point[]): { at: Point; share: number }[] {
  let sum = 0;
  const lengths = trace.map(([x, y], i) => {
    const before = trace[i - 1];
    if (before) sum += Math.hypot(x - before[0], y - before[1]);
    return sum;
  });
  return trace.map((at, i) => ({ at, share: sum ? lengths[i]! / sum : 0 }));
}
