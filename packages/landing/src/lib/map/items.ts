/**
 * Things a part of the page draws and the panel explains, though they are no place of the map: a
 * numbered arrow, a job of a release. Addressed as `/map/?at=<part>:<own id>`.
 */
import type { CodeRef, Text } from "../../../../docs/map/src/types";
import { RELEASE_ITEMS } from "./release";

export interface MapItem {
  title: Text;
  line: Text;
  more?: Text;
  code?: CodeRef[];
  /** Places it touches, by id. */
  places?: string[];
}

export const MAP_ITEMS: Readonly<Record<string, MapItem>> = { ...RELEASE_ITEMS };
