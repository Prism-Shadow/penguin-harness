/**
 * The conversation's own context menu: a secondary click — or Shift+F10, or the keyboard's
 * Menu key — inside the message stream. On a web link it offers the rows other modules contribute
 * for it (`ChatModule.linkActions`: the agent browser's Open in built-in browser), then Open in
 * system browser (Open in new tab from a browser) and Copy link address; on a selection, Copy and
 * Add to conversation; on a link
 * while text is selected, both, the selection's rows after a divider. The rules (which gestures
 * it takes, which rows it shows, where a keyboard-opened menu hangs, what an excerpt becomes)
 * are pure and live in lib/selection-menu.ts; this half reads the DOM and runs the rows.
 *
 * It is the Files panel preview's selection menu applied to the conversation, and it borrows
 * that menu's parts instead of copying them: `useRowContextMenu` for the anchored open state
 * and its dismissal, the `Dropdown` in `anchorRect` mode for the panel, the small Menu rows,
 * and `restoreSelection` for the highlight. It is also what gives the desktop app a
 * copy menu for conversation text, and a menu for its links, since Electron raises no context
 * menu of its own.
 *
 * Whatever the rules decline is left to the browser untouched: `preventDefault` runs only once
 * the rules have taken the gesture, inside the stream's own handler, so a right-click with no
 * selection and off a web link, on a field, or on a selection that runs out of the stream still
 * gets the native menu. A touch or pen press-and-hold is declined outright — the OS selection
 * and link menus own that gesture — which is why none of the hook's press-and-hold handlers are
 * spread here.
 *
 * Copy writes what ⌘C writes from the same selection: its text as plain text, and nothing else
 * (lib/selection-copy.ts holds that rule for both).
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  toast,
} from "@prismshadow/penguin-kit";
import { CopyIcon, ExternalLinkIcon, LinkIcon, MessageSquarePlusIcon } from "lucide-react";

import type { LinkRow } from "@prismshadow/penguin-web-plugin";
import {
  LINK_MENU_ITEMS,
  S,
  SELECTION_MENU_ITEMS,
  excerptReference,
  inEditable,
  isDesktopShellWindow,
  linkAnchor,
  menuLinkHref,
  restoreSelection,
  selectionEndAnchor,
  streamMenuContent,
  useAuth,
  writeClipboard,
  writeSelectionCopy,
} from "@prismshadow/penguin-web/internal";
import type { ComposerReference } from "@prismshadow/penguin-web/internal";

import { useLinkActionRows } from "./link-actions";

/** A viewport box a menu hangs from. */
interface AnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** The part of a context-menu gesture the anchoring rule reads. */
interface ContextMenuEventLike {
  button: number;
  clientX: number;
  clientY: number;
}

/**
 * Where a context menu hangs: at the pointer for a secondary click, else (the keyboard's menu
 * key, which reports no pointer) from the box the gesture is about.
 */
function contextMenuAnchor(e: ContextMenuEventLike, fallback: AnchorRect): AnchorRect {
  const pointer = e.button === 2 && !(e.clientX === 0 && e.clientY === 0);
  return pointer ? { top: e.clientY, bottom: e.clientY, left: e.clientX, right: e.clientX } : fallback;
}

/** The keyboard's ask for a context menu: the menu key, or Shift+F10. */
function isContextMenuKey(e: { key: string; shiftKey: boolean }): boolean {
  return e.key === "ContextMenu" || (e.shiftKey && e.key === "F10");
}

/** A contributed row's glyph: a 24×24 line path, as the plugin slot hands it over. */
function PathGlyph({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

const copied = () => toast.success(S.common.copied);

/** The selection a gesture opened the menu on, captured before anything could collapse it. */
export interface CapturedSelection {
  /** What was selected, as the selection itself reads it. */
  text: string;
  /**
   * The range, cloned at the gesture: the live one follows the document's selection, which the
   * composer clears the moment it takes focus to receive the excerpt.
   */
  range: Range;
}

/**
 * The selection's rows, in SELECTION_MENU_ITEMS order. Copy writes the selection's text to the
 * clipboard as plain text and confirms with a toast: a row closes under the pointer, so it
 * cannot carry the copy button's at-the-control feedback (the Files panel's copy-path row
 * confirms the same way).
 * Add to conversation hands the excerpt to the composer as a chip; nothing already typed is
 * touched and nothing is sent.
 */
export function SelectionMenuRows({
  selection,
  onAddExcerpt,
  onDone,
}: {
  selection: CapturedSelection;
  /** Stages the excerpt in this conversation's composer. */
  onAddExcerpt: ((reference: ComposerReference) => void) | undefined;
  /** Runs after either row has acted: closes the panel and puts the highlight back. */
  onDone: (selection: CapturedSelection) => void;
}) {
  return (
    <>
      {SELECTION_MENU_ITEMS.map((item) =>
        item === "copy" ? (
          <DropdownMenuItem
            key={item}
            onClick={() => {
              void writeSelectionCopy(selection.text).then((ok) => ok && copied());
              onDone(selection);
            }}
          >
            <CopyIcon />
            <span>{S.common.copy}</span>
          </DropdownMenuItem>
        ) : onAddExcerpt ? (
          <DropdownMenuItem
            key={item}
            onClick={() => {
              onAddExcerpt(excerptReference(selection.text));
              onDone(selection);
            }}
          >
            <MessageSquarePlusIcon />
            <span>{S.files.addToChat}</span>
          </DropdownMenuItem>
        ) : null,
      )}
    </>
  );
}

/**
 * A web link's rows: the contributed ones first (`rows`, each running its own action), then the
 * app's own in LINK_MENU_ITEMS order. The external row opens the address as a new window: the
 * desktop app's window hands every other site's to the system browser, and a browser opens a
 * tab. Copy link address confirms with a toast, as Copy does.
 */
export function LinkMenuRows({
  href,
  rows,
  desktopShell,
  onDone,
}: {
  /** The link's web address (menuLinkHref). */
  href: string;
  /** The rows other modules offer for this link now (link-actions.ts), in order. */
  rows: readonly LinkRow[];
  /** This page is the desktop app's own window, so "outside the app" is the system browser. */
  desktopShell: boolean;
  /** Runs after a row has acted: closes the panel and puts back any highlight. */
  onDone: () => void;
}) {
  const run = (action: () => void) => () => {
    action();
    onDone();
  };
  return (
    <>
      {[
        ...rows.map((row) => (
          <DropdownMenuItem key={row.label} onClick={run(row.onSelect)}>
            <PathGlyph d={row.glyph} />
            <span>{row.label}</span>
          </DropdownMenuItem>
        )),
        ...LINK_MENU_ITEMS.map((item) => {
          switch (item) {
            case "openExternal":
              return (
                <DropdownMenuItem
                  key={item}
                  onClick={run(() => window.open(href, "_blank", "noopener,noreferrer"))}
                >
                  <ExternalLinkIcon />
                  <span>{desktopShell ? S.chat.linkMenu.openExternal : S.chat.linkMenu.openInNewTab}</span>
                </DropdownMenuItem>
              );
            case "copyLink":
              return (
                <DropdownMenuItem
                  key={item}
                  onClick={run(() => {
                    void writeClipboard(href).then((ok) => ok && copied());
                  })}
                >
                  <LinkIcon />
                  <span>{S.chat.linkMenu.copyLink}</span>
                </DropdownMenuItem>
              );
          }
        }),
      ]}
    </>
  );
}

/**
 * LinkMenuRows as the stream shows them: the contributed rows for the link, followed live, and
 * whether this is the desktop app's window from the session. Mounted only while the menu is open,
 * so the stream itself neither re-renders on a contributor's changes nor needs the session to
 * render.
 */
function StreamLinkRows({ href, onDone }: { href: string; onDone: () => void }) {
  const rows = useLinkActionRows(href);
  const { desktopMode, sessionVia } = useAuth();
  return (
    <LinkMenuRows
      href={href}
      rows={rows}
      desktopShell={isDesktopShellWindow({ desktopMode, sessionVia })}
      onDone={onDone}
    />
  );
}

/** A viewport box as the anchoring rules take it. */
const toAnchor = (r: DOMRect): AnchorRect => ({
  top: r.top,
  bottom: r.bottom,
  left: r.left,
  right: r.right,
});

/** The link the node lies in, when that link is part of the stream. */
function linkAt(node: Node, host: Node): HTMLAnchorElement | null {
  const element = node instanceof Element ? node : node.parentElement;
  const link = element?.closest("a[href]") ?? null;
  return link instanceof HTMLAnchorElement && host.contains(link) ? link : null;
}

/** What the open menu acts on, captured at the gesture: a link's address, a selection, or both. */
interface CapturedMenu {
  linkHref: string | null;
  selection: CapturedSelection | null;
}

export interface StreamSelectionMenu {
  /** Whether the menu is open: the stream holds its auto-follow while it is (see stream-follow.ts). */
  open: boolean;
  /** Attach to the stream's scroll container: the element a selection has to lie inside. */
  hostRef: (el: HTMLElement | null) => void;
  /** Spread onto the same element. */
  hostProps: {
    onPointerDown: (e: ReactPointerEvent) => void;
    onContextMenu: (e: ReactMouseEvent) => void;
    onKeyDown: (e: ReactKeyboardEvent) => void;
  };
  /** The portaled panel: render it anywhere in the stream's own tree. */
  panel: ReactNode;
}

export function useStreamSelectionMenu(
  onAddExcerpt?: (reference: ComposerReference) => void,
): StreamSelectionMenu {
  // The anchor the menu hangs from, and the stream it belongs to: a scroll of the stream moves
  // the point the menu hangs off, so it closes the menu.
  const host = useRef<HTMLElement | null>(null);
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);
  const menu = {
    open: anchor !== null,
    anchorOwner: () => host.current,
    openAt: setAnchor,
    close: () => setAnchor(null),
  };
  useEffect(() => {
    const el = host.current;
    if (anchor === null || el === null) return;
    const close = () => setAnchor(null);
    el.addEventListener("scroll", close, { passive: true });
    return () => el.removeEventListener("scroll", close);
  }, [anchor]);
  const hostRef = useCallback((el: HTMLElement | null) => {
    host.current = el;
  }, []);
  const [captured, setCaptured] = useState<CapturedMenu | null>(null);
  /**
   * The pointer that last pressed inside the stream. A `contextmenu` event is a PointerEvent in
   * current Chromium, which names its pointer itself; elsewhere it is a plain MouseEvent, and
   * the press that preceded it is the only witness to whether a finger raised it.
   */
  const lastPointer = useRef("");
  /** Where Escape hands focus back: the element inside the stream that held it when the menu opened, if any. */
  const focusBefore = useRef<HTMLElement | null>(null);

  /**
   * Opens the menu on the link the gesture landed on and on the document's selection, as far
   * as the rules take them; returns whether it opened.
   */
  const openMenu = (
    target: EventTarget | null,
    gesture: ContextMenuEventLike,
    pointerType: string,
  ): boolean => {
    const host = menu.anchorOwner();
    // Events raised in the portaled panel reach this handler through React's tree; only a
    // gesture that really happened inside the stream counts.
    if (host === null || !(target instanceof Node) || !host.contains(target)) return false;
    const selection = window.getSelection();
    const range =
      selection !== null && selection.rangeCount > 0 && !selection.isCollapsed
        ? selection.getRangeAt(0)
        : null;
    // The text is the whole selection's, so the rules take its range count too: a selection
    // of several ranges reads text this one range cannot vouch for (see opensSelectionMenu).
    const selectedText = range !== null && selection !== null ? selection.toString() : "";
    const link = linkAt(target, host);
    const content = streamMenuContent({
      selectedText,
      rangeCount: selection?.rangeCount ?? 0,
      firstRangeInStream: range !== null && host.contains(range.commonAncestorContainer),
      pointerType,
      onEditable: inEditable(target),
      linkHref: link === null ? null : menuLinkHref(link.getAttribute("href")),
    });
    if (content === null) return false;
    // A keyboard user has no pointer to hang the menu from: it drops from the link it is
    // about, else it hangs where a caret at the selection's end would sit.
    let keyboardAnchor: AnchorRect;
    if (content.linkHref !== null && link !== null) {
      keyboardAnchor = linkAnchor(
        Array.from(link.getClientRects(), toAnchor),
        toAnchor(link.getBoundingClientRect()),
      );
    } else if (content.selection && range !== null) {
      keyboardAnchor = selectionEndAnchor(
        Array.from(range.getClientRects(), toAnchor),
        toAnchor(range.getBoundingClientRect()),
      );
    } else {
      return false;
    }
    const kept: CapturedSelection | null =
      content.selection && range !== null
        ? { text: selectedText, range: range.cloneRange() }
        : null;
    setCaptured({ linkHref: content.linkHref, selection: kept });
    const active = document.activeElement;
    focusBefore.current = active instanceof HTMLElement && host.contains(active) ? active : null;
    // Put back at once, as the Files preview does: the press that asked for the menu, and the
    // panel taking focus, can each collapse the highlight the menu is about to act on.
    if (kept !== null) restoreSelection(kept.range);
    menu.openAt(contextMenuAnchor(gesture, keyboardAnchor));
    return true;
  };

  const hostProps: StreamSelectionMenu["hostProps"] = {
    onPointerDown: (e) => {
      lastPointer.current = e.pointerType;
    },
    onContextMenu: (e) => {
      const named = (e.nativeEvent as MouseEvent & { pointerType?: unknown }).pointerType;
      const pointerType = typeof named === "string" && named !== "" ? named : lastPointer.current;
      if (openMenu(e.target, e, pointerType)) e.preventDefault();
    },
    onKeyDown: (e) => {
      if (!isContextMenuKey(e)) return;
      // No pointer: the anchoring rule reads (0, 0) with no button as the keyboard asking.
      if (openMenu(e.target, { button: 0, clientX: 0, clientY: 0 }, "")) e.preventDefault();
    },
  };

  const done = (selection: CapturedSelection | null) => {
    menu.close();
    // Scheduled after the composer's own focus frame (addReference schedules that one first),
    // so the highlight comes back after the focus that cleared it.
    if (selection !== null) restoreSelection(selection.range);
  };

  // p4: kit gap — the kit's DropdownMenuContent takes no virtual anchor, so the menu hangs from
  // an empty trigger laid at the anchor's box. Escape hands focus back to what held it in the
  // stream when the menu opened.
  const panel = (
    <DropdownMenu
      open={menu.open && captured !== null}
      onOpenChange={(open) => {
        if (!open) menu.close();
      }}
    >
      <DropdownMenuTrigger
        nativeButton={false}
        tabIndex={-1}
        aria-hidden
        render={
          <span
            className="pointer-events-none fixed"
            style={
              anchor === null
                ? { display: "none" }
                : {
                    top: anchor.top,
                    left: anchor.left,
                    width: Math.max(0, anchor.right - anchor.left),
                    height: Math.max(0, anchor.bottom - anchor.top),
                  }
            }
          />
        }
      />
      <DropdownMenuContent
        className="min-w-36 max-w-[calc(100vw-2rem)]"
        finalFocus={() => focusBefore.current ?? true}
      >
        {captured !== null && (
          <>
            {captured.linkHref !== null && (
              <StreamLinkRows href={captured.linkHref} onDone={() => done(captured.selection)} />
            )}
            {captured.linkHref !== null && captured.selection !== null && (
              <DropdownMenuSeparator />
            )}
            {captured.selection !== null && (
              <SelectionMenuRows
                selection={captured.selection}
                onAddExcerpt={onAddExcerpt}
                onDone={done}
              />
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return { open: menu.open && captured !== null, hostRef, hostProps, panel };
}
