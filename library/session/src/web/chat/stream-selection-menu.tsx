/**
 * The conversation's own context menu: a secondary click — or Shift+F10, or the keyboard's
 * Menu key — inside the message stream. This half finds what the gesture is about (a web link, a
 * file, a picture, the selected text, a code block, a message) and draws the entries for it;
 * which entries those are, and what each does, is stream-menu.tsx. Which gestures the menu takes
 * on text and links, and where a keyboard-opened one hangs, are the pure rules of
 * lib/selection-menu.ts.
 *
 * The things are read off the page at the gesture, from what they already say there: a link's
 * address, `data-file-path` on a row that stands for a file, `data-stream-block` on the stream's
 * blocks. So a message carries no menu of its own and renders nothing for one; what the menu is
 * about is marked on the page while it is open, as a whole reply is copied from any of its lines.
 *
 * The menu uses the clicked point or the thing itself as a virtual anchor. The stream restores
 * the selection when the menu takes focus. Electron raises no context menu of its own, so in the
 * desktop app this is the only one.
 *
 * Whatever has no entries is left to the browser untouched: `preventDefault` runs only once
 * there is a menu to open, inside the stream's own handler, so a right-click on a field, on a
 * tool's row or on a selection that runs out of the stream still gets the native menu. A touch or
 * pen press-and-hold is declined outright — the OS selection and link menus own that gesture —
 * which is why none of the hook's press-and-hold handlers are spread here.
 *
 * Copy writes what ⌘C writes from the same selection: its text as plain text, and nothing else
 * (lib/selection-copy.ts holds that rule for both).
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import { DropdownMenu, DropdownMenuContent, cn } from "@prismshadow/penguin-kit";
import { isLongPressPointer } from "@prismshadow/penguin-ui";
import {
  ROW_MENU_WIDTH,
  RowMenuItems,
  inEditable,
  isDesktopShellWindow,
  linkAnchor,
  menuLinkHref,
  onSelection,
  resolveReplyLink,
  restoreSelection,
  selectionEndAnchor,
  streamMenuContent,
  useAuth,
  currentPlatform,
} from "@prismshadow/penguin-web/internal";
import type { ChatItem, ComposerReference } from "@prismshadow/penguin-web/internal";

import { useLinkActionRows } from "./link-actions";
import type { StreamRenderContext } from "./message-stream";
import { REPLY_READ } from "./reply-parts";
import { replyOfBlock, streamMenu } from "./stream-menu";
import type { StreamActs, StreamTarget } from "./stream-menu";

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
  /** A Mac's Control-click, which says it is the first button's. */
  ctrlKey: boolean;
  clientX: number;
  clientY: number;
}

/**
 * Where a context menu hangs: at the pointer for a secondary click, else (the keyboard's menu
 * key, which reports no pointer) from the box the gesture is about.
 */
function contextMenuAnchor(e: ContextMenuEventLike, fallback: AnchorRect): AnchorRect {
  const pointer = (e.button === 2 || e.ctrlKey) && !(e.clientX === 0 && e.clientY === 0);
  return pointer
    ? { top: e.clientY, bottom: e.clientY, left: e.clientX, right: e.clientX }
    : fallback;
}

/** The keyboard's ask for a context menu: the menu key, or Shift+F10. */
function isContextMenuKey(e: { key: string; shiftKey: boolean }): boolean {
  return e.key === "ContextMenu" || (e.shiftKey && e.key === "F10");
}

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
 * The open menu's entries. Mounted only while the menu is open, so the stream itself neither
 * renders again on a contributor's changes nor needs the session to render.
 */
function StreamMenuRows({
  target,
  acts,
  onDone,
}: {
  target: StreamTarget;
  acts: Omit<StreamActs, "desktopShell" | "linkRows">;
  /** Runs after an entry has acted: closes the panel and puts back any highlight. */
  onDone: () => void;
}) {
  const { sessionVia } = useAuth();
  const linkRows = useLinkActionRows(target.linkHref ?? null);
  const items = streamMenu(target, {
    ...acts,
    linkRows,
    desktopShell: isDesktopShellWindow({ sessionVia }),
  });
  return (
    <RowMenuItems
      kind="dropdown"
      items={items.map((item) => ({
        ...item,
        onSelect: () => {
          item.onSelect();
          onDone();
        },
      }))}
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

/** The page's origin, which a link to one of the app's own pages has. */
const pageOrigin: string | null = typeof location === "undefined" ? null : location.origin;

/**
 * What the node stands for besides a web link and the selection: the file, the picture, the code
 * block or the message it lies in. A tool's row and a run's work have no menu of their own.
 */
function thingAt(
  node: Element,
  link: HTMLAnchorElement | null,
  items: readonly ChatItem[],
  ctx: Pick<StreamRenderContext, "workspace" | "taskRunning">,
): StreamTarget | null {
  const row = node.closest<HTMLElement>("[data-file-path]");
  if (row !== null) return { file: row.dataset.filePath! };
  if (link !== null) {
    const to = resolveReplyLink(
      link.getAttribute("href") ?? undefined,
      ctx.workspace ?? null,
      pageOrigin,
    );
    if (to.kind === "file") return { file: to.path };
  }
  const press = node.closest('[data-slot="image-lightbox-trigger"]');
  const image = press?.querySelector("img") ?? (node instanceof HTMLImageElement ? node : null);
  if (image !== null) {
    // A picture of another site is a web address: this page may show it, not read it.
    const elsewhere = menuLinkHref(image.src);
    if (elsewhere !== null && new URL(elsewhere).origin !== pageOrigin)
      return { linkHref: elsewhere };
    return {
      image: {
        src: image.currentSrc || image.src,
        name: imageName(image),
        ...(press instanceof HTMLElement ? { open: () => press.click() } : {}),
      },
    };
  }
  const block = node.closest<HTMLElement>("[data-stream-block]");
  const words = node.closest(
    '[data-slot="markdown"], [data-slot="bubble"], [data-slot="message-footer"]',
  );
  if (block === null || words === null || node.closest('[data-slot="activity-card"]') !== null)
    return null;
  const sent = block.querySelector('[data-slot="bubble-content"]')?.textContent ?? "";
  const reply =
    sent.trim() !== ""
      ? null
      : replyOfBlock(items, block.dataset.streamBlock!, ctx.taskRunning === true);
  const message: StreamTarget | null =
    sent.trim() !== ""
      ? { text: { of: "message", value: sent } }
      : reply?.text === undefined
        ? reply
        : { ...reply, text: { ...reply.text, plain: () => shownWords(block) } };
  const code = node
    .closest('[data-slot="code-block"]')
    ?.querySelector('[data-slot="code-block-code"]')?.textContent;
  return code ? { ...message, text: { of: "code", value: code } } : message;
}

/** The words of a reply, in the block of its turn: without those of its tools' rows. */
const wordsOf = (block: Element): Element[] =>
  [...block.querySelectorAll('[data-slot="markdown"]')].filter(
    (part) => part.closest('[data-slot="activity-card"]') === null,
  );

/** On what the menu is about while it is open (styles.css). */
const MARK = "data-menu-about";

/** What of the page the entries for `found` are about: the narrowest thing that has them. */
function partsOf(
  found: StreamTarget,
  node: Element,
  link: HTMLAnchorElement | null,
): readonly Element[] {
  const near = (selector: string) => [node.closest(selector) ?? node];
  if (found.image !== undefined) return near('[data-slot="image-lightbox-trigger"]');
  if (found.file !== undefined) return [node.closest("[data-file-path]") ?? link ?? node];
  if (found.linkHref !== undefined) return [link ?? node];
  if (found.text?.of === "code") return near('[data-slot="code-block"]');
  const block = node.closest("[data-stream-block]");
  const sent = block?.querySelector('[data-slot="bubble-content"]');
  return sent ? [sent] : block ? wordsOf(block) : [];
}

/** A reply's words as the page shows them: what selecting them and pressing ⌘C gives. */
function shownWords(block: HTMLElement): string {
  const selection = window.getSelection();
  if (selection === null) return "";
  // A long reply still being written may have been drawn in part.
  for (const part of wordsOf(block)) part.dispatchEvent(new Event(REPLY_READ));
  const kept = selectedRange()?.cloneRange() ?? null;
  const words = wordsOf(block).map((part) => {
    selection.selectAllChildren(part);
    return selection.toString().trim();
  });
  selection.removeAllRanges();
  if (kept !== null) selection.addRange(kept);
  return words.filter((part) => part !== "").join("\n\n");
}

/** The name a picture is saved under: its file's, else its words'. */
function imageName(image: HTMLImageElement): string {
  const file = image.src.startsWith("data:")
    ? ""
    : decodeURIComponent(new URL(image.src, location.href).pathname.split("/").pop() ?? "");
  return /\.[a-z0-9]{2,5}$/i.test(file) ? file : `${image.alt.trim() || "image"}.png`;
}

/** The two ranges hold the same text of the page. */
const sameRange = (a: Range | null, b: Range | null): boolean =>
  a !== null &&
  b !== null &&
  a.startContainer === b.startContainer &&
  a.startOffset === b.startOffset &&
  a.endContainer === b.endContainer &&
  a.endOffset === b.endOffset;

/** The page's selection when it holds text, else null. */
function selectedRange(): Range | null {
  const selection = window.getSelection();
  return selection !== null && selection.rangeCount > 0 && !selection.isCollapsed
    ? selection.getRangeAt(0)
    : null;
}

/** What the open menu acts on, captured at the gesture, with the selection to put back. */
interface CapturedMenu {
  target: StreamTarget;
  /** What the menu is about, on the page; nothing for a selection, which shows by itself. */
  marked: readonly Element[];
  selection: CapturedSelection | null;
  byKey: boolean;
}

export interface StreamSelectionMenu {
  /** Whether the menu is open: the stream holds its auto-follow while it is (see stream-follow.ts). */
  open: boolean;
  /** Attach to the stream's scroll container: the element a selection has to lie inside. */
  hostRef: (el: HTMLElement | null) => void;
  /** Spread onto the same element. */
  hostProps: {
    onPointerDown: (e: ReactPointerEvent) => void;
    onMouseDown: (e: ReactMouseEvent) => void;
    onContextMenu: (e: ReactMouseEvent) => void;
    onKeyDown: (e: ReactKeyboardEvent) => void;
  };
  /** The portaled panel: render it anywhere in the stream's own tree. */
  panel: ReactNode;
}

export function useStreamSelectionMenu(
  /** Stages an excerpt in this conversation's composer. */
  onAddExcerpt: ((reference: ComposerReference) => void) | undefined,
  items: readonly ChatItem[],
  ctx: StreamRenderContext,
): StreamSelectionMenu {
  // The anchor the menu hangs from, and the stream it belongs to: a scroll of the stream moves
  // the point the menu hangs off, so it closes the menu. One that leaves the text where it is does
  // not: the rest of a long reply was drawn above it, for the menu's own Copy.
  const host = useRef<HTMLElement | null>(null);
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);
  const [captured, setCaptured] = useState<CapturedMenu | null>(null);
  /** What the menu was opened on, and where that stood. */
  const openedOn = useRef<{ at: Element; top: number } | null>(null);
  const menu = {
    open: anchor !== null,
    anchorOwner: () => host.current,
    openAt: setAnchor,
    close: () => setAnchor(null),
  };
  useEffect(() => {
    const el = host.current;
    if (anchor === null || el === null) return;
    const close = () => {
      const { at, top } = openedOn.current ?? {};
      if (at?.isConnected && Math.abs(at.getBoundingClientRect().top - top!) <= 1) return;
      setAnchor(null);
    };
    el.addEventListener("scroll", close, { passive: true });
    return () => el.removeEventListener("scroll", close);
  }, [anchor]);
  // On the elements themselves: the stream renders nothing for its menu.
  useLayoutEffect(() => {
    if (anchor === null || captured === null) return;
    for (const el of captured.marked) el.setAttribute(MARK, "");
    return () => {
      for (const el of captured.marked) el.removeAttribute(MARK);
    };
  }, [anchor, captured]);
  const hostRef = useCallback((el: HTMLElement | null) => {
    host.current = el;
  }, []);
  /**
   * The pointer that last pressed inside the stream. A `contextmenu` event is a PointerEvent in
   * current Chromium, which names its pointer itself; elsewhere it is a plain MouseEvent, and
   * the press that preceded it is the only witness to whether a finger raised it.
   */
  const lastPointer = useRef("");
  /**
   * What was selected as that press began. A Mac selects the word under a right-click before it
   * asks for the menu; that word is nobody's selection, and the message under it is meant. So is
   * the thing under a press that lands beside what a person has selected.
   */
  const selectedBefore = useRef<Range | null>(null);

  const { onOpenFile, fileActs, onFork, origin } = ctx;
  const acts: Omit<StreamActs, "desktopShell" | "linkRows"> = {
    ...(onOpenFile ? { onOpenFile } : {}),
    ...(fileActs ? { fileUrl: fileActs.url, revealFile: fileActs.reveal } : {}),
    ...(onAddExcerpt ? { onQuote: onAddExcerpt } : {}),
    // A subagent's conversation is the parent's to fork, as its replies' footers have it.
    ...(onFork && origin.length === 0 ? { onFork: (to) => void onFork(to) } : {}),
  };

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
    const live = selectedRange();
    const picked =
      pointerType === "" ||
      (live !== null &&
        sameRange(live, selectedBefore.current) &&
        onSelection(live, gesture.clientX, gesture.clientY));
    const range = picked ? live : null;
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
    const element = target instanceof Element ? target : target.parentElement;
    const found: StreamTarget | null =
      content !== null
        ? {
            ...(content.linkHref !== null ? { linkHref: content.linkHref } : {}),
            ...(content.selection ? { text: { of: "selection", value: selectedText } } : {}),
          }
        : element === null ||
            isLongPressPointer(pointerType) ||
            inEditable(target) ||
            // Text selected here that the rules decline is the browser's to act on.
            range?.intersectsNode(host) === true
          ? null
          : thingAt(element, link, items, ctx);
    if (found === null || element === null) return false;
    if (streamMenu(found, { ...acts, desktopShell: false }).length === 0) return false;
    // A keyboard user has no pointer to hang the menu from: it drops from the link it is
    // about, or hangs where a caret at the selection's end would sit, else from what has focus.
    const selected = content?.selection === true && range !== null ? range : null;
    const keyboardAnchor =
      link !== null && found.linkHref !== undefined
        ? linkAnchor(
            Array.from(link.getClientRects(), toAnchor),
            toAnchor(link.getBoundingClientRect()),
          )
        : selected !== null
          ? selectionEndAnchor(
              Array.from(selected.getClientRects(), toAnchor),
              toAnchor(selected.getBoundingClientRect()),
            )
          : toAnchor(element.getBoundingClientRect());
    const kept: CapturedSelection | null =
      selected !== null ? { text: selectedText, range: selected.cloneRange() } : null;
    setCaptured({
      target: found,
      marked: kept === null ? partsOf(found, element, link) : [],
      selection: kept,
      byKey: pointerType === "",
    });
    // Put back at once, as the Files preview does: the press that asked for the menu, and the
    // panel taking focus, can each collapse the highlight the menu is about to act on.
    if (kept !== null) restoreSelection(kept.range);
    // The word the press selected, or text selected elsewhere, would read as what the menu acts on.
    else if (!picked) selection?.removeAllRanges();
    openedOn.current = { at: element, top: element.getBoundingClientRect().top };
    menu.openAt(contextMenuAnchor(gesture, keyboardAnchor));
    return true;
  };

  const hostProps: StreamSelectionMenu["hostProps"] = {
    onPointerDown: (e) => {
      lastPointer.current = e.pointerType;
      selectedBefore.current = selectedRange()?.cloneRange() ?? null;
    },
    // The press takes the focus from nobody, as on a kit `ContextMenuTrigger`: with the message
    // box focused, a person types on once the menu has closed.
    onMouseDown: (e) => {
      const secondary =
        e.button === 2 || (e.button === 0 && e.ctrlKey && currentPlatform() === "mac");
      if (secondary && e.target instanceof Node && !inEditable(e.target)) e.preventDefault();
    },
    onContextMenu: (e) => {
      const named = (e.nativeEvent as MouseEvent & { pointerType?: unknown }).pointerType;
      const pointerType = typeof named === "string" && named !== "" ? named : lastPointer.current;
      if (openMenu(e.target, e, pointerType)) e.preventDefault();
    },
    onKeyDown: (e) => {
      if (!isContextMenuKey(e)) return;
      // No pointer: the anchoring rule reads (0, 0) with no button as the keyboard asking.
      if (openMenu(e.target, { button: 0, ctrlKey: false, clientX: 0, clientY: 0 }, ""))
        e.preventDefault();
    },
  };

  const done = (selection: CapturedSelection | null) => {
    menu.close();
    // Scheduled after the composer's own focus frame (addReference schedules that one first),
    // so the highlight comes back after the focus that cleared it.
    if (selection !== null) restoreSelection(selection.range);
  };

  const virtualAnchor = useMemo(() => {
    if (anchor === null) return null;
    const width = Math.max(0, anchor.right - anchor.left);
    const height = Math.max(0, anchor.bottom - anchor.top);
    const rect = new DOMRect(anchor.left, anchor.top, width, height);
    return { getBoundingClientRect: () => rect };
  }, [anchor]);

  const panel = (
    <DropdownMenu
      open={menu.open && captured !== null}
      onOpenChange={(open) => {
        if (!open) menu.close();
      }}
    >
      <DropdownMenuContent
        anchor={virtualAnchor}
        fromKey={captured?.byKey}
        className={cn(ROW_MENU_WIDTH, "max-w-[calc(100vw-2rem)]")}
      >
        {captured !== null && (
          <StreamMenuRows
            target={captured.target}
            acts={acts}
            onDone={() => done(captured.selection)}
          />
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return { open: menu.open && captured !== null, hostRef, hostProps, panel };
}
