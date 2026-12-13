/**
 * The App Center's tiles: the kit's launcher tile (the `dock-start-page` block) — an icon on a card
 * square and the name under it in at most two lines. The whole title and the Agent that owns the
 * app are the tile's hint (a kit Tooltip) and its accessible name.
 *
 * - An app tile opens the app. While the app builds, its icon is dimmed under a spinner and it does
 *   not open (its menu's open rows are disabled too); it turns live by itself when the build ends.
 *   An app whose last load failed wears a warning mark: it still opens, and its menu shows the
 *   error. A system app's tile is always ready; its hint says it is a system app instead of naming
 *   an Agent.
 * - A system app with something waiting on its page wears the update dot on its icon's corner, and
 *   its hint and accessible name add that trail's sentence (lib/system-app-notes.ts). A folder
 *   holding such an app wears the dot too, with the sentences of the apps inside.
 * - An app running behind the grid (its window minimized) has a small mark under its icon, and says
 *   so in its name and hint; a click brings its window back, even while it builds. A folder
 *   holding one has the mark too, and says how many.
 * - A folder tile shows the first four of its apps' icons in a 2×2 square; it opens the folder in
 *   a kit Popover anchored to it, whose open state is the page's (`?folder=`).
 * - What a drag would do is marked here: a line in the gap beside the tile, or a ring around the
 *   icon it would go into. Neither moves anything. The tile's `data-drop` names the mark it wears.
 * - Every tile is a kit ContextMenu trigger: right-click, Shift+F10 or the ContextMenu key, or a
 *   long press on touch. A long press that opened the menu does not also open the tile.
 *
 * Icons are images from the URL the server serves them at under a sandboxing policy, never markup
 * put into the page; one that fails to load falls back to the letter tile. A system app draws its
 * page's destination icon (the sidebar's Kubai drawing).
 */
import {
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type { AppCenterShortcut } from "@prismshadow/penguin-library-workbench";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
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
import { avatarInitial } from "@prismshadow/penguin-ui";
import { TriangleAlertIcon } from "lucide-react";
import { DestinationIcon, S, useSystemApps } from "@prismshadow/penguin-web/internal";
import { skillTileColor } from "@prismshadow/penguin-library-agent/web/skills";

import type { GridApp, GridFolder, LocatedShortcut, Side } from "./arrangement";

/** Edge of a tile's icon, in px. */
const ICON_PX = 48;
/** A folder's square holds up to four icons, two by two. */
const MINI_PX = 16;

/** What a drop over this tile would do, for its mark. */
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

/** The app's own image: an `<img>`, or a mask in the text colour for a monochrome SVG. */
function AppImage({
  icon,
  size,
  fallback,
}: {
  icon: { url: string; tint: boolean } | null | undefined;
  size: number;
  fallback: ReactNode;
}) {
  // Keyed by URL: a new icon (a new revision) is tried afresh.
  const [failed, setFailed] = useState<string | null>(null);
  if (icon == null || failed === icon.url) return <>{fallback}</>;
  if (!icon.tint)
    return (
      <img
        src={icon.url}
        alt=""
        aria-hidden
        width={size}
        height={size}
        draggable={false}
        decoding="async"
        onError={() => setFailed(icon.url)}
        className="block size-full object-contain"
      />
    );
  const mask = `url("${icon.url.replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}")`;
  return (
    <span
      aria-hidden
      className="block size-full bg-current mask-contain mask-center mask-no-repeat"
      style={{ maskImage: mask, WebkitMaskImage: mask }}
    />
  );
}

/**
 * The app's icon on the launcher square: its own image, else a square in the id's colour with the
 * title's first letter; a system app draws its page's destination icon. `size` is the square's
 * edge, so a folder's previews are the same drawing small.
 */
export function TileIcon({
  shortcut,
  owner,
  title,
  size = ICON_PX,
}: {
  shortcut: Pick<LocatedShortcut, "workbenchId" | "icon" | "system">;
  title: string;
  size?: number;
  owner?: TileOwner | undefined;
}) {
  const systemApps = useSystemApps();
  const large = size >= ICON_PX;
  const square = cn(
    "flex shrink-0 items-center justify-center overflow-hidden border border-border bg-card",
    large ? "rounded-xl" : "rounded-sm",
  );
  let body: ReactNode;
  if (shortcut.system !== undefined) {
    const name = systemApps.find((app) => app.key === shortcut.workbenchId)?.icon;
    body = (
      <span aria-hidden className={square} style={{ width: size, height: size }}>
        <DestinationIcon name={name} box={Math.round(size * 0.55)} />
      </span>
    );
  } else {
    const letter = (
      <span
        aria-hidden
        className={cn(
          "flex size-full items-center justify-center font-semibold",
          large ? "text-xl" : "text-xs",
          skillTileColor(shortcut.workbenchId),
        )}
      >
        {[...title][0]?.toUpperCase() ?? "?"}
      </span>
    );
    body = (
      <span aria-hidden className={square} style={{ width: size, height: size }}>
        <AppImage icon={shortcut.icon ?? null} size={size} fallback={letter} />
      </span>
    );
  }
  if (!owner) return body;
  return (
    <span className="relative block" style={{ width: size, height: size }}>
      {body}
      <Avatar
        aria-hidden
        data-workbench-owner={owner.id}
        size="sm"
        className={cn(
          "pointer-events-none absolute -top-1 -left-1 ring-2 ring-background",
          large ? "size-5" : "size-2.5",
        )}
      >
        {owner.src !== undefined && <AvatarImage src={owner.src} alt="" />}
        <AvatarFallback className="text-xs">{avatarInitial(owner.id)}</AvatarFallback>
      </Avatar>
    </span>
  );
}

/** The line in the gap beside a tile, where the dragged one would land. */
function DropLine({ side }: { side: Side }) {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-y-2 w-0.5 rounded-full bg-primary",
        side === "before" ? "-left-1" : "-right-1",
      )}
    />
  );
}

/** The update dot on an icon's top-right corner (the sidebar's dot). */
function TileDot() {
  return (
    <span
      aria-hidden
      data-update-dot
      className="absolute -top-1 -right-1 size-2.5 rounded-full bg-info ring-2 ring-background"
    />
  );
}

/** A small mark under the icon while the app (or one in the folder) runs behind the grid. */
function RunningMark({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn("size-1 rounded-full", on ? "bg-muted-foreground" : "bg-transparent")}
    />
  );
}

/** A tile's hint or name with the sentence of what waits on its page, when something does. */
function withNote(text: string, note: string | null): string {
  return note === null ? text : S.todo.joined([text, note]);
}

export const appTriggerId = (id: string) => `app-center-app-${id}`;

/** The launcher tile's button: icon over a two-line name. */
const TILE =
  "flex w-full flex-col items-center gap-1.5 rounded-lg px-1 pt-2 pb-1 text-center outline-none transition-colors select-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";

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
  return {
    menuOpen,
    onOpenChange: (open: boolean) => {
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
  owner: tileOwner,
  title,
  drag,
  mark,
  lifted,
  running,
  menuItems,
  onOpen,
  note = null,
}: {
  app: GridApp;
  owner?: TileOwner | undefined;
  /** In an open folder. */
  inFolder: boolean;
  /** The title in the reader's language. */
  title: string;
  /** What is waiting on the app's page (a system app's trail), for its dot; null for none. */
  note?: string | null;
  drag: TileDragProps;
  mark: TileMark;
  /** This tile is the one being dragged. */
  lifted: boolean;
  /** The app is running, its window minimized: a click brings that window back. */
  running: boolean;
  /** The tile's context-menu rows. */
  menuItems: ReactNode;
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
  const tip = withNote(
    system
      ? running
        ? S.appCenter.systemRunningTip(title)
        : S.appCenter.systemTileName(title, null)
      : running
        ? S.appCenter.runningTip(title, owner)
        : building
          ? S.appCenter.buildingTip(title, owner)
          : failed
            ? S.appCenter.failedTip(title, owner)
            : S.appCenter.tileTip(title, owner),
    note,
  );
  const name = withNote(
    system ? S.appCenter.systemTileName(title, state) : S.appCenter.tileName(title, owner, state),
    note,
  );
  const guard = useMenuGuard();
  return (
    <ContextMenu onOpenChange={guard.onOpenChange}>
      <ContextMenuTrigger
        render={
          <li
            className="relative min-w-0"
            data-app={app.id}
            data-build={shortcut.build}
            data-drop={mark ?? undefined}
            data-in-folder={inFolder || undefined}
            {...drag}
          />
        }
      >
        {(mark === "before" || mark === "after") && <DropLine side={mark} />}
        <Tooltip disabled={guard.menuOpen}>
          <TooltipTrigger
            render={
              // kit-native: a launcher tile is a plain button, as the kit's dock-start-page block draws it
              <button
                type="button"
                id={appTriggerId(app.id)}
                aria-label={name}
                aria-disabled={closed || undefined}
                {...guard.pressProps}
                onClick={() => {
                  if (guard.pressedForMenu()) return;
                  if (!closed) onOpen();
                }}
                className={cn(
                  TILE,
                  closed && "cursor-default",
                  lifted && "opacity-40",
                )}
              />
            }
          >
            <span
              className={cn(
                "relative rounded-xl",
                mark === "into" && "outline-2 outline-offset-4 outline-ring",
              )}
            >
              {/* A failed or unavailable app dims its icon only: the tile stays pressable, so
                  its name keeps full ink (the warning mark says what is wrong). */}
              <span
                className={cn(
                  "block",
                  building && "opacity-50",
                  (failed || shortcut.unavailable) && "opacity-60",
                )}
              >
                <TileIcon shortcut={shortcut} title={title} owner={tileOwner} />
              </span>
              {/* Building: a turning mark on the tile's corner, apart from the dimmed icon, as
                  the failed mark sits on the opposite one. */}
              {building && (
                <span className="pointer-events-none absolute -right-1.5 -bottom-1.5 flex rounded-full bg-background p-px shadow-sm">
                  <StatusIcon status="running" />
                </span>
              )}
              {failed && (
                <span
                  aria-hidden
                  className="absolute -top-1.5 -left-1.5 flex rounded-full bg-background text-warning [&_svg]:size-4"
                >
                  <TriangleAlertIcon />
                </span>
              )}
              {note !== null && <TileDot />}
            </span>
            <span className="line-clamp-2 w-full text-sm leading-snug break-words">{title}</span>
            {shortcut.machineLabel && (
              <span className="max-w-full truncate text-xs text-muted-foreground">
                {shortcut.machineLabel}
              </span>
            )}
            <RunningMark on={running} />
          </TooltipTrigger>
          <TooltipContent className="max-w-64">{tip}</TooltipContent>
        </Tooltip>
      </ContextMenuTrigger>
      <ContextMenuContent aria-label={title} className="w-60">
        {menuItems}
      </ContextMenuContent>
    </ContextMenu>
  );
}

export const folderTriggerId = (id: string) => `app-center-trigger-${id}`;
export const folderPanelId = (id: string) => `app-center-folder-${id}`;

export function FolderTile({
  folder,
  expanded,
  onExpandedChange,
  titleOf,
  ownerOf,
  drag,
  mark,
  lifted,
  running,
  menuItems,
  notes = [],
  panel,
}: {
  folder: GridFolder;
  ownerOf?: (app: GridApp) => TileOwner | undefined;
  /** The folder is open: its Popover shows. */
  expanded: boolean;
  /** Opens or closes the folder (a press on the tile, Esc, a press outside). */
  onExpandedChange: (open: boolean) => void;
  /** An app's title in the reader's language. */
  titleOf: (shortcut: AppCenterShortcut) => string;
  /** What is waiting on the pages of the apps inside, in their order, for the folder's dot. */
  notes?: readonly string[];
  drag: TileDragProps;
  mark: TileMark;
  lifted: boolean;
  /** How many of its apps are running, their windows minimized. */
  running: number;
  menuItems: ReactNode;
  /** The open folder's body: its apps' tiles (folder-panel.tsx). */
  panel: ReactNode;
}) {
  const count = folder.apps.length;
  const guard = useMenuGuard();
  /** A press on another folder is switching to it: this one closes by the page, not by itself. */
  const switching = useRef(false);
  return (
    <ContextMenu onOpenChange={guard.onOpenChange}>
      <ContextMenuTrigger
        render={
          <li
            className="relative min-w-0"
            data-folder={folder.id}
            data-drop={mark ?? undefined}
            {...drag}
          />
        }
      >
        {(mark === "before" || mark === "after") && <DropLine side={mark} />}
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
          <Tooltip disabled={guard.menuOpen}>
            <TooltipTrigger
              render={
                <PopoverTrigger
                  render={
                    // kit-native: a launcher tile is a plain button, as the kit's dock-start-page block draws it
                    <button
                      type="button"
                      id={folderTriggerId(folder.id)}
                      aria-label={S.todo.joined([
                        S.appCenter.folderName(folder.name, count, running),
                        ...notes,
                      ])}
                      className={cn(TILE, lifted && "opacity-40")}
                      {...guard.pressProps}
                    />
                  }
                />
              }
            >
              <span className="relative">
                <span
                  className={cn(
                    "grid grid-cols-2 content-start gap-1 rounded-xl border border-border bg-muted p-1.5",
                    mark === "into" && "outline-2 outline-offset-4 outline-ring",
                  )}
                  style={{ width: ICON_PX, height: ICON_PX }}
                >
                  {folder.apps.slice(0, 4).map((app) => (
                    <span key={app.id} className="flex">
                      <TileIcon
                        shortcut={app.shortcut}
                        title={titleOf(app.shortcut)}
                        size={MINI_PX}
                        owner={ownerOf?.(app)}
                      />
                    </span>
                  ))}
                </span>
                {notes.length > 0 && <TileDot />}
              </span>
              <span className="line-clamp-2 w-full text-sm leading-snug break-words">
                {folder.name}
              </span>
              <RunningMark on={running > 0} />
            </TooltipTrigger>
            <TooltipContent className="max-w-64">
              {S.todo.joined([S.appCenter.folderTip(folder.name, count, running), ...notes])}
            </TooltipContent>
          </Tooltip>
          <PopoverContent id={folderPanelId(folder.id)} className="w-80 max-w-[calc(100vw-2rem)] p-2">
            <PopoverHeader className="px-2 pt-1">
              <PopoverTitle>{folder.name}</PopoverTitle>
            </PopoverHeader>
            {panel}
          </PopoverContent>
        </Popover>
      </ContextMenuTrigger>
      <ContextMenuContent aria-label={folder.name} className="w-60">
        {menuItems}
      </ContextMenuContent>
    </ContextMenu>
  );
}
