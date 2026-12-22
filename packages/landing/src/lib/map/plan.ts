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
    size: { w: 1392, h: 660 },
    regions: {
      scenarios: rect(0, 0, 792, 110),
      entrances: rect(792, 0, 600, 110),
      capabilities: rect(0, 110, 1392, 268),
      libraries: rect(0, 378, 340, 164),
      engine: rect(340, 378, 526, 164),
      extensions: rect(866, 378, 526, 164),
      rules: rect(0, 542, 696, 118),
      repositories: rect(696, 542, 696, 118),
    },
    capabilities: {
      head: 60,
      pad: 18,
      groupColumns: 4,
      groupGap: 28,
      groupHead: 30,
      tileColumns: 2,
      tileGap: 10,
    },
  },
  compact: {
    size: { w: 976, h: 596 },
    regions: {
      scenarios: rect(0, 0, 548, 94),
      entrances: rect(548, 0, 428, 94),
      capabilities: rect(0, 94, 976, 270),
      libraries: rect(0, 364, 250, 138),
      engine: rect(250, 364, 363, 138),
      extensions: rect(613, 364, 363, 138),
      rules: rect(0, 502, 488, 94),
      repositories: rect(488, 502, 488, 94),
    },
    capabilities: {
      head: 52,
      pad: 16,
      groupColumns: 4,
      groupGap: 20,
      groupHead: 30,
      tileColumns: 2,
      tileGap: 4,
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

/** The canvas a panel leaves free: beside it, or on a narrow canvas over its sheet. */
export function besidePanel(view: Size): Size {
  if (view.w < 900) return { w: view.w, h: view.h - Math.round(view.h * 0.46) };
  return { w: view.w - (view.w < 1180 ? 320 : 368), h: view.h };
}

/** The plan a canvas of this width shows. It follows the canvas, not the room a panel leaves. */
export function planFor(width: number): PlanName {
  if (width < 640) return "narrow";
  return width < 1180 ? "compact" : "wide";
}
