/**
 * Which colour of the app icon palette (`APP_HUES`) an app nobody assigned one wears: a stable
 * pick from its id, so a third-party app keeps its colour across reloads, machines and surfaces,
 * and two apps rarely share one by accident. The apps we ship are assigned theirs by meaning
 * where the app entries are mapped (the Web App's app marks); this is only the rest.
 */
import { APP_HUES, type AppHue } from "../../../tokens";

/** FNV-1a over the id's UTF-16 code units, folded onto the palette. */
export function hashedAppHue(id: string): AppHue {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return APP_HUES[(hash >>> 0) % APP_HUES.length]!;
}
