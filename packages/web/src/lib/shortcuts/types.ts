/**
 * The vocabulary of the keyboard shortcut system. Everything under lib/shortcuts/ is written
 * against these types and, except for the store's storage edge and the dispatcher's window
 * listener, touches no DOM: the matcher, formatter, conflict finder and reserved-chord tables
 * are pure functions over a `Chord`, so they run unchanged in Node for the tests.
 */

export type Platform = "mac" | "windows" | "linux";

/** Which host runs the page: tooltips drop a browser-reserved chord, and the settings page names the desktop menu's claims. */
export type HostKind = "browser" | "desktop";

/**
 * The focus scope a command is matched in. `global` matches anywhere; `terminal` only while an
 * xterm has focus; `editor` only inside a text editor's own key handler. Two focus scopes never
 * hold focus at once, which is what makes the resolution order deterministic.
 */
export type ShortcutScope = "global" | "terminal" | "editor";

/**
 * Settings-page grouping, display only. `panels` holds the dock and sidebar toggles, which are
 * global-scope commands grouped by what they act on rather than by where they fire.
 */
export type ShortcutGroup = "general" | "panels" | "terminal" | "editor";

/**
 * The rebindable commands. `palette.toggle` and `search.open` open the search palette (src/rescue/palette.tsx).
 */
export type CommandId =
  | "palette.toggle"
  | "search.open"
  | "sessions.search"
  | "chat.new"
  | "find.open"
  | "find.all"
  | "approval.allow"
  | "approval.deny"
  | "undo"
  | "sidebar.toggle"
  | "dock.toggleRight"
  | "dock.toggleBottom"
  | "dock.closeTab"
  | "terminal.toggle"
  | "terminal.new"
  | "terminal.close"
  | "editor.save"
  | "settings.open";

/**
 * One key combination. `code` is the `KeyboardEvent.code` of the non-modifier key ("KeyW",
 * "Backquote", "F12"): a physical position, so a chord survives a CJK IME, Shift, Caps Lock and a
 * macOS Option chord, none of which change `code`.
 */
export interface Chord {
  code: string;
  /** Mod = ⌘ on macOS, Ctrl elsewhere. */
  mod: boolean;
  /**
   * Literal Control. Only ever true on macOS; on the other platforms Control IS Mod and is
   * recorded as such, so a chord read back from an event never has both set there.
   */
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
}

export interface ShortcutCommand {
  id: CommandId;
  scope: ShortcutScope;
  group: ShortcutGroup;
  /** Allows the recovery palette to run over an open dialog or menu. */
  overDialogs?: true;
  /**
   * Runs only at times and leaves its key alone at others, so it takes nothing over: what the
   * browser or the desktop menu does with the same chord goes on working.
   */
  sharesKey?: true;
  /** Has no row on the Keyboard page: nothing in the app answers it yet. */
  unlisted?: true;
  /**
   * Serialized chords ("Mod+Shift+KeyW"); null = unbound by default. `default` covers every
   * platform without an entry of its own.
   */
  defaults: {
    default: string | null;
    mac?: string | null;
    windows?: string | null;
    linux?: string | null;
  };
  /**
   * Alternate desktop chord when the browser uses that combination itself; by platform where only
   * some desktops have it.
   */
  desktopDefault?: string | Partial<Record<Platform, string>>;
}

/** id → chord (null = unbound), fully resolved for the current platform. */
export type Keymap = ReadonlyMap<CommandId, Chord | null>;

/**
 * The persisted form, shared by the server's `ui_prefs.keybindings` and the browser mirror, is
 * declared once, with the other prefs types the server validates. Only overrides are stored; a
 * row equal to its default is absent. Unknown ids are carried through on write and never
 * applied, so a build that predates a command keeps its binding.
 */
export type { StoredKeybindings } from "@prismshadow/penguin-server/api";

/** The fields of a `KeyboardEvent` the matcher reads; React's synthetic event and a test literal both fit. */
export interface KeyLike {
  code: string;
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  /** A DOM or React event's modifier query; the matcher asks it for AltGraph. */
  getModifierState?: (key: string) => boolean;
  /** Test literals set this directly; on a real event it is read through getModifierState. */
  altGraph?: boolean;
}
