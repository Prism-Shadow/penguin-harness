/**
 * The App Center's cards: the kit's `DestinationCard` with the app's name and its icon. What a card
 * does not show is in its hint and its accessible name: the app's Agent, why it does not open, what
 * waits on its page. While an app builds it does not open, unless it has a window to bring back.
 *
 * A card sets up nothing of its own: the menu and the drag are the page's (app-center-menu.tsx,
 * tile-drag.ts) and read what a card is off its list item: `data-app` (`data-app-copy` for a second
 * card of an app the grid has) or `data-folder`, `data-in-folder`, and `data-arranged` for one that
 * belongs to the arrangement.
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
  AppIconOwned,
  Badge,
  DestinationCard,
  DestinationCardBadge,
  DestinationCardIcon,
  DestinationCardNote,
  DestinationCardSkeleton,
  DestinationCardTitle,
  DestinationItem,
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  StatusIcon,
  cn,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import {
  addressIsAhead,
  S,
  usePageArrival,
  useSystemApps,
} from "@prismshadow/penguin-web/internal";

import type { GridApp, GridFolder, LocatedShortcut } from "./arrangement";
import { CARD } from "./card-focus";
import { PhraseText } from "./phrase-text";
import { appIdOf, useLucideMark, manifestHueOf, markHueOf, systemGlyphOf } from "./app-icon-of";
import { usePresence, useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";

/** Edge of a card's icon, in px. The card's height follows from it. */
export const ICON_PX = 28;
/** A folder card shows up to four of its apps' icons in a row, this size each; two beside words. */
const MINI_PX = 20;
/** The least an Agent's avatar measures on the corner of an icon. */
const OWNER_PX = 14;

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

/** An entry's icon, the one every surface draws for an app. `size` is its edge. */
export function TileIcon({
  shortcut,
  owner,
  size = ICON_PX,
}: {
  shortcut: TileIconSource;
  size?: number;
  owner?: TileOwner | undefined;
}) {
  const systemApps = useSystemApps();
  const app = appIdOf(shortcut);
  const system =
    shortcut.system === undefined
      ? null
      : systemGlyphOf(systemApps.find((entry) => entry.key === shortcut.workbenchId)?.icon);
  const lucide = useLucideMark(shortcut.lucide?.name);
  const mark =
    lucide ?? (shortcut.icon?.tint ? shortcut.icon.url : undefined) ?? system ?? undefined;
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
  const edge = Math.max(OWNER_PX, Math.round(size * 0.4));
  return (
    <AppIconOwned
      data-workbench-owner={owner.id}
      owner={<AgentAvatar id={owner.id} src={owner.src} size={edge} />}
    >
      {icon}
    </AppIconOwned>
  );
}

/** The mark in a card's corner: the app's last load failed, or it is being built. */
type TileBadgeKind = "failed" | "building";

function TileBadge({ kind }: { kind: TileBadgeKind | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef<TileBadgeKind>(kind ?? "building");
  if (kind !== null) last.current = kind;
  const shown = last.current;
  const mounted = usePresence(ref, kind !== null);
  useSwapFade(ref, shown);
  if (!mounted) return null;
  return (
    <DestinationCardBadge ref={ref} aria-hidden data-tile-badge={shown}>
      {shown === "failed" ? (
        <TriangleAlertIcon className="text-warning-mark" />
      ) : (
        <StatusIcon status="running" />
      )}
    </DestinationCardBadge>
  );
}

/** What a card's words are about; none for "running", which stays quiet. */
type TileTone = "waiting" | "updates" | undefined;

/** The words beside a card's icon. Where they have no room their count stands alone. */
function TileWords({
  words,
  count,
  tone,
}: {
  words: string | null;
  count: number | null;
  tone: TileTone;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef({ words, count, tone });
  if (words !== null) last.current = { words, count, tone };
  const mounted = usePresence(ref, words !== null);
  useSwapFade(ref, last.current.words);
  if (!mounted) return null;
  return (
    <DestinationCardNote ref={ref} aria-hidden data-tile-words>
      {last.current.tone === undefined ? (
        last.current.words
      ) : (
        <Badge
          color={last.current.tone === "updates" ? "blue" : undefined}
          variant={last.current.tone === "updates" ? undefined : "warning"}
        >
          {last.current.count === null ? (
            last.current.words
          ) : (
            <>
              <span className="@max-xs/apps:hidden">{last.current.words}</span>
              <span className="hidden tabular-nums @max-xs/apps:inline">{last.current.count}</span>
            </>
          )}
        </Badge>
      )}
    </DestinationCardNote>
  );
}

/** What a card marks: nothing is set up for one that never had a mark, which most never have. */
function TileMarks({
  kind = null,
  words,
  count,
  tone,
}: {
  kind?: TileBadgeKind | null;
  words: string | null;
  /** The number in the words; null where they hold none. */
  count: number | null;
  tone?: TileTone;
}) {
  const [marked, setMarked] = useState(kind !== null);
  const [said, setSaid] = useState(words !== null);
  if (kind !== null && !marked) setMarked(true);
  if (words !== null && !said) setSaid(true);
  return (
    <>
      {marked && <TileBadge kind={kind} />}
      {said && <TileWords words={words} count={count} tone={tone} />}
    </>
  );
}

/** A card whose app is still being asked for: the card itself, empty, so the app's takes its exact place. */
export const TilePlaceholder = () => <DestinationCardSkeleton iconSize={ICON_PX} />;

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
  waiting,
  count,
  tone,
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
  /** What is waiting on the app's page (a system app's trail), as a sentence; null for none. */
  note: string | null;
  /** The same in a word or two, for the card, and what they are about. */
  waiting: string | null;
  /** How many that is. */
  count: number | null;
  tone?: TileTone;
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
  // Its latest files do not load, and the version before them goes on serving.
  const failedServing = failed && shortcut.pageId !== undefined;
  const state = running
    ? S.appCenter.running
    : building
      ? S.appCenter.building
      : failedServing
        ? S.appCenter.brokenServing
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
        : failedServing
          ? S.appCenter.failedServingTip(title, agent)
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
      // The cards of a folder's panel are narrow at every width of the page (see TileWords).
      className={folder === undefined ? undefined : "@container/apps"}
      data-app={copy ? undefined : app.id}
      data-app-copy={copy ? app.id : undefined}
      data-build={shortcut.build}
      data-in-folder={folder}
      data-arranged={arranged || undefined}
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
          kind={failed ? "failed" : building ? "building" : null}
          words={running ? S.appCenter.running : waiting}
          count={running ? null : count}
          tone={running ? undefined : tone}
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
 * A folder's card and, open, its panel: beside the card, on the side where the page has more room;
 * where neither has enough, as on a phone, over the card.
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
    <DestinationItem ref={item} data-folder={id} data-arranged={arranged || undefined}>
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
          <DestinationCardIcon>{icons}</DestinationCardIcon>
          {marks}
        </PopoverTrigger>
        {last.current !== null && (
          <PopoverContent
            id={folderPanelId(id)}
            variant="surface"
            side={side}
            collisionAvoidance={{ side: "shift" }}
            initialFocus={() => usedCard() ?? true}
            onFocusCapture={remember}
            onClickCapture={remember}
            className="max-h-(--available-height) w-auto gap-0 rounded-[calc(var(--radius-3xl)+--spacing(2))] p-0"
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
  waiting,
  count,
  tone,
  expanded,
  onExpandedChange,
  panel,
}: {
  folder: GridFolder;
  ownerOf: (app: GridApp) => TileOwner | undefined;
  /** How many of its apps are running, their windows minimized. */
  running: number;
  /** What is waiting on the pages of the apps inside, as a sentence and in a word; null for none. */
  note: string | null;
  waiting: string | null;
  /** How many that is. */
  count: number | null;
  tone?: TileTone;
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
      icons={folder.apps.slice(0, waiting === null ? 4 : 2).map((app) => (
        <TileIcon key={app.id} shortcut={app.shortcut} size={MINI_PX} owner={ownerOf(app)} />
      ))}
      marks={<TileMarks words={waiting} count={count} tone={tone} />}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      panel={panel}
    />
  );
});
