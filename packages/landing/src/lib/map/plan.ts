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
    size: { w: 1392, h: 712 },
    regions: {
      scenarios: rect(0, 0, 792, 112),
      entrances: rect(792, 0, 600, 112),
      capabilities: rect(0, 112, 1392, 348),
      libraries: rect(0, 460, 464, 142),
      engine: rect(464, 460, 464, 142),
      extensions: rect(928, 460, 464, 142),
      rules: rect(0, 602, 696, 110),
      repositories: rect(696, 602, 696, 110),
    },
    capabilities: {
      head: 62,
      pad: 24,
      groupColumns: 4,
      groupGap: 28,
      groupHead: 32,
      tileColumns: 2,
      tileGap: 10,
    },
  },
  compact: {
    size: { w: 976, h: 600 },
    regions: {
      scenarios: rect(0, 0, 548, 96),
      entrances: rect(548, 0, 428, 96),
      capabilities: rect(0, 96, 976, 280),
      libraries: rect(0, 376, 326, 120),
      engine: rect(326, 376, 324, 120),
      extensions: rect(650, 376, 326, 120),
      rules: rect(0, 496, 488, 104),
      repositories: rect(488, 496, 488, 104),
    },
    capabilities: {
      head: 50,
      pad: 18,
      groupColumns: 4,
      groupGap: 16,
      groupHead: 28,
      tileColumns: 1,
      tileGap: 4,
    },
  },
  narrow: {
    size: { w: 360, h: 1330 },
    regions: {
      scenarios: rect(0, 0, 360, 96),
      entrances: rect(0, 96, 360, 96),
      capabilities: rect(0, 192, 360, 658),
      libraries: rect(0, 850, 360, 96),
      engine: rect(0, 946, 360, 96),
      extensions: rect(0, 1042, 360, 96),
      rules: rect(0, 1138, 360, 96),
      repositories: rect(0, 1234, 360, 96),
    },
    capabilities: {
      head: 74,
      pad: 16,
      groupColumns: 1,
      groupGap: 14,
      groupHead: 28,
      tileColumns: 2,
      tileGap: 6,
    },
  },
};

/** The plan a canvas of this width shows. It follows the canvas, not the room a panel leaves. */
export function planFor(width: number): PlanName {
  if (width < 640) return "narrow";
  return width < 1180 ? "compact" : "wide";
}
