/**
 * The world, drawn by hand: where the eight regions lie, read top to bottom from why to how.
 *
 *   what people need       | where they start
 *   what it can do (the largest, the only one whose places are named from afar)
 *   what carries it: libraries | engine | extensions
 *   what keeps it in order: rules | repositories
 *
 * Everything a capability rests on lies right under it, so its thread runs down through the map
 * without crossing another region. One unit is one CSS pixel at the size each plan is drawn for.
 */
import type { RegionId } from "../../../../docs/map/src/types";
import type { Rect, Size } from "./geometry";

export type PlanName = "wide" | "compact" | "narrow";

export interface Plan {
  size: Size;
  regions: Record<RegionId, Rect>;
  /** The height of a region's heading: its name, its number and one line under them. */
  regionHead: number;
  /** The space left and right of what is in a region: its heading's and its places'. */
  regionPad: number;
  /** The capabilities region: its heading's height, and how its groups and their places stand. */
  capabilities: {
    head: number;
    pad: number;
    groupColumns: number;
    groupGap: number;
    groupHead: number;
    tileColumns: number;
    tileGap: number;
  };
}

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

export const PLANS: Record<PlanName, Plan> = {
  wide: {
    size: { w: 1392, h: 690 },
    regions: {
      scenarios: rect(0, 0, 792, 110),
      entrances: rect(792, 0, 600, 110),
      capabilities: rect(0, 110, 1392, 286),
      libraries: rect(0, 396, 464, 188),
      engine: rect(464, 396, 464, 188),
      extensions: rect(928, 396, 464, 188),
      rules: rect(0, 584, 696, 106),
      repositories: rect(696, 584, 696, 106),
    },
    regionHead: 62,
    regionPad: 18,
    capabilities: {
      head: 64,
      pad: 18,
      groupColumns: 4,
      groupGap: 28,
      groupHead: 30,
      tileColumns: 2,
      tileGap: 10,
    },
  },
  compact: {
    size: { w: 976, h: 600 },
    regions: {
      scenarios: rect(0, 0, 548, 96),
      entrances: rect(548, 0, 428, 96),
      capabilities: rect(0, 96, 976, 252),
      libraries: rect(0, 348, 326, 156),
      engine: rect(326, 348, 324, 156),
      extensions: rect(650, 348, 326, 156),
      rules: rect(0, 504, 488, 96),
      repositories: rect(488, 504, 488, 96),
    },
    regionHead: 58,
    regionPad: 18,
    capabilities: {
      head: 48,
      pad: 18,
      groupColumns: 4,
      groupGap: 16,
      groupHead: 26,
      tileColumns: 1,
      tileGap: 2,
    },
  },
  narrow: {
    size: { w: 360, h: 1330 },
    regions: {
      scenarios: rect(0, 0, 360, 104),
      entrances: rect(0, 104, 360, 104),
      capabilities: rect(0, 208, 360, 602),
      libraries: rect(0, 810, 360, 104),
      engine: rect(0, 914, 360, 104),
      extensions: rect(0, 1018, 360, 104),
      rules: rect(0, 1122, 360, 104),
      repositories: rect(0, 1226, 360, 104),
    },
    regionHead: 62,
    regionPad: 16,
    capabilities: {
      head: 74,
      pad: 16,
      groupColumns: 1,
      groupGap: 10,
      groupHead: 28,
      tileColumns: 2,
      tileGap: 4,
    },
  },
};

/** The plan a canvas of this width shows. It follows the canvas, not the room a panel leaves. */
export function planFor(width: number): PlanName {
  if (width < 640) return "narrow";
  return width < 1180 ? "compact" : "wide";
}
