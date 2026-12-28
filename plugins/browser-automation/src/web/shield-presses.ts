/**
 * Presses on a page the agent drives, per tab: the shield over the page (agent-overlay.tsx) counts
 * them, and the operation bar floating over the page (driving-bar.tsx) brings itself in again on
 * each, so a press that the shield kept from the page points at "Take control".
 */
const presses = new Map<number, number>();
const listeners = new Set<() => void>();

export function noteShieldPress(tabId: number): void {
  presses.set(tabId, (presses.get(tabId) ?? 0) + 1);
  for (const listener of listeners) listener();
}

export function shieldPresses(tabId: number): number {
  return presses.get(tabId) ?? 0;
}

export function subscribeShieldPresses(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
