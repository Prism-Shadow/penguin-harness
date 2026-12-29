/**
 * The rows that other modules add to the menu of a web link (`ChatModule.linkActions`), while their
 * server half runs. They may also take a plain click on it.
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

/** The rows for `href`. Of two that read the same the first is kept. */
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

/** Lets the first contributor that takes it open the link; false leaves the click alone. */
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

/** The rows for `href`, kept up to date; none for no link. */
export function useLinkActionRows(href: string | null): readonly LinkRow[] {
  const read = () => (href === null ? [] : linkActionRows(href));
  const snapshot = () => rowsKey(read());
  const key = useSyncExternalStore(subscribeLinkActions, snapshot, snapshot);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is what says the rows changed
  return useMemo(read, [href, key]);
}
