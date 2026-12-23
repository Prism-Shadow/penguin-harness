/**
 * An app window's macOS material and traffic lights, driven by its page. Pure — the IPC object,
 * the windows and the system's appearance are handed in — so it unit-tests under plain vitest.
 *
 * - The material: the window opens filled with the page's colour (`materialWindowOptions`) and
 *   gets the `sidebar` vibrancy behind a clear background once its page is on screen (`painted`):
 *   built with it, a window with nothing on it yet shows as bare material. Then the desktop shows
 *   through, blurred, wherever the page paints nothing. The page paints its whole window opaque
 *   unless its theme pack asks for the material, so the page turns it on and off (`setVibrancy`)
 *   and lays its sidebar clear only once the shell says the material is on (`vibrancyChanged`).
 *   It is off whatever the page asks on any platform but macOS, and while macOS's "Reduce
 *   transparency" is set; the shell follows that setting as it changes and tells the page.
 *   A reload keeps it. When a load fails (`failed`) the window is filled again, until another page
 *   (`replaced`) is on screen and asks.
 * - The appearance: macOS draws the material (and the window's menus and scroll bars) in the app's
 *   appearance, which by default is the system's. The page reports its light/dark choice
 *   (`setAppearance`: light, dark or system) and the shell sets `nativeTheme.themeSource` from
 *   it, so a light page on a dark system gets a light material under its sidebar, not a dark one
 *   showing through its light fill. The shell keeps the choice for the next launch
 *   (window-appearance.ts).
 *   A page that never reports (an older server's) is not held to a choice another page saved:
 *   shortly after it loads the shell goes back to the system's appearance, and starts in it the
 *   next time.
 * - The traffic lights: the page's top row is as tall as its theme pack, text size and zoom make
 *   it, so the page says where the row's centre is (`placeButtons`, in the window's points:
 *   window-zoom.ts) and the lights are moved there. The shell keeps the place, and the next window
 *   is built with it (window-appearance.ts).
 *
 * Only a page of the app's own windows may drive it, each its own window, as with the window
 * controls (window-controls.ts). The appearance is the app's: any of them may report it, so it
 * follows the page still open when the main window is closed.
 *
 * The preload takes its channel names from here and runs sandboxed, so nothing this imports may
 * reach a Node module (preload-bundle.test.ts).
 */
import { trafficLightPosition } from "./title-bar.js";
import { senderWindow } from "./window-controls.js";

/** The page's light/dark choice: Electron's `nativeTheme.themeSource`. */
export type WindowAppearance = "light" | "dark" | "system";

/** The value as reported or stored, or null when it is not one. */
export function windowAppearanceValue(value: unknown): WindowAppearance | null {
  return value === "light" || value === "dark" || value === "system" ? value : null;
}

export const WINDOW_MATERIAL_CHANNEL = {
  placeButtons: "penguin-window:place-buttons",
  setVibrancy: "penguin-window:set-vibrancy",
  isVibrant: "penguin-window:is-vibrant",
  vibrancyChanged: "penguin-window:vibrancy-changed",
  /** The page's light/dark choice, which the window's appearance follows. */
  setAppearance: "penguin-window:set-appearance",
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

/**
 * What a window of the app is filled with where its page has painted nothing yet: the page's own
 * colour in Frost, the theme a browser starts in, so its first frame does not change the
 * window's.
 */
export const WINDOW_FILL = { light: "#ffffff", dark: "#1e1f21" } as const;

/** The material macOS draws behind the window's clear parts. */
const MATERIAL = "sidebar";

/**
 * The constructor options of an app window that can have the material (macOS only). It opens
 * filled; the material comes with its page (`WindowMaterialPage.painted`).
 */
export function materialWindowOptions(
  platform: NodeJS.Platform,
  dark: boolean,
): { visualEffectState: "followWindow"; backgroundColor: string } | Record<string, never> {
  if (platform !== "darwin") return {};
  return {
    visualEffectState: "followWindow",
    backgroundColor: WINDOW_FILL[dark ? "dark" : "light"],
  };
}

/** The part of a BrowserWindow this drives. */
export interface MaterialWindow {
  readonly webContents: { send(channel: string, ...args: unknown[]): void };
  isDestroyed(): boolean;
  setVibrancy(type: typeof MATERIAL | null): void;
  setBackgroundColor(color: string): void;
  setWindowButtonPosition(position: { x: number; y: number } | null): void;
}

/** The app's appearance, as far as this reads and sets it: Electron's `nativeTheme`. */
export interface MaterialAppearance {
  readonly prefersReducedTransparency: boolean;
  /** Whether the app is dark now: the system's mode, unless `themeSource` pins one. */
  readonly shouldUseDarkColors: boolean;
  themeSource: WindowAppearance;
  on(event: "updated", listener: () => void): unknown;
}

export interface MaterialEvent {
  sender: unknown;
}

export interface MaterialIpc {
  on(channel: string, listener: (event: MaterialEvent, ...args: unknown[]) => void): unknown;
  handle(channel: string, listener: (event: MaterialEvent) => unknown): unknown;
}

/**
 * How long a loaded page may say nothing about its mode before the shell lets go of the saved
 * one. A page that reports does it as it first renders; an older server's page never does.
 */
export const APPEARANCE_REPORT_GRACE_MS = 5_000;

/** What the shell says about the main window's page, for the appearance it may not report. */
export interface WindowMaterialPage {
  /** A window is on screen with its page: the material may come behind it. */
  painted(window: MaterialWindow): void;
  /** A load failed and left the browser's error page: the window is filled again. */
  failed(window: MaterialWindow): void;
  /** Another page took a window. A filled one stays so until that page asks and is `painted`. */
  replaced(window: MaterialWindow): void;
  /** Another page took the main window: it has reported no mode yet. */
  navigated(): void;
  /** The page has loaded: past the grace, a silent one gets the system's appearance back. */
  loaded(): void;
}

/**
 * The tallest top row the lights follow; a centre past it is a page's mistake, not a row: 200 of
 * the page's pixels, at five times their size, the most the View menu zooms to.
 */
const MAX_ROW_CENTER = 1000;

/** The top row's centre as reported or stored, or null when it is not one. */
export function rowCenterValue(value: unknown): number | null {
  return typeof value === "number" && value > 0 && value <= MAX_ROW_CENTER ? value : null;
}

/**
 * Registers the pages' handlers, once for the app's life. `windows` gives the app's windows at the
 * moment a message arrives; the material comes on once its page has asked for it and is on
 * screen. A page that never asks (an older server's, the shell's own) is opaque and needs none.
 */
export function installWindowMaterial(
  ipc: MaterialIpc,
  windows: () => Iterable<MaterialWindow>,
  appearance: MaterialAppearance,
  platform: NodeJS.Platform,
  log: (line: string) => void,
  /** Whether the GPU composites now (gpuCompositingOn of the app's feature status). */
  gpuCompositing: () => boolean = () => true,
  /** Keeps the page's light/dark choice for the next launch. */
  rememberAppearance: (appearance: WindowAppearance) => void = () => undefined,
  /** Keeps where the top row's centre is for the next window. */
  rememberRow: (centerY: number) => void = () => undefined,
): WindowMaterialPage {
  const ownWindow = (event: MaterialEvent): MaterialWindow | null =>
    senderWindow(windows(), event.sender, "window material message", log);
  const possible = () => platform === "darwin" && !appearance.prefersReducedTransparency;
  /**
   * Per window: what its page last asked for (null: nothing yet), what the shell last set, and
   * whether the page is on screen. Until it is, a wanted material waits, and the page is told it
   * has it: laid over the window's own fill the page's translucent ones look almost as they will.
   */
  const states = new WeakMap<
    MaterialWindow,
    { wanted: boolean | null; painted: boolean; shown: boolean | null; fill: string | null }
  >();
  const stateOf = (target: MaterialWindow) => {
    let state = states.get(target);
    if (state === undefined) {
      state = { wanted: null, painted: false, shown: null, fill: null };
      states.set(target, state);
    }
    return state;
  };
  const apply = (target: MaterialWindow) => {
    // The material is macOS's alone; elsewhere the window has nothing to set.
    if (platform !== "darwin" || target.isDestroyed()) return;
    const state = stateOf(target);
    const next = state.wanted === true && possible();
    const waits = state.wanted === null || (next && !state.painted);
    // Clear only over the material: without it, a page that has not painted yet (a reload)
    // shows the window's own fill, not the desktop; that fill follows the app's mode.
    const fill =
      next && !waits ? "#00000000" : WINDOW_FILL[appearance.shouldUseDarkColors ? "dark" : "light"];
    const changes = !waits && next !== state.shown;
    if (changes) target.setVibrancy(next ? MATERIAL : null);
    if (fill !== state.fill) target.setBackgroundColor(fill);
    state.fill = fill;
    if (!changes) return;
    state.shown = next;
    target.webContents.send(WINDOW_MATERIAL_CHANNEL.vibrancyChanged, next);
  };
  ipc.on(WINDOW_MATERIAL_CHANNEL.setVibrancy, (event, on) => {
    const target = ownWindow(event);
    if (target === null) return;
    stateOf(target).wanted = on === true;
    apply(target);
  });
  let reported = false;
  let waiting: ReturnType<typeof setTimeout> | null = null;
  const stopWaiting = () => {
    if (waiting !== null) clearTimeout(waiting);
    waiting = null;
  };
  ipc.on(WINDOW_MATERIAL_CHANNEL.setAppearance, (event, value) => {
    const next = windowAppearanceValue(value);
    if (next === null || ownWindow(event) === null) return;
    reported = true;
    stopWaiting();
    if (next === appearance.themeSource) return;
    // `updated` follows, and re-applies the window's fill in the new mode.
    appearance.themeSource = next;
    rememberAppearance(next);
  });
  ipc.handle(WINDOW_MATERIAL_CHANNEL.gpuCompositing, (event) => {
    // Another page is told nothing it could use: the hardware answer, which changes nothing.
    return ownWindow(event) === null ? true : gpuCompositing();
  });
  ipc.handle(WINDOW_MATERIAL_CHANNEL.isVibrant, (event) => {
    const target = ownWindow(event);
    return target !== null && (stateOf(target).shown ?? possible());
  });
  appearance.on("updated", () => {
    for (const target of windows()) apply(target);
  });
  ipc.on(WINDOW_MATERIAL_CHANNEL.placeButtons, (event, centerY) => {
    if (platform !== "darwin") return;
    const target = ownWindow(event);
    if (target === null) return;
    const center = rowCenterValue(centerY);
    if (center === null) return;
    target.setWindowButtonPosition(trafficLightPosition(center));
    rememberRow(center);
  });
  return {
    painted(target) {
      stateOf(target).painted = true;
      apply(target);
    },
    failed(target) {
      const state = stateOf(target);
      if (state.shown === true) target.setVibrancy(null);
      state.wanted = null;
      state.painted = false;
      state.shown = null;
      apply(target);
    },
    replaced(target) {
      const state = stateOf(target);
      if (state.shown === true) return;
      state.wanted = null;
      state.painted = false;
    },
    navigated() {
      reported = false;
      stopWaiting();
    },
    loaded() {
      if (reported) return;
      stopWaiting();
      waiting = setTimeout(() => {
        waiting = null;
        // The saved choice was another page's: left in place it would pin this one's
        // `prefers-color-scheme` with no way to change it. Kept for the next launch, it would
        // change this page's colour under the reader each time.
        if (appearance.themeSource === "system") return;
        appearance.themeSource = "system";
        rememberAppearance("system");
      }, APPEARANCE_REPORT_GRACE_MS);
    },
  };
}
