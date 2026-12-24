/**
 * Things a part of the page draws and the panel explains, though they are no place of the map: a
 * numbered arrow, a job of a release. Addressed as `/map/?at=<part>:<own id>`.
 */
import type { CodeRef, Text } from "../../../../docs/map/src/types";
import { RELEASE_ITEMS } from "./release";
import { RUN_ITEMS } from "./runs";

export interface MapItem {
  title: Text;
  line: Text;
  more?: Text;
  code?: readonly CodeRef[];
  /** Places it touches, by id. */
  places?: readonly string[];
}

export const MAP_ITEMS: Readonly<Record<string, MapItem>> = {
  ...RUN_ITEMS,
  ...RELEASE_ITEMS,
};
