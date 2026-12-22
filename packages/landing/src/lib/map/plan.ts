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
    size: { w: 1392, h: 640 },
    regions: {
      scenarios: rect(0, 0, 792, 112),
      entrances: rect(792, 0, 600, 112),
      capabilities: rect(0, 112, 1392, 284),
      libraries: rect(0, 396, 464, 146),
      engine: rect(464, 396, 464, 146),
      extensions: rect(928, 396, 464, 146),
      rules: rect(0, 542, 696, 98),
      repositories: rect(696, 542, 696, 98),
    },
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
    size: { w: 976, h: 564 },
    regions: {
      scenarios: rect(0, 0, 548, 92),
      entrances: rect(548, 0, 428, 92),
      capabilities: rect(0, 92, 976, 256),
      libraries: rect(0, 348, 326, 124),
      engine: rect(326, 348, 324, 124),
      extensions: rect(650, 348, 326, 124),
      rules: rect(0, 472, 488, 92),
      repositories: rect(488, 472, 488, 92),
    },
    capabilities: {
      head: 55,
      pad: 18,
      groupColumns: 4,
      groupGap: 16,
      groupHead: 26,
      tileColumns: 1,
      tileGap: 2,
    },
  },
  narrow: {
    size: { w: 360, h: 1356 },
    regions: {
      scenarios: rect(0, 0, 360, 104),
      entrances: rect(0, 104, 360, 104),
      capabilities: rect(0, 208, 360, 628),
      libraries: rect(0, 836, 360, 104),
      engine: rect(0, 940, 360, 104),
      extensions: rect(0, 1044, 360, 104),
      rules: rect(0, 1148, 360, 104),
      repositories: rect(0, 1252, 360, 104),
    },
    capabilities: {
      head: 100,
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
