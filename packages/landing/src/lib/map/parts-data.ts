/** What the parts below the map's canvas are drawn from. Read only by their own chunk. */
import source from "virtual:harness-map/parts";
import type { PartsSource } from "./source";

export const parts = source as PartsSource;
