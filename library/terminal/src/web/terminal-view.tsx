/**
 * The reusable terminal surface: one xterm attached to one server-side terminal over the
 * binary WebSocket stream. Both terminal hosts render this — the standalone `/terminal`
 * page and the in-app dock (terminal-dock.tsx) — so attach/restore/resize behaviour is
 * identical wherever a terminal appears.
 *
 * The host decides *which* terminal to show via the `ensure` callback: it receives the
 * fitted geometry and returns the terminal to attach (reattaching to a stored id, creating
 * a fresh one, honouring URL parameters — whatever that host's policy is). This component
 * only knows how to attach to whatever `ensure` resolved.
 *
 * To restart with a different terminal, remount it (change the React `key`). On a touch
 * device the surface also carries the key bar (terminal-keybar.tsx), so both hosts get the
 * keys a soft keyboard lacks without either of them knowing about it.
 *
 * The socket itself is not managed here: terminal-connection.ts owns attaching, the
 * heartbeat and reattaching after a link drops, so this file stays about xterm.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import { ContextMenuTrigger } from "@prismshadow/penguin-kit";
// Types only (erased at compile time): the xterm runtime stays behind loadXterm() below.
import type { ITheme, Terminal as XTerminal } from "@xterm/xterm";
import { TerminalOpcode, encodeFrame, encodeResize } from "./terminal-frames";
import { TerminalConnection } from "./terminal-connection";
import { openTerminalStream } from "./terminal-stream";
import { programCopies } from "./terminal-clipboard";
import {
  LinkClickTracker,
  isOpenableLink,
  openTerminalLink,
  positionFromPointer,
} from "./terminal-links";
import { terminalUrlProvider } from "./terminal-url-provider";
import {
  RowContextMenu,
  S,
  isDesktopShellWindow,
  kitLayerOpen,
  copyAndSay,
  writeClipboard,
  useCoarsePointer,
  useTheme,
  currentPlatform,
  keymap,
  terminalClipboardAction,
  terminalKeyAction,
  useAuth,
  machineForTerminal,
  probeJson,
} from "@prismshadow/penguin-web/internal";
import {
  applyTerminalTextSpacing,
  loadTerminalWideFace,
  screenSurface,
  ownTerminalFace,
  terminalFontFamily,
} from "./terminal-appearance";
import { TerminalKeyBar, type TerminalControl } from "./terminal-keybar";
import { terminalMenu, type TerminalMenuActs } from "./terminal-menu";
import {
  NO_MODIFIERS,
  applyModifiers,
  cursorSequence,
  hasModifier,
  type TerminalModifiers,
} from "./terminal-keys";
import { TouchScroll } from "./terminal-touch";
import { followScreen } from "./terminal-follow";
export { fetchJson, probeJson, HttpStatusError } from "@prismshadow/penguin-web/internal";

/**
 * xterm and its addons load lazily, on the first actual terminal render: their UMD
 * bundles touch browser globals (`self`) at import time, so a static import would crash
 * any Node context that merely reaches this module through the import graph — which is
 * most of the app since the dock mounts in AppLayout (unit tests import pages, pages
 * import the toolbar, the toolbar imports the dock…).
 */
function loadXterm() {
  return Promise.all([
    import("@xterm/xterm"),
    import("@xterm/addon-fit"),
    import("@xterm/addon-clipboard"),
  ]);
}

export interface TerminalInfo {
  id: string;
  /** Stable per-user display number (assigned at creation, never renumbered). */
  seq?: number;
  name: string;
  cwd: string;
  alive: boolean;
  /** Last OSC window title the shell set (debounced server-side), if any. */
  title?: string | null;
  /**
   * The conversation (Session) the shell belongs to; null for one no conversation opened (the
   * API, the CLI, the /terminal page). Absent when the server that answered predates the field
   * — a machine on an older build — which says nothing about the owner either way.
   */
  sessionId?: string | null;
}

/** What a program that follows the mouse is told of it: `ESC [ < … M`, or `ESC [ M` and three more. */
const MOUSE_REPORT = /^\x1b\[(?:<[\d;]+[Mm]|M[^]{3})$/;

/** How much output a view off screen holds before it reads it: about a millisecond's work. */
const HELD_OUTPUT = 16 * 1024;

/** Device attributes, status and cursor reports, and mode requests: what a program may ask. */
const QUERIES = [
  { final: "c" },
  { prefix: ">", final: "c" },
  { final: "n" },
  { prefix: "?", final: "n" },
  { intermediates: "$", final: "p" },
  { prefix: "?", intermediates: "$", final: "p" },
];

/**
 * How long the container has to hold still before its size is passed on. Long enough to
 * swallow a soft keyboard's animation, short enough that a deliberate drag lands promptly.
 */
export const RESIZE_SETTLE_MS = 120;

/**
 * While the box is moving under a mouse, the screen is refitted this often at most, and no more
 * than an eighth of the time goes into it: wrapping a long scrollback again and drawing the
 * screen takes a few ms, which every frame of the drag would pay. In between the edge cuts it.
 */
const FOLLOW_GAP_MS = 70;
const FOLLOW_SHARE = 8;
/** The same for a full-screen program, which has to draw its screen again each time. */
const FOLLOW_PROGRAM_GAP_MS = 100;

/** Lines kept above the screen. */
const SCROLLBACK = 5000;
/**
 * And while the box is moving: a narrow screen wraps the same lines into more rows, and the ones
 * past the limit would be gone when it is wide again.
 */
const SCROLLBACK_MOVING = 100_000;

/**
 * `reconnecting` is its own word on purpose: it is the state a mobile link spends most of
 * its bad minutes in, and it means something the other three do not — the pty is fine, this
 * page's socket is not, and it is being reattached (terminal-connection.ts).
 */
export type TerminalStatus = "connecting" | "ready" | "reconnecting" | "exited" | "error";

/**
 * The screen's own palette, one per appearance. Two things matter here.
 *
 * The surface colours are the app's, not a terminal's: `#0a0a0a`/`#ffffff` are the kit's
 * canvas (`--background` in packages/kit/src/styles/tokens.css, oklch 0.145 and 1) and the inks
 * are its `--foreground`. A panel docked inside the app that brought its own charcoal along read
 * as a foreign window sitting on top of it.
 *
 * The sixteen ANSI slots are NOT the app's palette and must not be: programs pick them by
 * meaning ("red = error"), so they have to stay recognisable, and legible against the
 * background they land on — which is why light mode has its own set rather than a dimmed
 * copy. These are the values editor terminals converged on; xterm's built-in defaults are
 * VGA-bright and unreadable on white.
 */
const DARK_THEME = {
  background: "#0a0a0a",
  foreground: "#fafafa",
  cursor: "#fafafa",
  cursorAccent: "#0a0a0a",
  selectionBackground: "rgba(255, 255, 255, 0.18)",
  black: "#000000",
  red: "#cd3131",
  green: "#0dbc79",
  yellow: "#e5e510",
  blue: "#2472c8",
  magenta: "#bc3fbc",
  cyan: "#11a8cd",
  white: "#e5e5e5",
  brightBlack: "#666666",
  brightRed: "#f14c4c",
  brightGreen: "#23d18b",
  brightYellow: "#f5f543",
  brightBlue: "#3b8eea",
  brightMagenta: "#d670d6",
  brightCyan: "#29b8db",
  brightWhite: "#ffffff",
};

const LIGHT_THEME = {
  background: "#ffffff",
  foreground: "#0a0a0a",
  cursor: "#0a0a0a",
  cursorAccent: "#ffffff",
  selectionBackground: "rgba(0, 0, 0, 0.12)",
  black: "#000000",
  red: "#cd3131",
  green: "#00bc00",
  yellow: "#949800",
  blue: "#0451a5",
  magenta: "#bc05bc",
  cyan: "#0598bc",
  white: "#555555",
  brightBlack: "#666666",
  brightRed: "#cd3131",
  brightGreen: "#14ce14",
  brightYellow: "#b5ba00",
  brightBlue: "#0451a5",
  brightMagenta: "#bc05bc",
  brightCyan: "#0598bc",
  brightWhite: "#a5a5a5",
};

/**
 * The palette for an appearance, on the surface the screen sits in when there is one to read:
 * the pane's own fill and ink (a theme pack's canvas is not the kit's stock one), so the screen
 * is the pane and not a slab laid in it. The ANSI slots never follow the surface.
 */
export function terminalTheme(dark: boolean, host?: HTMLElement | null): ITheme {
  const theme = dark ? DARK_THEME : LIGHT_THEME;
  const surface = host ? screenSurface(host) : null;
  if (surface === null) return theme;
  return {
    ...theme,
    background: surface.background,
    foreground: surface.foreground,
    cursor: surface.foreground,
    cursorAccent: surface.background,
  };
}

/** Paints the palette of terminalTheme, unless `term` wears it already: setting one redraws it all. */
function applyTheme(term: XTerminal, dark: boolean, host: HTMLElement | null): void {
  const theme = terminalTheme(dark, host);
  if (JSON.stringify(theme) !== JSON.stringify(term.options.theme)) term.options.theme = theme;
}

/**
 * Always THIS server's stream. A pty on a machine is named in the id instead of the path —
 * `<terminalId>@<machineId>@<userId>` — and this server's platform relays the socket through
 * the connection it holds (server: machines/terminal-relay.ts). The user id is what the
 * runtime's owner check reads; naming anyone else is refused there.
 */
function streamUrl(id: string, cols: number, rows: number, userId: string): string {
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  const machine = machineForTerminal(id);
  const ref = machine === null ? id : `${id}@${machine}@${userId}`;
  return `${scheme}//${location.host}/api/terminals/${ref}/stream?cols=${cols}&rows=${rows}`;
}

export interface TerminalViewProps {
  /**
   * Resolves the terminal to attach, given the geometry the fitted xterm ended up with.
   * Runs once per mount; throwing reports status "error" with the message as detail.
   */
  ensure: (cols: number, rows: number) => Promise<TerminalInfo>;
  onStatus?: (status: TerminalStatus, detail: string) => void;
  onInfo?: (info: TerminalInfo) => void;
  /** OSC window-title changes, parsed by this client's own xterm from the byte stream. */
  onTitle?: (title: string) => void;
  /**
   * The `terminal.close` shortcut (⌃⌥` / Ctrl+Alt+` by default) pressed inside this terminal. The
   * host decides what a close is — the dock tab's confirm-then-kill, the standalone page's
   * kill-then-close-window; with no handler the key goes to the shell like any other.
   */
  onCloseRequest?: () => void;
  /**
   * False while a pooled view is kept off screen (terminal-view-pool.tsx): it goes on parsing
   * output, and leaves its size and its colours alone until it is back.
   */
  shown?: boolean;
  className?: string;
}

export function TerminalView({
  ensure,
  onStatus,
  onInfo,
  onTitle,
  onCloseRequest,
  shown = true,
  className,
}: TerminalViewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  // The terminal's OWN appearance setting (light / dark / follow the app, defaulting to
  // dark — see TerminalThemeMode), not the app's. It is repainted in place rather than
  // remounted: the xterm instance, its scrollback and its WebSocket all outlive a switch
  // (the view pool exists to keep exactly those alive). The ref is what lets the
  // once-per-mount effect below read the current appearance without depending on it.
  const { terminalDark, shownFonts } = useTheme();
  const { user, sessionVia } = useAuth();
  const userId = user?.userId ?? "";
  const darkRef = useRef(terminalDark);
  darkRef.current = terminalDark;
  const termRef = useRef<XTerminal | null>(null);
  /** Writes the screen in the faces the device has, once they are in. */
  const setFace = useRef<(() => Promise<void>) | null>(null);
  // Touch affordances. The bar is the only consumer of all three: the control handle the
  // effect publishes once a terminal is live, the sticky modifiers it arms (spent on the
  // data path below), and whether xterm holds focus (which way the keyboard cap points).
  const coarsePointer = useCoarsePointer();
  const coarseRef = useRef(coarsePointer);
  coarseRef.current = coarsePointer;
  const control = useRef<TerminalControl | null>(null);
  const [modifiers, setModifiers] = useState<TerminalModifiers>(NO_MODIFIERS);
  const modifiersRef = useRef(modifiers);
  modifiersRef.current = modifiers;
  const [focused, setFocused] = useState(false);
  /** What the right-click just made offers, or null where the click is not a menu's. */
  const menu = useRef<TerminalMenuActs | null>(null);
  const external = useRef(false);
  external.current = isDesktopShellWindow({ sessionVia });
  // The app's own mode and pack move the surface the screen reads. The page has them later than
  // React: the mode once its cross-fade has photographed the old window, a pack with its stylesheet.
  useEffect(() => {
    if (!shown) return;
    const apply = (): void => {
      if (termRef.current) applyTheme(termRef.current, terminalDark, hostRef.current);
    };
    apply();
    const page = new MutationObserver(apply);
    page.observe(document.documentElement, { attributeFilter: ["class", "data-theme"] });
    return () => page.disconnect();
  }, [shown, terminalDark]);
  // Another code font while the screen stands. The page names it after React has drawn.
  useEffect(() => {
    const id = requestAnimationFrame(() => void setFace.current?.());
    return () => cancelAnimationFrame(id);
  }, [shownFonts.mono]);
  const shownRef = useRef(shown);
  const comeBack = useRef<() => void>(() => {});
  /** In the frame a kept view comes back in, a size that grew meanwhile is fitted at once. */
  const returning = useRef(false);
  useLayoutEffect(() => {
    const back = shown && !shownRef.current;
    shownRef.current = shown;
    if (!back) return;
    if (termRef.current) applyTheme(termRef.current, darkRef.current, hostRef.current);
    comeBack.current();
    returning.current = true;
    const frame = requestAnimationFrame(() => setTimeout(() => (returning.current = false), 0));
    return () => cancelAnimationFrame(frame);
  }, [shown]);
  // Kept in refs so the (intentionally once-per-mount) effect always calls the latest
  // callbacks without re-running when a parent re-renders with a new closure.
  const callbacks = useRef({ ensure, onStatus, onInfo, onTitle, onCloseRequest });
  callbacks.current = { ensure, onStatus, onInfo, onTitle, onCloseRequest };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let teardown: (() => void) | null = null;

    // Deferred by one macrotask on purpose. StrictMode mounts, unmounts and remounts this
    // effect synchronously in development; opening an xterm and disposing it inside that
    // window leaves xterm's own queued viewport sync to run against a disposed instance
    // ("cannot read properties of undefined (reading 'dimensions')"). Starting a tick later
    // means the throwaway mount never opens a terminal at all.
    const startTimer = setTimeout(() => {
      if (cancelled) return;
      void startTerminal(host).then((dispose) => {
        // The lazy xterm load can outlive a quick unmount: dispose immediately then.
        if (cancelled) dispose();
        else teardown = dispose;
      });
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      teardown?.();
    };

    async function startTerminal(container: HTMLDivElement): Promise<() => void> {
      const [{ Terminal }, { FitAddon }, { ClipboardAddon }] = await loadXterm();
      let disposed = false;
      let exited = false;
      /** Whether anything was written to the screen since the shell last heard of a size. */
      let redrawn = true;

      const report = (status: TerminalStatus, detail = ""): void => {
        if (!disposed) callbacks.current.onStatus?.(status, detail);
      };
      /** Resolves clicks on links by position (terminal-links.ts); fed by the providers' hover reports. */
      const links = new LinkClickTracker(() => term.cols);
      /** One abort for every DOM listener this terminal registers; fired at teardown. */
      const listenerAbort = new AbortController();

      const term = new Terminal({
        allowProposedApi: true,
        cursorBlink: true,
        fontFamily: terminalFontFamily(false),
        fontSize: 13,
        lineHeight: 1.2,
        scrollback: SCROLLBACK,
        theme: terminalTheme(darkRef.current, container),
        // OSC 8 hyperlinks — how a program that knows the terminal is capable writes a link.
        // The providers only REPORT links here; the click itself is resolved below by
        // position, because xterm's own activation cannot survive a redrawing program
        // (terminal-links.ts). `activate` stays a no-op so a click never opens twice.
        linkHandler: {
          activate: () => {},
          hover: (_event, text, range) => links.hover(text, range),
          leave: () => links.leave(),
        },
      });
      // Both faces arrive after the first paint at the earliest; naming them then makes the
      // renderer measure its glyphs again.
      setFace.current = async () => {
        const [wide, own] = await Promise.all([loadTerminalWideFace(), ownTerminalFace()]);
        const family = terminalFontFamily(wide, own);
        if (disposed || term.options.fontFamily === family) return;
        term.options.fontFamily = family;
        // Its cells may be of another width.
        fit.fit();
      };
      void setFace.current();
      const fit = new FitAddon();
      const screen = followScreen(term);
      term.loadAddon(fit);
      term.registerLinkProvider(terminalUrlProvider(term, links));
      term.loadAddon(programCopies(ClipboardAddon, writeClipboard));
      termRef.current = term;
      // Before open: xterm's width cache measures inside the container.
      applyTerminalTextSpacing(container);
      term.open(container);
      fit.fit();

      // Where a pointer event landed, in the coordinates the link ranges use. The screen
      // element is exactly cols × rows cells, so the cell size falls out of its box.
      const linkPosition = (event: MouseEvent) => {
        const screen = term.element?.querySelector(".xterm-screen");
        if (!screen) return null;
        const box = screen.getBoundingClientRect();
        return positionFromPointer(
          { x: event.clientX, y: event.clientY },
          { left: box.left, top: box.top, width: box.width, height: box.height },
          { cols: term.cols, rows: term.rows, viewportY: term.buffer.active.viewportY },
        );
      };
      const linkTarget = term.element;
      if (linkTarget) {
        const opts = { signal: listenerAbort.signal };
        linkTarget.addEventListener("mousemove", (e) => links.move(linkPosition(e)), opts);
        linkTarget.addEventListener(
          "mousedown",
          (e) => {
            if (e.button === 0) links.down(linkPosition(e), e.clientX, e.clientY);
          },
          opts,
        );
        linkTarget.addEventListener(
          "mouseup",
          (e) => {
            if (e.button !== 0) return;
            const uri = links.up(linkPosition(e), e.clientX, e.clientY);
            if (uri !== null) openTerminalLink(uri);
          },
          opts,
        );
      }

      /** Copies the active selection and clears it — the visual ack that the copy happened. */
      const copySelection = (): void => {
        const selection = term.getSelection();
        if (!selection) return;
        void writeClipboard(selection);
        term.clearSelection();
      };
      // Capture the armed keys at the gesture, then spend them on the first operation
      // that actually produces input. A denied clipboard read leaves them for the next key.
      let spentModifiers: TerminalModifiers | undefined;
      const spendModifiers = (mods: TerminalModifiers): TerminalModifiers => {
        if (!hasModifier(mods) || spentModifiers === mods) return NO_MODIFIERS;
        spentModifiers = mods;
        if (modifiersRef.current === mods) {
          modifiersRef.current = NO_MODIFIERS;
          setModifiers(NO_MODIFIERS);
        }
        return mods;
      };
      let pasteModifiers: TerminalModifiers | undefined;
      const paste = (text: string, mods: TerminalModifiers): void => {
        pasteModifiers = mods;
        try {
          term.paste(text);
        } finally {
          pasteModifiers = undefined;
        }
      };
      // Capture the clipboard text before xterm turns it into bytes using its current modes.
      container.addEventListener(
        "paste",
        (event) => {
          if (!event.clipboardData) return;
          event.preventDefault();
          event.stopPropagation();
          const text = event.clipboardData.getData("text/plain");
          const mods = modifiersRef.current;
          connection.withInputModes(() => paste(text, mods));
        },
        { capture: true, signal: listenerAbort.signal },
      );

      /** Async-clipboard paste (the paths where no native paste event exists). */
      const pasteFromClipboard = (): void => {
        if (!navigator.clipboard) return;
        const complete = connection.reserveInput();
        const mods = modifiersRef.current;
        void navigator.clipboard.readText().then(
          (text) => complete(text ? () => paste(text, mods) : undefined),
          () => complete(),
        );
      };

      /**
       * Keys the terminal decides before xterm does. xterm hands this handler its own
       * textarea's events and nothing else, so everything here is seen only by the terminal
       * that has focus.
       *
       * 1. Clipboard keys, a fixed platform convention (lib/shortcuts/terminal-clipboard.ts):
       *    a copy writes the selection here; a paste rides the browser's NATIVE paste event
       *    into xterm's textarea (no clipboard permission involved), so returning false —
       *    skip xterm's own key handling, keep the browser default — is the whole
       *    implementation, and calling the async clipboard API as well would double-paste.
       * 2. The keymap (lib/shortcuts/terminal-keys.ts decides). The terminal-scope command
       *    (`terminal.close`, ⌃⌥` / Ctrl+Alt+` by default) is consumed here so it never
       *    reaches the shell. Everything else is xterm's: the shell keeps every key xterm would
       *    send it, even one an app command is bound to (Ctrl+W, tmux's Ctrl+B, and on Linux
       *    the Ctrl+Alt chords, which xterm sends as Meta), and the chords xterm sends nothing
       *    for — Ctrl+`, Ctrl+Shift+`, every ⌘ chord, and on Windows the Ctrl+Alt ones it
       *    leaves to AltGr — are left un-prevented and bubble to the window dispatcher that
       *    owns them.
       */
      const platform = currentPlatform();
      term.attachCustomKeyEventHandler((event) => {
        if (event.type !== "keydown") return true;
        const clipboard = terminalClipboardAction(event, platform, term.hasSelection());
        if (clipboard === "copy") {
          copySelection();
          return false;
        }
        if (clipboard === "paste") {
          return false; // native paste path (see above)
        }
        const action = terminalKeyAction(event, keymap(), platform, {
          canClose: callbacks.current.onCloseRequest !== undefined,
        });
        switch (action) {
          case "shell":
            return true;
          case "consume":
            event.preventDefault();
            event.stopPropagation();
            return false;
          case "close":
            event.preventDefault();
            event.stopPropagation();
            callbacks.current.onCloseRequest?.();
            return false;
        }
      });

      /**
       * Terminal mouse conventions. All of these step aside when a full-screen app (vim,
       * htop) has turned mouse tracking on — the app owns the pointer then, and xterm
       * forwards the events as escape codes.
       */
      const { signal } = listenerAbort;
      const appOwnsMouse = (): boolean => term.modes.mouseTrackingMode !== "none";
      // A long press on a touchscreen also raises `contextmenu`, and it is not a right
      // click: the finger that meant to select text would paste the clipboard into a live
      // shell instead. Touch gets the key bar's paste cap, which says what it does.
      let touchPointer = false;
      container.addEventListener(
        "pointerdown",
        (event) => {
          touchPointer = event.pointerType === "touch" || event.pointerType === "pen";
        },
        { signal },
      );
      container.addEventListener(
        "contextmenu",
        (event) => {
          menu.current = null;
          if (!appOwnsMouse() && !touchPointer) {
            // Windows' own terminals copy the selection on a right-click, or else paste.
            if (platform === "windows") {
              if (term.hasSelection()) copySelection();
              else pasteFromClipboard();
            } else {
              const link = links.at(linkPosition(event));
              menu.current = {
                ...(link !== null && isOpenableLink(link)
                  ? {
                      link: {
                        external: external.current,
                        open: () => openTerminalLink(link),
                        copy: () => void copyAndSay(link),
                      },
                    }
                  : {}),
                ...(term.hasSelection() ? { onCopy: copySelection } : {}),
                ...(navigator.clipboard ? { onPaste: pasteFromClipboard } : {}),
                onSelectAll: () => term.selectAll(),
              };
            }
          }
          // A terminal never shows the page's own menu.
          if (menu.current === null) event.preventDefault();
        },
        { signal },
      );
      container.addEventListener(
        "mousedown",
        (event) => {
          // Middle click: paste (the X11 convention; browser autoscroll is useless here).
          if (event.button === 1 && !appOwnsMouse()) {
            event.preventDefault();
            pasteFromClipboard();
          }
        },
        { signal },
      );
      /**
       * A finger dragging while a program owns the mouse: the wheel it does not have.
       *
       * xterm turns its own touch scrolling off for exactly these programs, and they are the
       * ones that need it most — a TUI on the alternate screen (Claude Code) leaves the
       * terminal no scrollback to scroll, draws its transcript itself, and pages it only when
       * a wheel reports. So the travel becomes wheel events (terminal-touch.ts for the
       * arithmetic), dispatched at xterm's own element so IT encodes them in whatever
       * protocol the program asked for — hand-rolled SGR here would be a second encoder to
       * keep in step with the first.
       *
       * A tap is left alone: nothing scrolls until the travel passes the slop, so the
       * browser's tap-to-click still reaches a program that answers clicks. Where the mouse
       * is free, xterm's own touch handling runs first (on its element, below this one) and
       * this stays out of the way entirely.
       */
      const touchScroll = new TouchScroll();
      /** The height of one row, in pixels: the screen element is exactly rows cells tall. */
      const cellHeight = (): number => {
        const screen = term.element?.querySelector(".xterm-screen");
        if (!screen || term.rows <= 0) return 0;
        return screen.getBoundingClientRect().height / term.rows;
      };
      const wheelLine = (x: number, y: number, down: boolean): void => {
        term.element?.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: down ? 1 : -1,
            // Lines, not pixels: one event is one line, whatever this device's cells measure.
            deltaMode: 1,
            clientX: x,
            clientY: y,
            bubbles: true,
            cancelable: true,
          }),
        );
      };
      container.addEventListener(
        "touchstart",
        (event) => {
          if (!appOwnsMouse() || event.touches.length !== 1) {
            touchScroll.end(); // a second finger (pinch) is not a scroll
            return;
          }
          touchScroll.start(event.touches[0]!.clientY);
        },
        { signal, passive: true },
      );
      container.addEventListener(
        "touchmove",
        (event) => {
          const touch = event.touches[0];
          if (!touchScroll.started || event.touches.length !== 1 || touch === undefined) return;
          const lines = touchScroll.move(touch.clientY, cellHeight());
          if (!touchScroll.engaged) return;
          // The host carries `touch-none` on a touch device, so there is normally nothing
          // left to cancel; this is for the device that reports a fine pointer and is one
          // anyway, where the page would otherwise scroll out from under the gesture.
          if (event.cancelable) event.preventDefault();
          for (let i = Math.abs(lines); i > 0; i--) {
            wheelLine(touch.clientX, touch.clientY, lines > 0);
          }
        },
        { signal, passive: false },
      );
      container.addEventListener("touchend", () => touchScroll.end(), { signal, passive: true });
      container.addEventListener("touchcancel", () => touchScroll.end(), { signal, passive: true });

      // Click-to-focus anywhere in the view, padding included — finishing a selection drag
      // also lands here, which is fine: focusing xterm's textarea keeps the selection.
      container.addEventListener("mouseup", () => term.focus(), { signal });
      container.addEventListener("focusin", () => setFocused(true), { signal });
      container.addEventListener("focusout", () => setFocused(false), { signal });

      // Size ownership follows the user's attention (see server size-ownership.ts): the pty
      // is laid out for the most recent CLAIMING connection, and `update`s from anyone else
      // are ignored. Attaching claims; refocusing this view must claim again, or after
      // another window attaches this one could never win its geometry back.
      container.addEventListener(
        "focusin",
        () => {
          catchUp(); // it was written for the size the shell knows so far
          screen.tell();
          connection.send(encodeResize(term.cols, term.rows, "claim"));
        },
        { signal },
      );

      const send = (data: string): void => {
        connection.send(encodeFrame(TerminalOpcode.Input, data));
      };

      // Output for a view off screen waits here unread: xterm lays its scroll area out for every
      // line it reads, seen or not.
      let held = "";
      let late = false;
      /** What was held is with xterm, which reads it in a moment: until then the size stays. */
      let reading = false;
      const catchUp = (): void => {
        if (held === "" || disposed) return;
        redrawn = true;
        screen.beforeWrite();
        reading = true;
        term.write("", () => (late = true));
        term.write(held, () => (late = reading = false));
        held = "";
      };
      // What a program asked meanwhile gets no answer now: the server gave it one at the time
      // (session.ts there), and the shell would take a late one for typed keys.
      const alreadyAnswered = (): boolean => late;
      for (const id of QUERIES) term.parser.registerCsiHandler(id, alreadyAnswered);
      term.parser.registerDcsHandler({ intermediates: "$", final: "q" }, alreadyAnswered);
      for (const code of [4, 10, 11, 12])
        term.parser.registerOscHandler(code, (data) => late && data.includes("?"));
      // Nor does a program's copy of back then replace what has been copied since.
      term.parser.registerOscHandler(52, () => late);

      // While the link is down, what is typed waits for it (terminal-connection.ts); where the mouse
      // was then is nothing to tell a program afterwards. A wheel over a full-screen program would
      // come to it as arrow keys.
      term.attachCustomWheelEventHandler(
        () => connection.linkUp || term.buffer.active.type === "normal",
      );
      // onKey identifies the data generated by xterm's keyboard handler. Clipboard text
      // and IME commits can contain the same bytes and must pass through verbatim.
      let cursorKey: string | undefined;
      term.onKey(({ key, domEvent }) => {
        cursorKey = !domEvent.isComposing && /^\x1b(?:\[|O)[ABCDHF]$/.test(key) ? key : undefined;
      });
      term.onData((data) => {
        if (!connection.linkUp && MOUSE_REPORT.test(data)) return;
        const final = data === cursorKey ? data.charAt(2) : undefined;
        cursorKey = undefined;
        const mods = pasteModifiers ?? modifiersRef.current;
        connection.withInputModes(() => {
          const encoded = final
            ? cursorSequence(final, term.modes.applicationCursorKeysMode)
            : data;
          send(applyModifiers(encoded, spendModifiers(mods)));
        });
      });

      // Title changes ride the ordinary byte stream (OSC 0/2); this client's xterm parses
      // them, so the host can mirror the live title (e.g. onto the dock's tab strip).
      term.onTitleChange((title) => {
        if (!disposed) callbacks.current.onTitle?.(title);
      });

      /**
       * One connection, however many sockets that takes (terminal-connection.ts): it owns
       * the first attach, the heartbeat and every reattach. This view only says what a
       * frame means and what a status looks like.
       */
      const connection = new TerminalConnection({
        first: async () => {
          const terminal = await callbacks.current.ensure(term.cols, term.rows);
          callbacks.current.onInfo?.(terminal);
          return terminal.id;
        },
        // A reattach that finds no terminal has nothing to come back to: the shell exited
        // and was reaped while this page was away.
        recheck: async (id) =>
          (await probeJson<TerminalInfo>(`/api/terminals/${encodeURIComponent(id)}`)) !== null,
        open: (id, handlers) => {
          screen.tell();
          return openTerminalStream(streamUrl(id, term.cols, term.rows, userId), handlers);
        },
        onFrame: (frame, parsed) => {
          switch (frame.opcode) {
            // The restore stream is self-contained (reset + clear + repaint + cursor), so
            // it is written like any other output; calling term.reset() here would race
            // with xterm's parser instead.
            case TerminalOpcode.Restore:
            case TerminalOpcode.Output:
              if (!shownRef.current && !parsed) {
                held += frame.text;
                if (held.length > HELD_OUTPUT) catchUp();
                break;
              }
              catchUp();
              redrawn = true;
              screen.beforeWrite();
              term.write(frame.text, parsed);
              break;
            case TerminalOpcode.Exit: {
              const end = JSON.parse(frame.text) as { exitCode: number; signal: number | null };
              const code = String(end.exitCode);
              exited = true;
              connection.stop(); // an exited pty is not something to reattach to
              catchUp();
              // Nobody saw it end: the screen says so when it is looked at again.
              if (!shownRef.current)
                term.write("", () => {
                  if (disposed) return;
                  const how = end.signal
                    ? S.terminal.endedBySignal(String(end.signal))
                    : S.terminal.exitedWithCode(code);
                  // Below the shell's output, or on the last row of a program that had the screen,
                  // whatever colours and scroll region it left behind.
                  const row =
                    term.buffer.active.type === "alternate" ? `\x1b[${term.rows}H` : "\r\n";
                  term.write(
                    `\x1b[!p${row}\x1b[2K\x1b[?25l\x1b[2m${S.terminal.endedAway(how)}\x1b[0m`,
                  );
                });
              report("exited", code);
              break;
            }
            default:
              break;
          }
        },
        onStatus: (status, detail) => {
          if (exited) return; // the exit already said what happened to this terminal
          report(status, detail);
        },
      });
      connection.start();
      comeBack.current = () => {
        catchUp();
        connection.wake();
      };

      // A network that comes back, or a tab that does, is a reason to reattach now instead
      // of sitting out the backoff — on a phone both happen all day. Waking also probes a
      // socket that merely LOOKS open, which is what a suspended tab usually comes back to.
      window.addEventListener("online", () => connection.wake(), { signal });
      document.addEventListener(
        "visibilitychange",
        () => {
          if (!document.hidden) connection.wake();
        },
        { signal },
      );

      // Geometry changes are `update`s: this connection claimed the size when it attached
      // (?cols/?rows on the stream URL, and again on focusin above); an update only
      // applies while this connection still holds ownership.
      // The shell hears of a size once it has settled, not per pixel. A phone resizes this
      // container constantly — the address bar collapses, the soft keyboard opens, the dock is
      // dragged — and each size that reaches the pty costs a SIGWINCH and a full repaint from
      // whatever is running, which on a slow link is the most expensive thing the terminal can
      // do. So fit on the trailing edge, and only tell the server when the GRID actually
      // changed; most pixel changes do not move it.
      let resizeTimer: ReturnType<typeof setTimeout> | null = null;
      const settle = (): void => {
        fit.fit();
        term.options.scrollback = SCROLLBACK;
        if (!screen.tell()) return;
        redrawn = false;
        connection.send(encodeResize(term.cols, term.rows, "update"));
      };
      // Under a mouse the screen itself does not wait for that: it follows the edge being
      // dragged, or its text would be cut off there until the hand rests. A full-screen program
      // lays its own screen out, so it is told as it goes, one size for each time it draws.
      let followAt = 0;
      const follow = (): void => {
        const from = performance.now();
        if (reading || from < followAt) return;
        if (term.buffer.active.type === "alternate") {
          if (!redrawn) return;
          settle();
          followAt = from + FOLLOW_PROGRAM_GAP_MS;
          return;
        }
        const wanted = fit.proposeDimensions();
        if (wanted === undefined || Number.isNaN(wanted.cols) || Number.isNaN(wanted.rows)) return;
        term.options.scrollback = SCROLLBACK_MOVING;
        if (!screen.follow(wanted)) return;
        const spent = performance.now() - from;
        followAt = from + Math.max(FOLLOW_GAP_MS, spent * FOLLOW_SHARE);
      };
      const refit = (): void => {
        resizeTimer = null;
        // It may have left the screen since: parked, it still has the size it had there.
        if (disposed || container.clientHeight === 0) return;
        catchUp();
        if (reading) return term.write("", refit);
        applyTheme(term, darkRef.current, container);
        settle();
      };
      const observer = new ResizeObserver(([entry]) => {
        if (disposed || !shownRef.current) return;
        const moving = resizeTimer !== null;
        if (resizeTimer !== null) clearTimeout(resizeTimer);
        // A narrower one can be a panel on its way open: the shell hears of it when it rests. Told
        // on the way, it draws its prompt again a row too high, over the last lines printed.
        const narrower = moving || (fit.proposeDimensions()?.cols ?? term.cols) < term.cols;
        if (returning.current && !narrower) return refit();
        // A view off the page has no box to follow.
        if (!coarseRef.current && entry !== undefined && entry.contentRect.width > 0) follow();
        resizeTimer = setTimeout(refit, RESIZE_SETTLE_MS);
      });
      observer.observe(container);
      // A shell can take a second to come: a menu or a dialog opened by then keeps the keyboard.
      if (!kitLayerOpen()) term.focus();

      // What the touch key bar drives. Published after the terminal is open and dropped on
      // dispose, so a bar tap between two attaches is a no-op rather than a throw.
      control.current = {
        send: (data) => {
          const mods = modifiersRef.current;
          connection.withInputModes(() => {
            const armed = spendModifiers(mods);
            send(
              typeof data === "string" ? data : data(term.modes.applicationCursorKeysMode, armed),
            );
          });
        },
        paste: pasteFromClipboard,
        focus: () => term.focus(),
        blur: () => term.blur(),
      };

      return () => {
        disposed = true;
        termRef.current = null;
        comeBack.current = () => {};
        control.current = null;
        listenerAbort.abort();
        observer.disconnect();
        if (resizeTimer !== null) clearTimeout(resizeTimer);
        connection.stop();
        term.dispose();
      };
    }
  }, []);

  // The className lands on the WRAPPER, not on the xterm host: the host has to be the
  // flex child that takes the leftover height, so that the bar's own height comes off the
  // terminal's grid instead of pushing the surface past its container.
  return (
    <div className={`flex flex-col ${className ?? "min-h-0 flex-1 overflow-hidden"}`}>
      {/* `touch-none` on a touch device: the drag above is the gesture, and the browser
          must not take it for its own (a page scroll, a pull-to-refresh) — which also
          stops mid-gesture cancellation, since a taken-over touch stops being cancelable.
          xterm's own touch scrolling sets scrollTop itself and is unaffected. */}
      <RowContextMenu getItems={() => (menu.current ? terminalMenu(menu.current) : [])}>
        {/* ui-allow hand-frame: the terminal's own ground behind its canvas, in its own light or dark */}
        <ContextMenuTrigger
          ref={hostRef}
          // A finger held here selects or scrolls; the key bar has its paste.
          onTouchStart={(event) => event.preventBaseUIHandler()}
          onContextMenu={(event) => {
            if (menu.current === null) event.preventBaseUIHandler();
          }}
          className={`min-h-0 flex-1 overflow-hidden bg-background text-foreground ${coarsePointer ? "touch-none" : ""}`}
        />
      </RowContextMenu>
      {coarsePointer && (
        <TerminalKeyBar
          control={control}
          modifiers={modifiers}
          onModifiers={setModifiers}
          focused={focused}
        />
      )}
    </div>
  );
}
