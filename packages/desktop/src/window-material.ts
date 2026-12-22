/**
 * The main window's macOS material and traffic lights, driven by its page. Pure — the IPC object,
 * the window and the system's appearance are handed in — so it unit-tests under plain vitest.
 *
 * - The material: the window is built with the `sidebar` vibrancy behind a clear background
 *   (`materialWindowOptions`), so wherever the page paints nothing the desktop shows through,
 *   blurred. The page paints its whole window opaque unless its theme pack asks for the material,
 *   so the page turns it on and off (`setVibrancy`) and lays its sidebar clear only once the shell
 *   says the material is on (`vibrancyChanged`). It is off whatever the page asks on any platform
 *   but macOS, and while macOS's "Reduce transparency" is set; the shell follows that setting as
 *   it changes and tells the page.
 * - The traffic lights: the page's top row is as tall as its theme pack and text size make it, so
 *   the page says where the row's centre is (`placeButtons`) and the lights are moved there.
 *
 * Only the main window's own page may drive it, as with the window controls (window-controls.ts).
 */
import { trafficLightPosition } from "./title-bar.js";

export const WINDOW_MATERIAL_CHANNEL = {
  placeButtons: "penguin-window:place-buttons",
  setVibrancy: "penguin-window:set-vibrancy",
  isVibrant: "penguin-window:is-vibrant",
  vibrancyChanged: "penguin-window:vibrancy-changed",
  /** Whether Chromium composites on the GPU; the page drops its backdrop blurs when it does not. */
  gpuCompositing: "penguin-window:gpu-compositing",
  gpuCompositingChanged: "penguin-window:gpu-compositing-changed",
} as const;

/**
 * Whether `app.getGPUFeatureStatus().gpu_compositing` says the GPU composites: `enabled` and its
 * variants (`enabled_force`, `enabled_on`, `enabled_readback`); `disabled_software`,
 * `unavailable_software` and the rest mean the CPU does.
 */
export function gpuCompositingOn(status: string | undefined): boolean {
  return status === undefined || status.startsWith("enabled");
}

/** The material macOS draws behind the window's clear parts. */
const MATERIAL = "sidebar";

/** The constructor options that put the material behind the main window (macOS only). */
export function materialWindowOptions(
  platform: NodeJS.Platform,
  reducedTransparency: boolean,
):
  | {
      vibrancy: typeof MATERIAL;
      visualEffectState: "followWindow";
      backgroundColor: string;
    }
  | Record<string, never> {
  if (platform !== "darwin" || reducedTransparency) return {};
  return { vibrancy: MATERIAL, visualEffectState: "followWindow", backgroundColor: "#00000000" };
}

/** The part of a BrowserWindow this drives. */
export interface MaterialWindow {
  readonly webContents: { send(channel: string, ...args: unknown[]): void };
  isDestroyed(): boolean;
  setVibrancy(type: typeof MATERIAL | null): void;
  setBackgroundColor(color: string): void;
  setWindowButtonPosition(position: { x: number; y: number } | null): void;
}

/** The system's appearance, as far as this reads it: Electron's `nativeTheme`. */
export interface MaterialAppearance {
  readonly prefersReducedTransparency: boolean;
  readonly shouldUseDarkColors: boolean;
  on(event: "updated", listener: () => void): unknown;
}

export interface MaterialEvent {
  sender: unknown;
}

export interface MaterialIpc {
  on(channel: string, listener: (event: MaterialEvent, ...args: unknown[]) => void): unknown;
  handle(channel: string, listener: (event: MaterialEvent) => unknown): unknown;
}

/** The tallest top row the lights follow; a centre past it is a page's mistake, not a row. */
const MAX_ROW_CENTER = 200;

/**
 * Registers the page's handlers, once for the app's life. `currentWindow` names the main window at
 * the moment a message arrives; the material starts as `materialWindowOptions` built it, which is
 * on wherever it can be, until the page says what its theme wants.
 */
export function installWindowMaterial(
  ipc: MaterialIpc,
  currentWindow: () => MaterialWindow | null,
  appearance: MaterialAppearance,
  platform: NodeJS.Platform,
  log: (line: string) => void,
  /** Whether the GPU composites now (gpuCompositingOn of the app's feature status). */
  gpuCompositing: () => boolean = () => true,
): void {
  const ownWindow = (event: MaterialEvent): MaterialWindow | null => {
    const target = currentWindow();
    if (target === null || target.isDestroyed()) return null;
    if (event.sender !== target.webContents) {
      log("[shell] refused a window material message from a page other than the main window's");
      return null;
    }
    return target;
  };
  const possible = () => platform === "darwin" && !appearance.prefersReducedTransparency;
  /**
   * Per window: what its page last asked for, and what the shell last set. A window is built with
   * the material wherever it could have it then (`materialWindowOptions`) and its page has asked
   * nothing yet; until the shell sets the material itself it does not assume what the window has,
   * so the first answer is always applied.
   */
  const states = new WeakMap<MaterialWindow, { wanted: boolean; shown: boolean | null }>();
  const stateOf = (target: MaterialWindow) => {
    let state = states.get(target);
    if (state === undefined) {
      state = { wanted: true, shown: null };
      states.set(target, state);
    }
    return state;
  };
  const apply = (target: MaterialWindow | null) => {
    // The material is macOS's alone; elsewhere the window has nothing to set.
    if (platform !== "darwin" || target === null || target.isDestroyed()) return;
    const state = stateOf(target);
    const next = state.wanted && possible();
    if (next === state.shown) return;
    state.shown = next;
    target.setVibrancy(next ? MATERIAL : null);
    // Clear only under the material: without it, a page that has not painted yet (a reload)
    // shows the window's own fill, not the desktop.
    target.setBackgroundColor(
      next ? "#00000000" : appearance.shouldUseDarkColors ? "#151b23" : "#ffffff",
    );
    target.webContents.send(WINDOW_MATERIAL_CHANNEL.vibrancyChanged, next);
  };
  ipc.on(WINDOW_MATERIAL_CHANNEL.setVibrancy, (event, on) => {
    const target = ownWindow(event);
    if (target === null) return;
    stateOf(target).wanted = on === true;
    apply(target);
  });
  ipc.handle(WINDOW_MATERIAL_CHANNEL.gpuCompositing, (event) => {
    // Another page is told nothing it could use: the hardware answer, which changes nothing.
    return ownWindow(event) === null ? true : gpuCompositing();
  });
  ipc.handle(WINDOW_MATERIAL_CHANNEL.isVibrant, (event) => {
    const target = ownWindow(event);
    return target !== null && (stateOf(target).shown ?? possible());
  });
  appearance.on("updated", () => apply(currentWindow()));
  ipc.on(WINDOW_MATERIAL_CHANNEL.placeButtons, (event, centerY) => {
    if (platform !== "darwin") return;
    const target = ownWindow(event);
    if (target === null) return;
    if (typeof centerY !== "number" || !Number.isFinite(centerY)) return;
    if (centerY <= 0 || centerY > MAX_ROW_CENTER) return;
    target.setWindowButtonPosition(trafficLightPosition(centerY));
  });
}
