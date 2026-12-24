/**
 * What the last few Files panels had on screen, for one that mounts again: the listings, the open
 * file's text and the search with its hits. Beside files-view-state.ts, which says what was open,
 * this holds what was read, so the panel of a conversation come back to is whole in its first frame
 * and reads everything anew behind it. It holds what the panels had read already, copies nothing,
 * watches nothing, and goes with the window.
 */
import type { WorkspaceSearchHit } from "@prismshadow/penguin-library-workspace/types";
import type { Listings } from "@prismshadow/penguin-web/internal";

/** Conversations one goes back and forth between; the least recently used goes first. */
const MAX_PANELS = 6;
/** A longer text is read again: a megabyte for each panel is too much to hold for a return. */
const MAX_TEXT = 256 * 1024;

export interface KeptText {
  path: string;
  name: string;
  kind: "text" | "md";
  content: string;
  truncated: boolean;
  version: string | undefined;
}

export interface KeptPanel {
  listings: Listings;
  /** The open file, when it is a text; anything else is drawn from its address. */
  text: KeptText | null;
  /** The panel's head had the outline button: the headings behind it are known only once drawn. */
  outline: boolean;
  query: string;
  hits: { hits: WorkspaceSearchHit[]; truncated: boolean } | null;
}

/** `past`: how many rows of the list are scrolled past, which rows added or gone below don't change. */
const panels = new Map<string, KeptPanel & { past: number }>();

/** One panel: whose it is, in which window's workspace, over which files. */
export function keptPanelKey(user: string, viewScopeKey: string, scopeKey: string): string {
  return JSON.stringify([user, viewScopeKey, scopeKey]);
}

export function readKeptPanel(key: string | null) {
  return key === null ? null : (panels.get(key) ?? null);
}

export function keepPanel(key: string, panel: KeptPanel): void {
  const text = panel.text !== null && panel.text.content.length > MAX_TEXT ? null : panel.text;
  const past = panels.get(key)?.past ?? 0;
  panels.delete(key);
  panels.set(key, { ...panel, text, past });
  for (const oldest of panels.keys()) {
    if (panels.size <= MAX_PANELS) break;
    panels.delete(oldest);
  }
}

/** Told as the list of a kept panel scrolls. */
export function keepPast(key: string | null, past: number): void {
  const panel = key === null ? undefined : panels.get(key);
  if (panel) panel.past = past;
}

export function forgetPanel(key: string | null): void {
  if (key !== null) panels.delete(key);
}
