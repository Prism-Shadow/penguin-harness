/**
 * The App Center's tiles: the kit's launcher tile (the `dock-start-page` block) — an icon on a card
 * square and the name under it in at most two lines. The whole title and the Agent that owns the
 * app are the tile's accessible name; no hover hint repeats the title. A hint (a kit Tooltip) says
 * only what the tile does not show: why a building tile does not open, what a failed tile's mark
 * means, and what waits on its page.
 * - A name breaks at spaces and punctuation first; a phrase too wide for the line breaks between
 *   two of its words, never one character into a word (`PhraseText`).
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
 *   so in its accessible name; a click brings its window back, even while it builds. A folder
 *   holding one has the mark too, and says how many.
 * - A folder tile shows the first four of its apps' icons in a 2×2 square; it opens the folder in
 *   a kit Popover anchored to it, whose open state is the page's (`?folder=`).
 * - What a drag would do is marked here: a line in the gap beside the tile, or a ring around the
 *   icon it would go into. Neither moves anything. The tile's `data-drop` names the mark it wears.
 * - Every tile is a kit ContextMenu trigger: right-click, Shift+F10 or the ContextMenu key, or a
 *   long press on touch. A long press that opened the menu does not also open the tile.
 *
 * Every icon is a tinted Lucide drawing on the kit's app tile (`EntityIcon`: a rounded square, no
 * border), one family across the grid: a system app's is chosen for what it is, an app's is the
 * Lucide id its manifest names, and an app that names none (or an image file, the earlier form,
 * which no tile draws) gets the kit's default drawing for its id. An app that declares a colour
 * icon (`appCenter.colorIcon`, an image the server serves under a sandboxing policy, never markup
 * put into the page) has it fill the same tile, loaded lazily over the tinted tile it reserves;
 * one that fails to load gives way to the Lucide drawing. No tile draws a character of the app's
 * name.
 * - What a tile has to say about its app sits in one puck on the icon's top-right corner: the
 *   warning mark of a failed load, else the turning mark of a build, else the update dot. The
 *   Agent that owns the app, shown only where two Agents have an app of one id, is a small Agent
 *   avatar on the bottom-right corner.
 */
import {
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  AgentAvatar,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  EntityIcon,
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
import { TriangleAlertIcon } from "lucide-react";
import { S, useSystemApps } from "@prismshadow/penguin-web/internal";

import type { GridApp, GridFolder, LocatedShortcut, Side } from "./arrangement";
import { PhraseText } from "./phrase-text";
import { systemAppIcon } from "./system-app-icon";
import { usePresence, useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";

/** Edge of a tile's icon, in px. */
export const ICON_PX = 48;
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

/**
 * The app's icon on the kit's app tile, the one kind of icon a tile draws: a tinted Lucide
 * drawing. `size` is the tile's edge, so a folder's previews and a dialog's rows are the same
 * drawing small.
 *
 * - A system app: the Lucide drawing and tint chosen for what it is (system-app-icon.ts).
 * - An app that declares a colour icon (`appCenter.colorIcon`): that image filling the tile,
 *   before anything below; while it loads the tile stands tinted, and one that fails to load
 *   gives way to what the app would draw without it.
 * - An app whose manifest names a Lucide id (`appCenter.icon`, with `iconHue`): that drawing,
 *   loaded on demand; an id Lucide does not have draws the default.
 * - Any other app, an image path from the earlier manifest form included: the kit's default
 *   drawing and tint for its id.
 */
export function TileIcon({
  shortcut,
  owner,
  size = ICON_PX,
}: {
  shortcut: Pick<LocatedShortcut, "workbenchId" | "system"> & {
    lucide?: LocatedShortcut["lucide"] | undefined;
    colorIcon?: LocatedShortcut["colorIcon"] | undefined;
  };
  /** Accepted for the callers that still pass it; the icon never draws the name. */
  title?: string;
  size?: number;
  owner?: TileOwner | undefined;
}) {
  const systemApps = useSystemApps();
  const box = { width: size, height: size };
  const seed = shortcut.workbenchId;
  let body: ReactNode;
  if (shortcut.system !== undefined) {
    const name = systemApps.find((app) => app.key === shortcut.workbenchId)?.icon;
    const chosen = systemAppIcon(shortcut.workbenchId, name);
    body =
      chosen === null ? (
        <EntityIcon seed={seed} style={box} />
      ) : (
        <EntityIcon icon={chosen.icon} tone={chosen.tone} style={box} />
      );
  } else if (shortcut.lucide !== undefined) {
    const { name, hue } = shortcut.lucide;
    body = (
      <EntityIcon
        seed={seed}
        icon={name}
        {...(hue !== undefined ? { tone: hue } : {})}
        style={box}
      />
    );
  } else {
    body = <EntityIcon seed={seed} style={box} />;
  }
  if (shortcut.system === undefined && shortcut.colorIcon !== undefined)
    body = <ColorIcon url={shortcut.colorIcon.url} seed={seed} box={box} fallback={body} />;
  if (!owner) return body;
  return (
    <span className="relative block" style={box}>
      {body}
      <span
        data-workbench-owner={owner.id}
        className="pointer-events-none absolute -right-1 -bottom-1 flex rounded-md ring-2 ring-background"
      >
        <AgentAvatar id={owner.id} src={owner.src} size={Math.max(10, Math.round(size * 0.4))} />
      </span>
    </span>
  );
}

/**
 * An app's declared colour icon filling its tile: the tile (tinted by the app's id) is there at
 * once, the image is fetched lazily and decoded off the main thread, and an image that fails to
 * load gives way to `fallback`. The URL carries the image's revision, so a new revision is a new
 * request, and one that failed before is tried again.
 */
function ColorIcon({
  url,
  seed,
  box,
  fallback,
}: {
  url: string;
  seed: string;
  box: CSSProperties;
  fallback: ReactNode;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === url) return fallback;
  return (
    <EntityIcon seed={seed} style={box} data-color-icon="">
      <img
        src={url}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        className="size-full object-cover"
        onError={() => setFailed(url)}
      />
    </EntityIcon>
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

/**
 * The one mark on an icon's top-right corner: a puck on the page's fill holding what the tile has
 * to say. A failed load outranks a build, and a build the update dot (the sidebar's dot). It fades
 * in and out, and one mark gives way to the next with a fade (DESIGN.md §Motion, presence).
 */
type TileBadgeKind = "failed" | "building" | "update";

function TileBadge({ kind }: { kind: TileBadgeKind | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef<TileBadgeKind>(kind ?? "update");
  if (kind !== null) last.current = kind;
  const shown = last.current;
  const mounted = usePresence(ref, kind !== null);
  useSwapFade(ref, shown);
  if (!mounted) return null;
  return (
    <span
      ref={ref}
      aria-hidden
      data-tile-badge={shown}
      className="pointer-events-none absolute -top-1.5 -right-1.5 flex size-4.5 items-center justify-center rounded-full bg-background [&_svg]:size-3.5"
    >
      {shown === "failed" ? (
        <TriangleAlertIcon className="text-warning" />
      ) : shown === "building" ? (
        <StatusIcon status="running" />
      ) : (
        <span data-update-dot className="size-2.5 rounded-full bg-info" />
      )}
    </span>
  );
}

/** A small mark under the icon while the app (or one in the folder) runs behind the grid. */
function RunningMark({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-1 rounded-full transition-colors duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
        on ? "bg-muted-foreground" : "bg-transparent",
      )}
    />
  );
}

/** A tile's hint or name with the sentence of what waits on its page, when something does. */
function withNote(text: string, note: string | null): string {
  return note === null ? text : S.todo.joined([text, note]);
}

export const appTriggerId = (id: string) => `app-center-app-${id}`;

/** The launcher tile's button: icon over a two-line name. */
export const TILE =
  "flex w-full flex-col items-center gap-1.5 rounded-lg px-1 pt-2 pb-1 text-center outline-none transition-[color,background-color,opacity] duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) select-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";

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
  /** What is waiting on the app's page (a system app's trail), for its dot; null for none. */
  note?: string | null;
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
  // a failed tile's mark means, and what waits on its page (the dot). The title is on the tile;
  // its Agent and its state are in the accessible name, so a ready or running tile has no hint.
  const stateTip =
    system || running
      ? null
      : building
        ? S.appCenter.buildingTip(title, owner)
        : failed
          ? S.appCenter.failedTip(title, owner)
          : null;
  const tip = stateTip === null ? note : withNote(stateTip, note);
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
            data-app={copy ? undefined : app.id}
            data-app-copy={copy ? app.id : undefined}
            data-build={shortcut.build}
            data-drop={mark ?? undefined}
            data-in-folder={inFolder || undefined}
            {...drag}
          />
        }
      >
        {(mark === "before" || mark === "after") && <DropLine side={mark} />}
        <Tooltip disabled={guard.menuOpen || tip === null}>
          <TooltipTrigger
            render={
              // kit-native: a launcher tile is a plain button, as the kit's dock-start-page block draws it
              <button
                type="button"
                id={copy ? undefined : appTriggerId(app.id)}
                aria-label={name}
                aria-disabled={closed || undefined}
                {...guard.pressProps}
                onClick={() => {
                  if (guard.pressedForMenu()) return;
                  if (!closed) onOpen();
                }}
                className={cn(TILE, closed && "cursor-default", lifted && "opacity-40")}
              />
            }
          >
            <span
              className={cn(
                // The drop target's ring rests transparent, so it fades in and out.
                "relative rounded-[22%] outline-2 outline-offset-4 outline-transparent transition-[outline-color] duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
                mark === "into" && "outline-ring",
              )}
            >
              {/* A failed or unavailable app dims its icon only: the tile stays pressable, so
                  its name keeps full ink (the warning mark says what is wrong). */}
              <span
                className={cn(
                  "block transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
                  building && "opacity-50",
                  (failed || shortcut.unavailable) && "opacity-60",
                )}
              >
                <TileIcon shortcut={shortcut} owner={tileOwner} />
              </span>
              <TileBadge
                kind={failed ? "failed" : building ? "building" : note !== null ? "update" : null}
              />
            </span>
            <span className="line-clamp-2 w-full text-sm leading-snug break-keep break-words">
              <PhraseText text={title} />
            </span>
            {showMachine && shortcut.machineLabel && (
              <span className="max-w-full truncate text-xs text-muted-foreground">
                {shortcut.machineLabel}
              </span>
            )}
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
  notes = [],
  panel,
  renderPanel,
}: {
  folder: GridFolder;
  ownerOf?: (app: GridApp) => TileOwner | undefined;
  /** The folder is open: its Popover shows. */
  expanded: boolean;
  /** Opens or closes the folder (a press on the tile, Esc, a press outside). */
  onExpandedChange: (open: boolean) => void;
  /** What is waiting on the pages of the apps inside, in their order, for the folder's dot. */
  notes?: readonly string[];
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
          {/* The name and the previews are on the tile, the count and what runs in the accessible
              name: the hint only says what waits inside (the dot), when something does. */}
          <Tooltip disabled={guard.menuOpen || notes.length === 0}>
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
                    "grid grid-cols-2 content-start gap-1 rounded-[22%] border border-border p-1.5 outline-2 outline-offset-4 outline-transparent transition-[outline-color] duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
                    mark === "into" && "outline-ring",
                  )}
                  style={{ width: ICON_PX, height: ICON_PX }}
                >
                  {folder.apps.slice(0, 4).map((app) => (
                    <span key={app.id} className="flex">
                      <TileIcon shortcut={app.shortcut} size={MINI_PX} owner={ownerOf?.(app)} />
                    </span>
                  ))}
                </span>
                <TileBadge kind={notes.length > 0 ? "update" : null} />
              </span>
              <span className="line-clamp-2 w-full text-sm leading-snug break-keep break-words">
                <PhraseText text={folder.name} />
              </span>
              <RunningMark on={running > 0} />
            </TooltipTrigger>
            {notes.length > 0 && (
              <TooltipContent className="max-w-64">{S.todo.joined(notes)}</TooltipContent>
            )}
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
