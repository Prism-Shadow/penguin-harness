/**
 * How each criterion looks, the same in the plot and beside the menu that adds it. The slots are
 * ordered so that the first three stay the furthest apart under colour blindness in all four
 * themes; no order of any theme's palette separates more by colour alone, so the point's shape
 * changes with the slot as well.
 */
import type { ChartPaint, ChartPointShape } from "../../../charts/marks/marks";

const SLOTS = [2, 1, 3, 0, 4, 7];
const SHAPES: readonly ChartPointShape[] = ["round", "diamond", "triangle"];

export interface ScorePaint {
  paint: ChartPaint;
  shape: ChartPointShape;
}

export const TOTAL_PAINT: ScorePaint = {
  paint: { ink: "text-fg-emphasis", swatch: "bg-fg-emphasis" },
  shape: "round",
};

/** The look of the criterion at `index` among the criteria (the total is not one). */
export function criterionPaint(index: number): ScorePaint {
  return {
    paint: { series: SLOTS[index % SLOTS.length]! },
    shape: SHAPES[index % SHAPES.length]!,
  };
}
