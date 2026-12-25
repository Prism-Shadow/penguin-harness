/**
 * Server-internal stateless fanout for the two host-lifecycle refresh signals:
 *   - `web_updated` (hot-update pushed new web assets; tabs reload)
 *   - `contributions_changed` (App re-assembled plugins; tabs re-read `/api/contributions`)
 *
 * Owned solely by `packages/server` (never exported as an L1 library or plugin capability)
 * and parked on `HmrHost.resources` so it outlives platform re-assemblies and hot swaps.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";

export type HostEvent =
  | { type: "web_updated"; rev: string }
  | { type: "contributions_changed" };

export type HostEventListener = (event: HostEvent) => void;

export class HostEvents {
  private readonly listeners = new Set<HostEventListener>();

  get subscriberCount(): number {
    return this.listeners.size;
  }

  subscribe(listener: HostEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: HostEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber failures.
      }
    }
  }
}

/** Platform-tree port over the process-scoped {@link HostEvents} broadcaster. */
@Interface()
export abstract class HostNotifier {
  abstract readonly subscriberCount: number;
  abstract subscribe(listener: HostEventListener): () => void;
  abstract emit(event: HostEvent): void;
}
