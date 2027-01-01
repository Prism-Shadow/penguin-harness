/** The plugins of the panel, each by one key wherever it stands in the panel. */
import type { ShippedPlugin } from "../../../../docs/map/src/types";
import { world } from "./data";

export const keyOf = ({ id }: ShippedPlugin): string => `official/${id}`;

export const plugins: ReadonlyMap<string, ShippedPlugin> = new Map(
  Object.values(world.shipped)
    .flat()
    .map((plugin) => [keyOf(plugin), plugin]),
);
