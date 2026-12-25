/**
 * A measured size that changes with every frame of a drag, a fold or a window resize, kept outside
 * React's state. A component asks for what it draws from the size ({@link useLiveSize}) and
 * renders when that changes, so a frame that moves a border renders nothing by itself.
 */
import { useSyncExternalStore } from "react";

export class LiveSize {
  /** The last size measured, in CSS pixels; null before the first measure. */
  value: number | null;
  private readonly listeners = new Set<() => void>();
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  constructor(value: number | null = null) {
    this.value = value;
  }
  set(value: number) {
    if (value === this.value) return;
    this.value = value;
    for (const listener of this.listeners) listener();
  }
}

const nothing = () => () => {};

/** What `of` makes of the size: a plain value, as its component renders when the value changes. */
export function useLiveSize<T extends string | number | boolean | null>(
  size: LiveSize | null,
  of: (value: number | null) => T,
): T {
  const read = () => of(size?.value ?? null);
  return useSyncExternalStore(size?.subscribe ?? nothing, read, read);
}
