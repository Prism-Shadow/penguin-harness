/**
 * The App Center's cards: the kit's destination card (`DestinationCard`), as a phone's app library
 * draws its places — the app's name at the top-left and its full-colour icon (the kit's `AppIcon`,
 * upstream main's crafted drawings) at the bottom-left, on a soft raised fill, nothing else. The
 * whole title and the Agent that owns the app are the card's accessible name; no hover hint
 * repeats the title. A hint (a kit Tooltip) says only what the card does not show: why a building
 * card does not open, what a failed card's mark means, and what waits on its page.
 * - A name breaks at spaces and punctuation first; a phrase too wide for the line breaks between
 *   two of its words, never one character into a word (`PhraseText`).
 *
 * - An app card opens the app. While the app builds, its icon is dimmed and the turning mark sits
 *   in the card's corner, and it does not open (its menu's open rows are disabled too); it turns
 *   live by itself when the build ends. An app whose last load failed wears a warning mark there:
 *   it still opens, and its menu shows the error. A system app's card is always ready; its hint
 *   says it is a system app instead of naming an Agent.
 * - A system app with something waiting on its page says how many in the card's corner, and its
 *   hint and accessible name add that trail's sentence (lib/system-app-notes.ts). A folder holding
 *   such apps says how many wait in all of them, with their sentences.
 * - An app running behind the grid (its window minimized) has a window in the card's bottom
 *   corner, and says so in its accessible name; a click brings its window back, even while it
 *   builds. A folder holding one has the mark too, and says how many.
 * - A folder card shows the first four of its apps' icons in a row; it opens the folder in a kit
 *   Popover anchored to it, whose open state is the page's (`?folder=`).
 * - What a drag would do is marked by the kit's destination item (`data-drop`): a line in the gap
 *   beside the card, or a ring around the card it would go into. Neither moves anything.
 * - Every card is a kit ContextMenu trigger: right-click, Shift+F10 or the ContextMenu key, or a
 *   long press on touch. A long press that opened the menu does not also open the card.
 *
 * Which icon an entry wears is app-icon-of.tsx's: our apps' and plugins' crafted drawings by app
 * id; a third party's colour icon, its manifest's Lucide icon or its monochrome SVG as a white mark
 * on a saturated tile; else the default app icon. No card draws a character of the app's name.
 * The Agent that owns the app, shown only where two Agents have an app of one id, is a small Agent
 * avatar on the icon's bottom-right corner.
 */
import {
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  AgentAvatar,
  AppIcon,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  DestinationCard,
  DestinationCardBadge,
  DestinationCardIcon,
  DestinationCardTitle,
  DestinationItem,
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  StatusIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { AppWindowIcon, TriangleAlertIcon } from "lucide-react";
import { CornerCount, S, useSystemApps, type NavNote } from "@prismshadow/penguin-web/internal";

import type { GridApp, GridFolder, LocatedShortcut, Side } from "./arrangement";
import { PhraseText } from "./phrase-text";
import {
  appIdOf,
  imageMark,
  lucideMark,
  manifestHueOf,
  markHueOf,
  systemGlyphOf,
} from "./app-icon-of";
import { usePresence, useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";

/** Edge of a card's icon, in px: small on the card, with room around it. */
export const ICON_PX = 40;
/** A folder card shows up to four of its apps' icons in a row, this size each. */
const MINI_PX = 24;

/**
 * The columns of the cards inside a folder's panel (an arranged folder's, the remote machines'):
 * `--cols` of them, at most 9rem each, and `--cols-sm` (two) on a phone, where three would squeeze a name onto
 * the card's edge; the panel takes its width from them.
 */
export const PANEL_COLUMNS =
  "grid-cols-[repeat(var(--cols,3),minmax(0,--spacing(36)))] max-sm:grid-cols-[repeat(var(--cols-sm,2),minmax(0,--spacing(36)))]";

/** What a drop over this card would do, for its mark. */
export type TileMark = Side | "into" | null;

export interface TileDragProps {
  draggable: true;
  onDragStart: (e: ReactDragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onDragOver: (e: ReactDragEvent<HTMLElement>) => void;
  onDrop: (e: ReactDragEvent<HTMLElement>) => void;
}

interface TileOwner {
  id: string;
  src: string | undefined;
}

/** What an entry's icon is drawn from: the fields of a shortcut (or a sidebar row read from one). */
export type TileIconSource = Pick<LocatedShortcut, "workbenchId" | "system"> & {
  plugin?: LocatedShortcut["plugin"] | undefined;
  lucide?: LocatedShortcut["lucide"] | undefined;
  icon?: LocatedShortcut["icon"] | undefined;
  colorIcon?: LocatedShortcut["colorIcon"] | undefined;
};

/**
 * An entry's icon (the kit's `AppIcon`), the one icon every App Center surface draws for an app:
 * the cards, a folder's previews, the new-folder dialog's rows, the sidebar's app rows. `size` is
 * the tile's edge; `shape` "disc" is the round form a row may wear.
 */
export function TileIcon({
  shortcut,
  owner,
  size = ICON_PX,
  shape,
}: {
  shortcut: TileIconSource;
  /** Accepted for the callers that still pass it; the icon never draws the name. */
  title?: string;
  size?: number;
  shape?: "tile" | "disc";
  owner?: TileOwner | undefined;
}) {
  const systemApps = useSystemApps();
  const app = appIdOf(shortcut);
  const system =
    shortcut.system === undefined
      ? null
      : systemGlyphOf(systemApps.find((entry) => entry.key === shortcut.workbenchId)?.icon);
  // A third party's mark: its manifest's Lucide icon, else its monochrome SVG, else (a system
  // page a server module contributes) its registry glyph.
  const mark =
    shortcut.lucide !== undefined
      ? lucideMark(shortcut.lucide.name)
      : shortcut.icon?.tint
        ? imageMark(shortcut.icon.url)
        : (system ?? undefined);
  const hue =
    shortcut.lucide?.hue !== undefined ? manifestHueOf(shortcut.lucide.hue) : markHueOf(app);
  // Only a system app, a session tool or a plugin's workbench can wear one of our drawings: a
  // workbench an Agent wrote named `terminal` is still its own app.
  const ours = shortcut.system !== undefined || shortcut.plugin !== undefined;
  const icon = (
    <AppIcon
      {...(ours && { app })}
      size={size}
      {...(shape !== undefined && { shape })}
      {...(shortcut.system === undefined &&
        shortcut.colorIcon !== undefined && { image: shortcut.colorIcon.url })}
      {...(mark !== undefined && { mark, hue })}
    />
  );
  if (!owner) return icon;
  return (
    <span className="relative block" style={{ width: size, height: size }}>
      {icon}
      <span
        data-workbench-owner={owner.id}
        className="pointer-events-none absolute -right-1 -bottom-1 flex rounded-md ring-2 ring-muted"
      >
        <AgentAvatar id={owner.id} src={owner.src} size={Math.max(10, Math.round(size * 0.4))} />
      </span>
    </span>
  );
}

/**
 * The one mark in a card's top-end corner (the kit's `DestinationCardBadge`): what the card has to
 * say. A failed load outranks a build, and a build the count of what waits. It fades in
 * and out, and one mark gives way to the next with a fade (DESIGN.md §Motion, presence).
 */
type TileBadgeKind = "failed" | "building" | "update";

function TileBadge({ kind, count = 0 }: { kind: TileBadgeKind | null; count?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef({ kind: kind ?? "update", count });
  if (kind !== null) last.current = { kind, count };
  const { kind: shown, count: shownCount } = last.current;
  const mounted = usePresence(ref, kind !== null);
  useSwapFade(ref, shown);
  if (!mounted) return null;
  return (
    <span
      ref={ref}
      aria-hidden
      data-tile-badge={shown}
      className="pointer-events-none relative flex size-4 items-center justify-center [&_svg]:size-4"
    >
      {shown === "failed" ? (
        <TriangleAlertIcon className="text-warning" />
      ) : shown === "building" ? (
        <StatusIcon status="running" />
      ) : (
        <CornerCount count={shownCount} className="end-0 top-0" />
      )}
    </span>
  );
}

/**
 * A window in the card's bottom-end corner while the app (or one in the folder) runs behind the
 * grid: there is one to bring back.
 */
function RunningMark({ on }: { on: boolean }) {
  return (
    <AppWindowIcon
      aria-hidden
      data-running-mark={on || undefined}
      className={cn(
        "absolute end-3 bottom-3 size-4 text-muted-foreground transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
        on ? "opacity-100" : "opacity-0",
      )}
    />
  );
}

/** A tile's hint or name with the sentence of what waits on its page, when something does. */
function withNote(text: string, note: NavNote | null): string {
  return note === null ? text : S.todo.joined([text, note.text]);
}

export const appTriggerId = (id: string) => `app-center-app-${id}`;

/**
 * A long press that opened the menu must not also open the tile: a menu that opens while a
 * primary press is still down on the tile swallows the click that press ends in. While the menu
 * is open the tile's hint stays shut (`menuOpen` disables its Tooltip): it would sit beside the
 * menu saying what the menu already says, and, focused on the tile, take the first Escape the
 * menu is owed.
 */
function useMenuGuard() {
  const pressing = useRef(false);
  const swallow = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  return {
    menuOpen,
    menuMounted,
    onOpenChange: (open: boolean) => {
      if (open) setMenuMounted(true);
      setMenuOpen(open);
      if (open && pressing.current) swallow.current = true;
    },
    pressProps: {
      onPointerDown: (event: ReactPointerEvent) => {
        swallow.current = false;
        pressing.current = event.button === 0;
      },
      onPointerUp: () => {
        pressing.current = false;
      },
      onPointerCancel: () => {
        pressing.current = false;
      },
    },
    /** True once, for the click that ends a press which opened the menu. */
    pressedForMenu: () => {
      const was = swallow.current;
      swallow.current = false;
      return was;
    },
  };
}

export function AppTile({
  app,
  inFolder,
  showMachine = false,
  owner: tileOwner,
  title,
  drag,
  mark,
  lifted,
  running,
  menuItems,
  renderMenu,
  onOpen,
  note = null,
  copy = false,
}: {
  app: GridApp;
  /**
   * A second tile of an app the grid also shows (the recently used row): it carries no trigger id
   * and names its app in `data-app-copy`, so focus and lookups by the app's key find the grid's.
   */
  copy?: boolean;
  owner?: TileOwner | undefined;
  /** In an open folder. */
  inFolder: boolean;
  /** Names the app's machine under its name: where no section heading does (in a folder). */
  showMachine?: boolean;
  /** The title in the reader's language. */
  title: string;
  /** What is waiting on the app's page (a system app's trail); null for nothing. */
  note?: NavNote | null;
  /** How it drags; none for a tile outside the arrangement (a machine's, a search result). */
  drag?: TileDragProps | undefined;
  mark: TileMark;
  /** This tile is the one being dragged. */
  lifted: boolean;
  /** The app is running, its window minimized: a click brings that window back. */
  running: boolean;
  /** The tile's context-menu rows. */
  menuItems?: ReactNode;
  /** Lazy context-menu builder invoked only once the menu opens. */
  renderMenu?: () => ReactNode;
  onOpen: () => void;
}) {
  const { shortcut } = app;
  const owner = [shortcut.agentName, shortcut.machineLabel].filter(Boolean).join(" · ");
  const building = shortcut.build === "building";
  const failed = shortcut.build === "failed";
  /** An app out of reach never opens; a building one opens only when it has a window to bring back. */
  const closed = shortcut.unavailable === true || (building && !running);
  const state = running
    ? S.appCenter.running
    : building
      ? S.appCenter.building
      : failed
        ? S.appCenter.broken
        : null;
  const system = shortcut.system !== undefined;
  // A hover hint says only what the tile does not show: why a building tile does not open, what
  // a failed tile's mark means, and what waits on its page (the count). The title is on the tile;
  // its Agent and its state are in the accessible name, so a ready or running tile has no hint.
  const stateTip =
    system || running
      ? null
      : building
        ? S.appCenter.buildingTip(title, owner)
        : failed
          ? S.appCenter.failedTip(title, owner)
          : null;
  const tip = stateTip === null ? (note?.text ?? null) : withNote(stateTip, note);
  const name = withNote(
    system ? S.appCenter.systemTileName(title, state) : S.appCenter.tileName(title, owner, state),
    note,
  );
  const guard = useMenuGuard();
  return (
    <ContextMenu onOpenChange={guard.onOpenChange}>
      <ContextMenuTrigger
        render={
          <DestinationItem
            data-app={copy ? undefined : app.id}
            data-app-copy={copy ? app.id : undefined}
            data-build={shortcut.build}
            data-drop={mark ?? undefined}
            data-lifted={lifted || undefined}
            data-in-folder={inFolder || undefined}
            {...drag}
          />
        }
      >
        <Tooltip disabled={guard.menuOpen || tip === null}>
          <TooltipTrigger
            render={
              <DestinationCard
                id={copy ? undefined : appTriggerId(app.id)}
                aria-label={name}
                aria-disabled={closed || undefined}
                {...guard.pressProps}
                onClick={() => {
                  if (guard.pressedForMenu()) return;
                  if (!closed) onOpen();
                }}
                className={cn(closed && "cursor-default")}
              />
            }
          >
            <DestinationCardTitle>
              <PhraseText text={title} />
            </DestinationCardTitle>
            {showMachine && shortcut.machineLabel && (
              <span className="-mt-2 max-w-full truncate text-xs text-muted-foreground">
                {shortcut.machineLabel}
              </span>
            )}
            {/* A failed or unavailable app dims its icon only: the card stays pressable, so its
                name keeps full ink (the warning mark says what is wrong). */}
            <DestinationCardIcon
              className={cn(
                "transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
                building && "opacity-50",
                (failed || shortcut.unavailable) && "opacity-60",
              )}
            >
              <TileIcon shortcut={shortcut} owner={tileOwner} />
            </DestinationCardIcon>
            <DestinationCardBadge>
              <TileBadge
                kind={failed ? "failed" : building ? "building" : note !== null ? "update" : null}
                count={note?.count ?? 0}
              />
            </DestinationCardBadge>
            <RunningMark on={running} />
          </TooltipTrigger>
          {tip !== null && <TooltipContent className="max-w-64">{tip}</TooltipContent>}
        </Tooltip>
      </ContextMenuTrigger>
      {guard.menuMounted && (
        <ContextMenuContent aria-label={title} className="w-60">
          {renderMenu ? renderMenu() : menuItems}
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
}

export const folderTriggerId = (id: string) => `app-center-trigger-${id}`;
export const folderPanelId = (id: string) => `app-center-folder-${id}`;

export function FolderTile({
  folder,
  expanded,
  onExpandedChange,
  ownerOf,
  drag,
  mark,
  lifted,
  running,
  menuItems,
  renderMenu,
  note = null,
  panel,
  renderPanel,
}: {
  folder: GridFolder;
  ownerOf?: (app: GridApp) => TileOwner | undefined;
  /** The folder is open: its Popover shows. */
  expanded: boolean;
  /** Opens or closes the folder (a press on the tile, Esc, a press outside). */
  onExpandedChange: (open: boolean) => void;
  /** What is waiting on the pages of the apps inside, together; null for nothing. */
  note?: NavNote | null;
  drag: TileDragProps;
  mark: TileMark;
  lifted: boolean;
  /** How many of its apps are running, their windows minimized. */
  running: number;
  menuItems?: ReactNode;
  /** Lazy context-menu builder invoked only once the menu opens. */
  renderMenu?: () => ReactNode;
  /** The open folder's body: its apps' tiles (folder-panel.tsx). */
  panel?: ReactNode;
  /** Lazy folder body builder invoked only once the folder opens. */
  renderPanel?: () => ReactNode;
}) {
  const count = folder.apps.length;
  const guard = useMenuGuard();
  const [panelMounted, setPanelMounted] = useState(expanded);
  if (expanded && !panelMounted) setPanelMounted(true);
  /** A press on another folder is switching to it: this one closes by the page, not by itself. */
  const switching = useRef(false);
  return (
    <ContextMenu onOpenChange={guard.onOpenChange}>
      <ContextMenuTrigger
        render={
          <DestinationItem
            data-folder={folder.id}
            data-drop={mark ?? undefined}
            data-lifted={lifted || undefined}
            {...drag}
          />
        }
      >
        <Popover
          open={expanded}
          onOpenChange={(open, details) => {
            if (open && guard.pressedForMenu()) return;
            if (open) switching.current = false;
            // A press on another folder switches folders (that tile's own press opens it in this
            // one's place), so neither it nor the focus leaving on the way closes this one.
            const target = details.event?.target;
            if (
              !open &&
              details.reason === "outside-press" &&
              target instanceof Element &&
              target.closest("[data-folder]") !== null
            )
              switching.current = true;
            if (!open && switching.current) return;
            onExpandedChange(open);
          }}
        >
          {/* The name and the previews are on the card, the count and what runs in the accessible
              name: the hint only says what waits inside (the count), when something does. */}
          <Tooltip disabled={guard.menuOpen || note === null}>
            <TooltipTrigger
              render={
                <PopoverTrigger
                  render={
                    <DestinationCard
                      id={folderTriggerId(folder.id)}
                      aria-label={withNote(
                        S.appCenter.folderName(folder.name, count, running),
                        note,
                      )}
                      {...guard.pressProps}
                    />
                  }
                />
              }
            >
              <DestinationCardTitle>
                <PhraseText text={folder.name} />
              </DestinationCardTitle>
              <DestinationCardIcon className="gap-1">
                {folder.apps.slice(0, 4).map((app) => (
                  <TileIcon
                    key={app.id}
                    shortcut={app.shortcut}
                    size={MINI_PX}
                    owner={ownerOf?.(app)}
                  />
                ))}
              </DestinationCardIcon>
              <DestinationCardBadge>
                <TileBadge kind={note !== null ? "update" : null} count={note?.count ?? 0} />
              </DestinationCardBadge>
              <RunningMark on={running > 0} />
            </TooltipTrigger>
            {note !== null && <TooltipContent className="max-w-64">{note.text}</TooltipContent>}
          </Tooltip>
          {/* Beside the folder (flipping to its other side, and below it when neither side has
              room, as on a phone), centred on it: a panel opened below a first-row folder would
              land on the next section's head. */}
          {panelMounted && (
            <PopoverContent
              id={folderPanelId(folder.id)}
              side="right"
              className="w-auto max-w-[calc(100vw-2rem)] p-2"
            >
              {/* w-0 min-w-full: a long folder name wraps instead of widening the panel past its apps. */}
              <PopoverHeader className="w-0 min-w-full px-2 pt-1">
                <PopoverTitle className="break-words">{folder.name}</PopoverTitle>
              </PopoverHeader>
              {renderPanel ? renderPanel() : panel}
            </PopoverContent>
          )}
        </Popover>
      </ContextMenuTrigger>
      {guard.menuMounted && (
        <ContextMenuContent aria-label={folder.name} className="w-60">
          {renderMenu ? renderMenu() : menuItems}
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
}
