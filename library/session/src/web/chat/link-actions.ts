/**
 * Rows other modules add to the stream's menu for a web link (`ChatModule.linkActions`), recorded
 * by the chat module at boot in their order and read by the menu (stream-selection-menu.tsx). A
 * row is drawn while its contributor's server half runs (lib/module-gate.ts) and while the
 * contributor offers one for that link; `subscribeLinkActions` follows both. The same
 * contributors may take a plain click on the link (`openLinkByContributor`, the stream's links).
 */
import { useMemo, useSyncExternalStore } from "react";
import type { LinkAction, LinkRow } from "@prismshadow/penguin-web-plugin";
import { contributionShown, subscribeModuleGates } from "@prismshadow/penguin-web/internal";

interface Entry {
  action: LinkAction;
  /** The contributing module. */
  from: string;
}

let actions: readonly Entry[] = [];

/** The chat module's side: the contributed actions, in order. */
export function setLinkActions(next: readonly Entry[]): void {
  actions = next;
}

const warned = new Set<string>();

/**
 * The contributed rows for `href` right now, in order. Two rows reading the same would look like
 * one menu entry twice: the first keeps its place, a later one with the same label is dropped
 * (and said on the console, once).
 */
export function linkActionRows(href: string): readonly LinkRow[] {
  const rows: LinkRow[] = [];
  const labels = new Map<string, string>();
  for (const { action, from } of actions) {
    if (!contributionShown(from)) continue;
    const row = action.row(href);
    if (row === null) continue;
    const first = labels.get(row.label);
    if (first !== undefined) {
      const key = `${from}\0${row.label}`;
      if (!warned.has(key)) {
        warned.add(key);
        console.warn(
          `${from}: a link row reading "${row.label}" is already offered by ${first}; this one is dropped`,
        );
      }
      continue;
    }
    labels.set(row.label, from);
    rows.push(row);
  }
  return rows;
}

/**
 * A plain click on the web link `href`: the first contributor in order that takes it opens it its
 * own way (`LinkAction.open`), and true says so; false leaves the click to the link's new tab.
 */
export function openLinkByContributor(href: string): boolean {
  for (const { action, from } of actions) {
    if (action.open === undefined || !contributionShown(from)) continue;
    if (action.open(href)) return true;
  }
  return false;
}

/** Fires when any contributor's offer, or any server-module gate, changes. */
export function subscribeLinkActions(listener: () => void): () => void {
  const stops = [
    subscribeModuleGates(listener),
    ...actions.map((a) => a.action.subscribe(listener)),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

/** What the rows say, as a snapshot that stays equal while nothing a reader sees has changed. */
const rowsKey = (rows: readonly LinkRow[]): string =>
  rows.map((row) => `${row.icon ?? row.glyph}\n${row.label}`).join("\n\n");

/**
 * The contributed rows for `href`, re-read whenever a contributor's offer or a gate changes; none
 * where the menu is not on a link.
 */
export function useLinkActionRows(href: string | null): readonly LinkRow[] {
  const read = () => (href === null ? [] : linkActionRows(href));
  const snapshot = () => rowsKey(read());
  const key = useSyncExternalStore(subscribeLinkActions, snapshot, snapshot);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is what says the rows changed
  return useMemo(read, [href, key]);
}
