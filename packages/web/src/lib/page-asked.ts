/**
 * The page arrangement that was asked for while its conversation is still being prepared
 * (page-workspace.tsx). The page on screen stands until the new one is whole, but it has been left:
 * from the press on it takes no press and no keyboard (page-slot.tsx), so nothing meant for the new
 * conversation is written or sent in the old one.
 */
import { useSyncExternalStore } from "react";
import type { PageLayout } from "./page-layout";

let asked: PageLayout | null = null;
const listeners = new Set<() => void>();

export function askForPages(next: PageLayout | null): void {
  if (next === asked) return;
  asked = next;
  for (const listener of listeners) listener();
}
export const pagesAsked = () => asked;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Whether the page with this id has been left for one that is still being prepared. */
export function usePageLeft(id: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => asked !== null && !asked.visible.includes(id),
    () => false,
  );
}
