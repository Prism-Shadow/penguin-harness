/**
 * What plugins contribute to a slot of the chat: those built into the app and those the app
 * loaded at run time, in `order`, as a store that React reads. One counts only while its server
 * half runs.
 */
import { Component } from "react";
import type { ReactNode } from "react";
import { contributionShown, subscribeModuleGates } from "@prismshadow/penguin-web/internal";

export interface Contributed {
  /** The contributing module. */
  from: string;
  order: number;
}

export function contributedStore<T extends Contributed>() {
  let builtIn: readonly T[] = [];
  /** Null until the plugins loaded at run time are known. */
  let atRunTime: readonly T[] | null = null;
  let entries: readonly T[] = [];
  const listeners = new Set<() => void>();
  const changed = (): void => {
    entries = [...builtIn, ...(atRunTime ?? [])].sort((a, b) => a.order - b.order);
    for (const listener of [...listeners]) listener();
  };
  return {
    /** The chat module's side: what the modules built into the app contribute. */
    setBuiltIn(next: readonly T[]): void {
      builtIn = next;
      changed();
    },
    /** The runtime loader's side; null while it loads the plugins. */
    setAtRunTime(next: readonly T[] | null): void {
      atRunTime = next;
      changed();
    },
    first: (fits: (entry: T) => boolean = () => true): T | null =>
      entries.find((entry) => fits(entry) && contributionShown(entry.from)) ?? null,
    loaded: (): boolean => atRunTime !== null,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      const stop = subscribeModuleGates(listener);
      return () => {
        listeners.delete(listener);
        stop();
      };
    },
  };
}

/** Shows `fallback` once what a plugin draws has thrown. */
export class Guard extends Component<
  { what: string; fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(err: unknown): void {
    console.error(`${this.props.what} could not be drawn by its plugin:`, err);
  }
  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
