/**
 * The world the map is drawn on: land as dots, and where on it everything stands. A place is a
 * column and a row of the dots.
 */
export const COLUMNS = 112;
export const ROWS = 50;

/**
 * Land, one row of dots to a line, a hexadecimal digit to four dots. Made from Natural Earth's
 * 1:110m land (public domain) in Miller's projection, from 77° N to 55° S; every other row is
 * half a dot to the right.
 */
const LAND = `
  0003a511fffc000000c01f000000
  000042e03ffc00000201fe000000
  000395681ffc00000403fff80000
  0001f6fc0ff80000047ffffbf008
  3f9efb2707f8001e00bfffffffb0
  7fffffeb0fc0007fafeffffffffc
  ffffffc28f87007f7fffffffffff
  3fffff630f0201fffffffffffff0
  7fffff0c070003cfffffffffffe0
  30fffe0e000003c7fffffffff800
  181fff07800010cfffffffff0300
  401fffcfc000101ffffffffe0600
  001fffefe0003bffffffffffc000
  000fffffe00007ffffffffff0000
  0003ffff30001fffffffffff0000
  0003ffff80000f7ce7fffffe0000
  0003fffe00003cbc37fffffe4000
  0007fff800003067f7fffff88000
  0003fff800003057f3ffffe88000
  0001fff000003f00ffffffc30000
  0000ffe000003fd8ffffffe00000
  0000fc2000007fffefffffc00000
  00001c100000fffff1ffffc00000
  00001c200001fffffe3fff800000
  00000e820000ffff3e0f3d000000
  000007800001ffffb81c3c200000
  000000600000fffff00c0e100000
  000000478000fffff00804200000
  0000001fe0007ffff00000000000
  0000000ff00001ffe00028800000
  0000000ff80000ffe00009e00000
  0000001ffc0001ff800009810000
  0000001fffc0007f80000400c000
  0000000fff8000ff80000070a000
  00000007ff80007f800000024000
  00000007ff0000ff9000001e4080
  00000001ff0000ff1000001fe008
  00000003ff00007e2000007fe000
  00000001fc00007f300000fff000
  00000003f800007e000000fff000
  00000003f800003c0000007ff800
  00000003f000003800000063f000
  00000003e000000000000000f000
  00000007c0000000000000000010
  0000000300000000000000002010
  0000000700000000000000000040
  0000000700000000000000000040
  0000000600000000000000000000
  0000000620000000000000000000
  0000000600000000000000000000
`;

/** One path of all the dots, each a line of no length with round ends. */
export const LAND_PATH = LAND.trim()
  .split(/\s+/)
  .flatMap((line, row) =>
    [...line].flatMap((digit, at) =>
      [8, 4, 2, 1].flatMap((bit, dot) =>
        parseInt(digit, 16) & bit ? `M${at * 4 + dot + 0.5 + (row % 2) / 2} ${row + 0.5}h0` : [],
      ),
    ),
  )
  .join("");

export interface Spot {
  x: number;
  y: number;
}

/** The Agent engine: every route begins here. */
export const HUB: Spot = { x: 48.5, y: 22 };

export const CITIES: Record<string, Spot> = {
  "capabilities/machines": { x: 7, y: 6.5 },
  "capabilities/project": { x: 21, y: 7.5 },
  "capabilities/agent": { x: 12, y: 12 },
  "capabilities/workspace": { x: 24, y: 14 },
  "capabilities/session": { x: 18, y: 19 },
  "capabilities/chat": { x: 30, y: 30 },
  "capabilities/a2ui": { x: 33, y: 37 },
  "capabilities/search": { x: 60, y: 30 },
  "capabilities/multimodal": { x: 58, y: 37 },
  "capabilities/model": { x: 54, y: 11.5 },
  "capabilities/plugins": { x: 66, y: 7 },
  "capabilities/app-center": { x: 83, y: 6 },
  "capabilities/cost": { x: 68, y: 13 },
  "capabilities/resources": { x: 85, y: 12 },
  "capabilities/file-browser": { x: 63, y: 19 },
  "capabilities/terminal": { x: 78, y: 18.5 },
  "capabilities/trigger": { x: 91, y: 18 },
  "capabilities/browser": { x: 79, y: 25 },
  "capabilities/world": { x: 92, y: 38 },
};

/** Where the name of each group stands. */
export const REGIONS: Record<string, Spot> = {
  "capabilities/manage": { x: 9, y: 2 },
  "capabilities/talk": { x: 27, y: 26 },
  "capabilities/tools": { x: 59, y: 26 },
  "capabilities/extensions": { x: 73, y: 2 },
};

/** A flight between two places, in dots: it bends away from the equator, more the farther. */
export function flight(from: Spot, to: Spot): string {
  const far = Math.hypot(to.x - from.x, to.y - from.y);
  const bend = far * 0.22 * (from.y + to.y > 52 ? 1 : -1);
  return `M${from.x} ${from.y}Q${(from.x + to.x) / 2} ${(from.y + to.y) / 2 + bend} ${to.x} ${to.y}`;
}
