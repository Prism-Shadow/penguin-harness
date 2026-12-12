/**
 * The window's width, followed as it resizes; 0 where there is no window (static markup). The
 * shell's columns bring a dragged width within the current window's bounds with it.
 */
import { useSyncExternalStore } from "react";

const subscribeToResize = (onChange: () => void): (() => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};

export function useWindowWidth(): number {
  return useSyncExternalStore(
    subscribeToResize,
    () => window.innerWidth,
    () => 0,
  );
}
