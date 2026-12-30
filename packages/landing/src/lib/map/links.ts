/** What belongs together on the canvas. */
import { world } from "./data";
import { ENGINE } from "./layers";
import { linksOf, reachOf } from "./lit";

export const links = linksOf(world.legends, {
  ...world.reach,
  [ENGINE]: reachOf(world.legends, ENGINE),
});
