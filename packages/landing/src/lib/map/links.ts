/** What belongs together on the canvas. */
import { trees, world } from "./data";
import { ENGINE } from "./layers";
import { linksOf, reachOf } from "./lit";
import { plugins } from "./plugins";

export const links = linksOf(
  trees,
  { [ENGINE]: reachOf(trees, ENGINE), ...world.reach },
  Object.fromEntries([...plugins].map(([key, { entries }]) => [key, entries])),
);
