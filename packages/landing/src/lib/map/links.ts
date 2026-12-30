/** What belongs together on the canvas. */
import { trees, world } from "./data";
import { ENGINE } from "./layers";
import { linksOf, reachOf } from "./lit";

export const links = linksOf(trees, {
  ...world.reach,
  [ENGINE]: reachOf(trees, ENGINE),
});
