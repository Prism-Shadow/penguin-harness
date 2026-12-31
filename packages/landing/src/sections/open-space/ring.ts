/**
 * The RSI Loop as a place: five stations on a circle on the floor, and a camera that goes round
 * with the run. Everything is a pure function of the scroll, so scrolling back plays it back.
 */
import { clamp, smooth } from "../../lib/space";
import type { Point } from "../../lib/space";

export const STATIONS = ["try", "score", "improve", "retest", "better"] as const;
export type Station = (typeof STATIONS)[number];

/** The share of a station's stretch in which the picture stands still, to be read. */
const REST = 0.62;
/** What is left at the end for the ring to close, in stations. */
const CLOSING = 0.35;

/**
 * Where the run is on the ring, in stations; which place the camera faces; and how far the run is
 * into its rest there (0 to 1). They part only at the end: the new version stays in front while
 * the run goes on to where it began.
 */
export function runAt(progress: number): { run: number; at: number; rest: number } {
  const last = STATIONS.length - 1;
  const way = clamp(progress) * (last + REST + CLOSING);
  const station = Math.min(last, Math.floor(way));
  const local = way - station;
  const rest = clamp(local / REST);
  if (station === last) return { run: last + smooth((local - REST) / CLOSING), at: last, rest };
  const at = station + smooth((local - REST) / (1 - REST));
  return { run: at, at, rest };
}

const TURN = (2 * Math.PI) / STATIONS.length;

/** A place on the ring as the run sees it from `at`: 0 is in front of the camera. */
export function onRing(place: number, at: number, radius: number): Point {
  const angle = (place - at) * TURN;
  return { x: Math.sin(angle) * radius, y: 0, z: (Math.cos(angle) - 1) * radius };
}

/** How far back a place is, 0 in front to 1 on the far side. */
export const depthOf = (place: number, at: number) => (1 - Math.cos((place - at) * TURN)) / 2;
