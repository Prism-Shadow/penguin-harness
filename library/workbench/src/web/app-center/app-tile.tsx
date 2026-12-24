/**
 * The App Center's cards: the kit's destination card (`DestinationCard`), as a phone's app library
 * draws its places — the app's name at the top-left and its full-colour icon (the kit's `AppIcon`,
 * our own drawings) at the bottom-left, on the brightest surface, nothing else. The
 * whole title and the Agent that owns the app are the card's accessible name. The card's `hint`
 * says only what the card does not show: why a building card does not open, what a failed card's
 * mark means, what waits on its page. A name too long for its card is the kit's to show whole.
 * - A name breaks at spaces and punctuation first; a phrase too wide for the line breaks between
 *   two of its words, never one character into a word (`PhraseText`).
 *
 * - An app card opens the app. While the app builds, its icon is dimmed and the turning mark sits
 *   in the card's corner, and it does not open (its menu's open rows are disabled too); it turns
 *   live by itself when the build ends. An app whose last load failed wears a warning mark there:
 *   it still opens, and its menu shows the error. A system app's card is always ready; its hint
 *   says it is a system app instead of naming an Agent.
 * - A system app with something waiting on its page wears the update dot in the card's corner, and
 *   its hint and accessible name add that trail's sentence (lib/system-app-notes.ts). A folder
 *   holding such an app wears the dot too, with the sentences of the apps inside.
 * - An app running behind the grid (its window minimized) has a small mark in the card's bottom
 *   corner, and says so in its accessible name; a click brings its window back, even while it
 *   builds. A folder holding one has the mark too, and says how many.
 * - A folder card shows the first four of its apps' icons in a row; it opens the folder in a kit
 *   Popover anchored to it, whose open state is the page's (`?folder=`).
 * - A card is a component of its own that draws again only when what it shows changes, and it sets
 *   up nothing per card: the menu and the drag are the page's, one for every card
 *   (app-center-menu.tsx, tile-drag.ts). They read what a card is off its list item: `data-app`
 *   (`data-app-copy` for a second card of an app the grid has) or `data-folder`, `data-in-folder`
 *   with the folder it is in, and `draggable` for one that belongs to the arrangement.
 *
 * Which icon an entry wears is app-icon-of.tsx's: our apps' and plugins' crafted drawings by app
 * id; a third party's colour icon, its manifest's Lucide icon or its monochrome SVG as a white mark
 * on a saturated tile; else the default app icon. No card draws a character of the app's name.
 * The Agent that owns the app, shown only where two Agents have an app of one id, is a small Agent
 * avatar on the icon's bottom-right corner.
 */
import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import {
  AgentAvatar,
  AppIcon,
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
  Skeleton,
  StatusIcon,
  cn,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import {
  addressIsAhead,
  S,
  useImageMark,
  usePageArrival,
  useSystemApps,
} from "@prismshadow/penguin-web/internal";

import type { GridApp, GridFolder, LocatedShortcut } from "./arrangement";
import { CARD } from "./card-focus";
import { PhraseText } from "./phrase-text";
import { appIdOf, useLucideMark, manifestHueOf, markHueOf, systemGlyphOf } from "./app-icon-of";
import { usePresence, useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";

/** Edge of a card's icon, in px: small on the card, with room around it. */
export const ICON_PX = 40;
/** A folder card shows up to four of its apps' icons in a row, this size each (1.5rem). */
const MINI_PX = 24;

/**
 * The columns of the cards inside a folder's panel (an arranged folder's, the remote machines'):
 * `--cols` of them, at most 9rem each, and `--cols-sm` (two) on a phone, where three would squeeze a name onto
 * the card's edge; the panel takes its width from them.
 */
export const PANEL_COLUMNS =
  "grid-cols-[repeat(var(--cols,3),minmax(0,--spacing(36)))] max-sm:grid-cols-[repeat(var(--cols-sm,2),minmax(0,--spacing(36)))]";

export interface TileOwner {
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
 * the icon's edge.
 */
export function TileIcon({
  shortcut,
  owner,
  size = ICON_PX,
}: {
  shortcut: TileIconSource;
  /** Accepted for the callers that still pass it; the icon never draws the name. */
  title?: string;
  size?: number;
  owner?: TileOwner | undefined;
}) {
  const systemApps = useSystemApps();
  const app = appIdOf(shortcut);
  const image = useImageMark(shortcut.icon?.tint ? shortcut.icon.url : undefined);
  const system =
    shortcut.system === undefined
      ? null
      : systemGlyphOf(systemApps.find((entry) => entry.key === shortcut.workbenchId)?.icon);
  // A third party's mark: its manifest's Lucide icon, else its monochrome SVG, else (a system
  // page a server module contributes) its registry glyph.
  const lucide = useLucideMark(shortcut.lucide?.name);
  const mark = lucide ?? image ?? system ?? undefined;
  const hue =
    shortcut.lucide?.hue !== undefined ? manifestHueOf(shortcut.lucide.hue) : markHueOf(app);
  // Only a system app, a session tool or a plugin's workbench can wear one of our drawings: a
  // workbench an Agent wrote named `terminal` is still its own app.
  const ours = shortcut.system !== undefined || shortcut.plugin !== undefined;
  const icon = (
    <AppIcon
      {...(ours && { app })}
      size={size}
      {...(shortcut.system === undefined &&
        shortcut.colorIcon !== undefined && { image: shortcut.colorIcon.url })}
      {...(mark !== undefined && { mark, hue })}
    />
  );
  if (!owner) return icon;
  return (
    <span className="relative flex w-fit">
      {icon}
      <span
        data-workbench-owner={owner.id}
        className="pointer-events-none absolute -right-1 -bottom-1 flex rounded-md ring-2 ring-(--tile)"
      >
        <AgentAvatar id={owner.id} src={owner.src} size={Math.max(10, Math.round(size * 0.4))} />
      </span>
    </span>
  );
}

/**
 * The one mark in a card's top-end corner (the kit's `DestinationCardBadge`): what the card has to
 * say. A failed load outranks a build, and a build the update dot (the sidebar's dot). It fades in
 * and out, and one mark gives way to the next with a fade (DESIGN.md §Motion, presence).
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
    <DestinationCardBadge
      ref={ref}
      aria-hidden
      data-tile-badge={shown}
      className="pointer-events-none [&_svg]:size-4"
    >
      {shown === "failed" ? (
        <TriangleAlertIcon className="text-warning" />
      ) : shown === "building" ? (
        <StatusIcon status="running" />
      ) : (
        <span data-update-dot className="size-2 rounded-full bg-info" />
      )}
    </DestinationCardBadge>
  );
}

/** What a card marks: nothing is set up for one that never had a mark, which most never have. */
function TileMarks({ kind, running }: { kind: TileBadgeKind | null; running: boolean }) {
  const [marked, setMarked] = useState(kind !== null);
  const [ran, setRan] = useState(running);
  if (kind !== null && !marked) setMarked(true);
  if (running && !ran) setRan(true);
  return (
    <>
      {marked && <TileBadge kind={kind} />}
      {/* In the card's bottom-end corner while the app (or one in the folder) runs behind the grid. */}
      {ran && (
        <span
          aria-hidden
          data-running-mark={running || undefined}
          className={cn(
            "absolute end-4 bottom-4 size-1.5 rounded-full transition-colors duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) starting:bg-transparent",
            running ? "bg-muted-foreground" : "bg-transparent",
          )}
        />
      )}
    </>
  );
}

/** A card whose app is still being asked for: the card itself, empty, so the app's takes its exact place. */
export function TilePlaceholder() {
  return (
    <DestinationItem>
      <DestinationCard render={<div />} className="pointer-events-none">
        <DestinationCardTitle>
          <Skeleton className="mt-0.5 h-4 w-2/3 bg-foreground/7" />
        </DestinationCardTitle>
        <DestinationCardIcon>
          <Skeleton className="size-[2.5rem] rounded-xl bg-foreground/7" />
        </DestinationCardIcon>
      </DestinationCard>
    </DestinationItem>
  );
}

/** A tile's name with the sentence of what waits on its page, when something does. */
function withNote(text: string, note: string | null): string {
  return note === null ? text : S.todo.joined([text, note]);
}

export const appTriggerId = (id: string) => `app-center-app-${id}`;

export const AppTile = memo(function AppTile({
  app,
  title,
  owner,
  folder,
  arranged = false,
  running,
  note,
  copy = false,
  onOpen,
}: {
  app: GridApp;
  /** The title in the reader's language. */
  title: string;
  owner?: TileOwner | undefined;
  /** The open folder it is shown in. */
  folder?: string;
  /** It has a place in the arrangement, so it drags and its menu offers moves. */
  arranged?: boolean;
  /** The app is running, its window minimized: a click brings that window back. */
  running: boolean;
  /** What is waiting on the app's page (a system app's trail), for its dot; null for none. */
  note: string | null;
  /**
   * A second tile of an app the grid also shows (recently used, a search result): it carries no
   * trigger id and names its app in `data-app-copy`, so a lookup by the app's key finds the grid's.
   */
  copy?: boolean;
  onOpen: (app: GridApp) => void;
}) {
  const { shortcut } = app;
  const agent = [shortcut.agentName, shortcut.machineLabel].filter(Boolean).join(" · ");
  const building = shortcut.build === "building";
  const failed = shortcut.build === "failed";
  const closed = !opensOnPress(app, running);
  const state = running
    ? S.appCenter.running
    : building
      ? S.appCenter.building
      : failed
        ? S.appCenter.broken
        : null;
  const system = shortcut.system !== undefined;
  // The title is on the tile, its Agent and its state in the accessible name: the hint says why a
  // building tile does not open, what a failed tile's mark means, and what waits on its page.
  const stateTip =
    system || running
      ? null
      : building
        ? S.appCenter.buildingTip(title, agent)
        : failed
          ? S.appCenter.failedTip(title, agent)
          : null;
  const hint = stateTip === null ? note : withNote(stateTip, note);
  const name = withNote(
    system ? S.appCenter.systemTileName(title, state) : S.appCenter.tileName(title, agent, state),
    note,
  );
  return (
    <DestinationItem
      data-app={copy ? undefined : app.id}
      data-app-copy={copy ? app.id : undefined}
      data-build={shortcut.build}
      data-in-folder={folder}
      draggable={arranged || undefined}
    >
      <DestinationCard
        id={copy ? undefined : appTriggerId(app.id)}
        aria-label={name}
        aria-disabled={closed || undefined}
        hint={hint ?? undefined}
        onClick={() => {
          if (!closed) onOpen(app);
        }}
        className={cn(closed && "cursor-default")}
      >
        <DestinationCardTitle>
          <PhraseText text={title} />
        </DestinationCardTitle>
        {/* A failed or unavailable app dims its icon only: the card stays pressable, so its name
            keeps full ink (the warning mark says what is wrong). */}
        <DestinationCardIcon
          className={cn(building && "opacity-50", (failed || shortcut.unavailable) && "opacity-60")}
        >
          <TileIcon shortcut={shortcut} owner={owner} />
        </DestinationCardIcon>
        <TileMarks
          kind={failed ? "failed" : building ? "building" : note !== null ? "update" : null}
          running={running}
        />
      </DestinationCard>
    </DestinationItem>
  );
});

/**
 * Whether pressing the app's card opens it: one out of reach never opens, and a building one only
 * while it has a window to bring back.
 */
export function opensOnPress({ shortcut }: GridApp, running: boolean): boolean {
  return shortcut.unavailable !== true && (shortcut.build !== "building" || running);
}

export const folderTriggerId = (id: string) => `app-center-trigger-${id}`;
export const folderPanelId = (id: string) => `app-center-folder-${id}`;

/**
 * A folder's card and, open, its panel: a kit Popover beside the card, on the side where the page
 * has more room, centred on it, since a panel opened below a first-row folder would land on the next
 * section's head. Where neither side has room for it, as on a phone, it lies over the card, whole.
 * The panel is as wide as its apps and at most as tall as the window: the folder's name stays, and
 * its apps scroll under it. Its corner runs round its cards' corner, and its ground is the recessed
 * plane, so that its cards lie on it as they do on the page.
 */
export function FolderCard({
  id,
  name,
  label,
  hint,
  arranged = false,
  icons,
  marks,
  expanded,
  onExpandedChange,
  panel,
}: {
  id: string;
  name: string;
  /** The card's accessible name. */
  label: string;
  hint?: string | undefined;
  arranged?: boolean;
  icons: ReactNode;
  marks?: ReactNode;
  /** The folder is open: its Popover shows. */
  expanded: boolean;
  /** Opens or closes the folder (a press on the card, Esc, a press outside). */
  onExpandedChange: (id: string, open: boolean) => void;
  /** The open folder's apps. A closing one keeps the last it had. */
  panel: ReactNode;
}) {
  const last = useRef<ReactNode>(null);
  if (expanded) last.current = panel;
  const item = useRef<HTMLLIElement>(null);
  const [side, setSide] = useState<"left" | "right">("right");
  useLayoutEffect(() => {
    // A closed folder measures nothing: that would lay the page out in the middle of its opening.
    if (!expanded || item.current === null) return;
    // The page's own room, so the panel covers the sidebar beside it only where it must.
    const page = item.current.closest("[data-app-center-scroll]")?.getBoundingClientRect();
    if (page === undefined) return;
    const { left, right } = item.current.getBoundingClientRect();
    setSide(left - page.left > page.right - right ? "left" : "right");
  }, [expanded]);
  // The kit closes what hangs on a control as the page around it is left, and an app opened from the
  // panel leaves it. That is no answer to the folder's address, which the app's window stands on:
  // the panel only goes, and stands again when the page returns and the address still names it.
  const arrival = usePageArrival();
  const [left, setLeft] = useState(false);
  useEffect(() => setLeft(false), [arrival]);
  // Then the focus is on the card that had it, such as the opened app's, not on the first one.
  const used = useRef<string | null>(null);
  const returning = useRef(false);
  useEffect(() => {
    if (expanded) return;
    used.current = null;
    returning.current = false;
  }, [expanded]);
  const usedCard = () => document.getElementById(used.current ?? "");
  const remember = ({ target }: SyntheticEvent) => {
    const card = target instanceof Element ? target.closest(CARD) : null;
    if (card !== null) {
      used.current = card.id;
      returning.current = false;
    } else if (returning.current) {
      // The popover takes the focus itself as its page goes, a frame late. On a return before that
      // frame the card would not get it.
      returning.current = false;
      usedCard()?.focus({ preventScroll: true });
    }
  };
  /** A press on another folder is switching to it: this one closes by the page, not by itself. */
  const switching = useRef(false);
  // Escape gives the keyboard back to the card. The popover does so by itself only until the focus
  // has left it once, and an app opened from the panel takes the focus along and brings it back.
  const escaped = useRef(false);
  useEffect(() => {
    if (expanded || !escaped.current) return;
    escaped.current = false;
    document.getElementById(folderTriggerId(id))?.focus({ preventScroll: true });
  }, [expanded, id]);
  return (
    <DestinationItem ref={item} data-folder={id} draggable={arranged || undefined}>
      <Popover
        open={expanded && !left}
        onOpenChange={(open, details) => {
          if (!open && details.reason === "imperative-action") {
            setLeft(true);
            returning.current = true;
            return;
          }
          // Left already, though still drawn: it goes with its page. Closed here it would replace
          // the address of the page on its way.
          if (!open && addressIsAhead()) return;
          if (open) switching.current = false;
          escaped.current = !open && details.reason === "escape-key";
          // A press on another folder switches folders (that card's own press opens it in this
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
          onExpandedChange(id, open);
        }}
      >
        <PopoverTrigger
          render={<DestinationCard id={folderTriggerId(id)} aria-label={label} hint={hint} />}
        >
          <DestinationCardTitle>
            <PhraseText text={name} />
          </DestinationCardTitle>
          <DestinationCardIcon className="@container">{icons}</DestinationCardIcon>
          {marks}
        </PopoverTrigger>
        {last.current !== null && (
          <PopoverContent
            id={folderPanelId(id)}
            side={side}
            collisionAvoidance={{ side: "shift" }}
            initialFocus={() => usedCard() ?? true}
            onFocusCapture={remember}
            onClickCapture={remember}
            className="max-h-(--available-height) w-auto max-w-[calc(100vw-2rem)] gap-0 bg-surface rounded-[calc(var(--radius-3xl)+--spacing(2))] p-0"
          >
            {/* w-0 min-w-full: a long folder name wraps instead of widening the panel past its
                apps. It starts where the names on the cards do. */}
            <PopoverHeader className="w-0 min-w-full px-6 pt-4 pb-1">
              <PopoverTitle className="text-base wrap-anywhere">{name}</PopoverTitle>
            </PopoverHeader>
            <div className="scroll-fade-y no-scrollbar min-h-0 overflow-y-auto overscroll-contain rounded-b-[inherit] p-2 [--scroll-fade-size:--spacing(8)]">
              {last.current}
            </div>
          </PopoverContent>
        )}
      </Popover>
    </DestinationItem>
  );
}

/** An arranged folder's card: the first four of its apps' icons, and what its apps say. */
export const FolderTile = memo(function FolderTile({
  folder,
  ownerOf,
  running,
  note,
  expanded,
  onExpandedChange,
  panel,
}: {
  folder: GridFolder;
  ownerOf: (app: GridApp) => TileOwner | undefined;
  /** How many of its apps are running, their windows minimized. */
  running: number;
  /** What is waiting on the pages of the apps inside, for the folder's dot; null for none. */
  note: string | null;
  expanded: boolean;
  onExpandedChange: (id: string, open: boolean) => void;
  panel: ReactNode;
}) {
  return (
    <FolderCard
      id={folder.id}
      name={folder.name}
      label={withNote(S.appCenter.folderName(folder.name, folder.apps.length, running), note)}
      hint={note ?? undefined}
      arranged
      icons={
        // One line of them: a narrow card shows three or two. Nothing cuts them off, or it would cut
        // the light behind them.
        <span className="flex h-[1.5rem] gap-1 @max-[7rem]:[&>:nth-child(4)]:hidden @max-[5.2rem]:[&>:nth-child(3)]:hidden">
          {folder.apps.slice(0, 4).map((app) => (
            <TileIcon key={app.id} shortcut={app.shortcut} size={MINI_PX} owner={ownerOf(app)} />
          ))}
        </span>
      }
      marks={<TileMarks kind={note === null ? null : "update"} running={running > 0} />}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      panel={panel}
    />
  );
});
