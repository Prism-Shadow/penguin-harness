/**
 * The desktop shell's window-controls bridge, and what the window's top row reads besides it.
 *
 * The shell's own windows (the main one, and each one New Window opens) carry a preload that hands
 * the page `window.penguinWindow`: minimize, maximize or restore and close, whether the window is
 * maximized and when that changes, the platform, where the traffic lights go, the page's zoom, the
 * macOS material behind the sidebar, whether the window is in full screen, and whether assistive
 * technology is in use. Nothing else crosses it. The last five are newer than the rest, so an older
 * shell may lack them. A browser has no such object, and neither has a
 * window of an older desktop shell, so every reader here answers "no bridge" and the page lays out
 * exactly as it does without one.
 */
import { useCallback, useSyncExternalStore } from "react";

/** What the desktop shell's preload exposes (packages/desktop/src/preload.ts). */
export interface WindowBridge {
  /** `darwin`, `win32` or `linux`: macOS draws its own window buttons, the others do not. */
  readonly platform: string;
  /** The fallback band's height in CSS pixels (the shell's, for a page with no top row). */
  readonly bandHeight: number;
  isMaximized(): boolean;
  /** Calls `listener` with the new state each time the window is maximized or restored. */
  onMaximizedChange(listener: (maximized: boolean) => void): () => void;
  /** Whether the window is in full screen, where macOS draws no traffic lights. */
  isFullScreen?(): boolean;
  /** Calls `listener` with the new state each time the window goes into full screen or out of it. */
  onFullScreenChange?(listener: (fullScreen: boolean) => void): () => void;
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
  /** macOS: centres the traffic lights on a top row centred `centerY` px from the window's top. */
  placeWindowButtons?(centerY: number): void;
  /** The page's zoom (the View menu's): how many of the window's points one CSS pixel takes. */
  zoomFactor?(): number;
  /** Calls `listener` with each new zoom, before the frame that shows it. */
  onZoomChange?(listener: (zoom: number) => void): () => void;
  /** Asks for the macOS material behind the page's clear parts, or for none. */
  setVibrancy?(on: boolean): void;
  /** Whether the material is behind the window now (granted, and not reduced by the system). */
  isVibrant?(): boolean;
  /** Calls `listener` each time the material comes or goes. */
  onVibrancyChange?(listener: (vibrant: boolean) => void): () => void;
  /**
   * The app's light/dark choice, which the window's appearance takes: macOS draws the material
   * in it, and the page's `prefers-color-scheme` follows it too ("system" follows the system's).
   */
  setAppearance?(mode: "light" | "dark" | "system"): void;
  /** Whether a screen reader or the like is reading the app. */
  hasAssistiveTechnology?(): boolean;
  /** Calls `listener` each time one starts or stops. */
  onAssistiveTechnologyChange?(listener: (inUse: boolean) => void): () => void;
}

/** The bridge, when the page runs in one of the desktop shell's own windows; null anywhere else. */
export function windowBridge(): WindowBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { penguinWindow?: Partial<WindowBridge> }).penguinWindow;
  return bridge !== undefined && typeof bridge.toggleMaximize === "function"
    ? (bridge as WindowBridge)
    : null;
}

/** Whether the window is maximized, following every change the bridge reports. */
export function useWindowMaximized(bridge: WindowBridge): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => bridge.onMaximizedChange(onChange),
    [bridge],
  );
  return useSyncExternalStore(subscribe, () => bridge.isMaximized());
}

/** Whether the window is in full screen, following every change: false in an older shell. */
export function useWindowFullScreen(bridge: WindowBridge | null): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => bridge?.onFullScreenChange?.(onChange) ?? (() => undefined),
    [bridge],
  );
  return useSyncExternalStore(subscribe, () => bridge?.isFullScreen?.() === true);
}

/**
 * The page's zoom, following every change: 1 in a browser, whose own window is not the page's to
 * lay out, and in an older shell, which does not say.
 */
export function useWindowZoom(bridge: WindowBridge | null): number {
  const subscribe = useCallback(
    (onChange: () => void) => bridge?.onZoomChange?.(onChange) ?? (() => undefined),
    [bridge],
  );
  return useSyncExternalStore(subscribe, () => bridge?.zoomFactor?.() ?? 1);
}

/** Whether the shell has the macOS material behind the window, following every change. */
export function useWindowVibrant(bridge: WindowBridge | null): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => bridge?.onVibrancyChange?.(onChange) ?? (() => undefined),
    [bridge],
  );
  return useSyncExternalStore(subscribe, () => bridge?.isVibrant?.() === true);
}

/** Whether assistive technology is known to read the app: never in a browser, which does not say. */
export function useAssistiveTechnology(): boolean {
  return useSyncExternalStore(
    (onChange) => windowBridge()?.onAssistiveTechnologyChange?.(onChange) ?? (() => undefined),
    () => windowBridge()?.hasAssistiveTechnology?.() === true,
    () => false,
  );
}

/** The part of the Navigation API the band reads. */
interface HistoryNavigation {
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  addEventListener(type: "currententrychange", listener: () => void): void;
  removeEventListener(type: "currententrychange", listener: () => void): void;
}

function historyNavigation(): HistoryNavigation | null {
  return (window as unknown as { navigation?: HistoryNavigation }).navigation ?? null;
}

function subscribeHistory(onChange: () => void): () => void {
  const navigation = historyNavigation();
  navigation?.addEventListener("currententrychange", onChange);
  return () => navigation?.removeEventListener("currententrychange", onChange);
}

/**
 * Whether there is a page to go back to and one to go forward to, from the window's own history.
 * Without the Navigation API there is no way to tell, and both stay available: going back past
 * the first page simply does nothing.
 */
export function useHistoryReach(): { back: boolean; forward: boolean } {
  const key = useSyncExternalStore(subscribeHistory, () => {
    const navigation = historyNavigation();
    return navigation === null ? "11" : `${+navigation.canGoBack}${+navigation.canGoForward}`;
  });
  return { back: key[0] === "1", forward: key[1] === "1" };
}
