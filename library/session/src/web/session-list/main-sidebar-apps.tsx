/**
 * The sidebar Apps group lists the current Project’s open app pages in this window, as one more
 * collapsible sidebar group: the label folds it, and after it come search, the order (a radio
 * group in a `DropdownMenu`) and the way to manage apps. Each app is a `SidebarMenuItem` that
 * behaves like a browser tab: its tile and name open its page, its × closes the app (always
 * there), and its menu (the "more" button the hover shows, or a right-click) holds full screen
 * and reload, which mounts the page afresh as a browser tab's Reload does. Leaving an app's
 * window for another page keeps the app running, and its row brings the window back. While an
 * app sounds, or is muted, its row wears a speaker before the × that mutes or unmutes it
 * (lib/app-audio.ts). Ordering is by drag or the group's sort; what manages a workbench itself
 * (version history, download, removal) lives in its Agent's settings, on the Workbenches sub-page.
 */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { RefObject } from "react";
import {
  ChevronDownIcon,
  ExpandIcon,
  ExternalLinkIcon,
  RotateCwIcon,
  SearchIcon,
  SettingsIcon,
  SlidersIcon,
  TriangleAlertIcon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
} from "kubai-icons-react/line";
import {
  Collapsible,
  CollapsibleContent,
  MotionItem,
  MotionList,
  CollapsibleTrigger,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  SearchInput,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  usePresence,
} from "@prismshadow/penguin-kit";
import {
  LineIcon,
  ListIconButton,
  MENU_KEY,
  ROW_MENU_MARK,
  PAGE_DRAG_TYPE,
  RowActionsMenu,
  RowContextMenu,
  S,
  opensInOwnWindow,
  reloadPage,
  separateLabel,
  setAppMuted,
  useAppAudioOf,
  useAuth,
  usePageWorkspace,
  useProject,
} from "@prismshadow/penguin-web/internal";
import type { AppAudioState, RowActionItem } from "@prismshadow/penguin-web/internal";
import { TileIcon } from "@prismshadow/penguin-web/internal-hub";

import { ListNote } from "./list-parts";
import { CrossFade, FadeMark } from "./list-motion";
import { useSidebarApps, type SidebarAppRow } from "./use-sidebar-apps";

/** The app tile's size on a row: the sidebar's icon box. */
const TILE_PX = 16;

type AppOrder = "default" | "name" | "recent";

/** Whether the group is folded, per browser: a viewer's convenience, kept through a reload. */
const FOLDED_KEY = "penguin.sidebarApps.folded";

function readFolded(): boolean {
  try {
    return localStorage.getItem(FOLDED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeFolded(folded: boolean): void {
  try {
    if (folded) localStorage.setItem(FOLDED_KEY, "1");
    else localStorage.removeItem(FOLDED_KEY);
  } catch {
    // Storage refused (a private window): the fold holds for this visit only.
  }
}

/**
 * The Apps group comes and goes with the window's open apps: the first app opening grows it in
 * (fade and height), and the last one closing folds it away the same way, with the rows it last
 * held, before it unmounts, so the sessions below glide up instead of jumping (DESIGN.md §Motion,
 * presence).
 */
export function MainSidebarApps({ onNavigate }: { onNavigate?: () => void }) {
  const workspace = usePageWorkspace();
  const { rows } = useSidebarApps(workspace?.layout.pages);
  const present = workspace !== null && workspace !== undefined && rows.length > 0;
  const kept = useRef(rows);
  if (present) kept.current = rows;
  // Typed as the Collapsible root (a `div` it renders as `nav` here).
  const group = useRef<HTMLDivElement>(null);
  const mounted = usePresence(group, present, { height: true });
  if (!workspace || !mounted) return null;
  return (
    <AppsGroup
      ref={group}
      workspace={workspace}
      rows={present ? rows : kept.current}
      leaving={!present}
      {...(onNavigate ? { onNavigate } : {})}
    />
  );
}

function AppsGroup({
  ref,
  workspace,
  rows,
  leaving,
  onNavigate,
}: {
  ref: RefObject<HTMLDivElement | null>;
  workspace: NonNullable<ReturnType<typeof usePageWorkspace>>;
  rows: readonly SidebarAppRow[];
  /** The last app just closed: the group folds away, inert, with the rows it last held. */
  leaving: boolean;
  onNavigate?: () => void;
}) {
  const navigate = useNavigate();
  const { sessionVia } = useAuth();
  const projectId = useProject().currentProject?.projectId ?? null;
  const audioOf = useAppAudioOf(projectId, rows.length > 0);
  const [folded, setFolded] = useState(readFolded);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<AppOrder>("default");
  const list = useRef<HTMLDivElement>(null);
  const activeId = workspace?.current?.id;
  const activeAppKey = rows.find((row) => row.page.id === activeId)?.key;
  useEffect(() => {
    if (!activeAppKey) return;
    // Reveal a newly selected app in the sidebar after layout, never forcing sync layout in commit.
    const raf = requestAnimationFrame(() => {
      list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(raf);
  }, [activeAppKey]);
  const visible = rows.filter((row) =>
    row.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  if (sort === "name") visible.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "recent") {
    const recent = new Map(workspace.layout.recent.map((id, index) => [id, index]));
    visible.sort(
      (a, b) => (recent.get(a.page.id) ?? Infinity) - (recent.get(b.page.id) ?? Infinity),
    );
  }
  const endSearch = () => {
    setQuery("");
    setSearching(false);
  };

  const go = (to: string) => {
    void navigate(to);
    onNavigate?.();
  };
  const open = (row: SidebarAppRow) => {
    workspace.openPage(row.page);
    onNavigate?.();
  };
  /** A row's menu: what a browser tab's does, the × and the speaker of the row included. */
  const menuOf = (row: SidebarAppRow, act: AppRowActs): RowActionItem[] => [
    ...(opensInOwnWindow(row.page.path, { sessionVia })
      ? [
          {
            id: "separate",
            label: separateLabel(),
            icon: <LineIcon icon={ExternalLinkIcon} />,
            group: "open" as const,
            hotkey: MENU_KEY.newWindow,
            onSelect: () => {
              workspace.separate(row.page);
              onNavigate?.();
            },
          },
        ]
      : []),
    {
      id: "fullscreen",
      label: S.sidebarApps.fullScreen,
      icon: <LineIcon icon={ExpandIcon} />,
      group: "open",
      hotkey: MENU_KEY.fullScreen,
      onSelect: () => {
        workspace.fullScreen(row.page);
        onNavigate?.();
      },
    },
    {
      id: "reload",
      label: S.sidebarApps.reload,
      icon: <LineIcon icon={RotateCwIcon} />,
      group: "change",
      hotkey: MENU_KEY.reload,
      onSelect: () => reloadPage(row.page.id),
    },
    ...(act.audio !== null
      ? [
          {
            id: "mute",
            label: act.audio === "muted" ? S.appAudio.unmute : S.appAudio.mute,
            icon: <LineIcon icon={act.audio === "muted" ? VolumeXIcon : Volume2Icon} />,
            group: "change" as const,
            hotkey: MENU_KEY.mute,
            onSelect: act.onToggleAudio,
          },
        ]
      : []),
    {
      id: "close",
      label: S.common.close,
      icon: <LineIcon icon={XIcon} />,
      group: "remove",
      hotkey: MENU_KEY.close,
      onSelect: act.onClose,
    },
  ];
  const toggleFold = (open: boolean) => {
    writeFolded(!open);
    setFolded(!open);
  };
  const shown = !folded || searching;
  return (
    <Collapsible
      ref={ref}
      open={shown}
      onOpenChange={toggleFold}
      inert={leaving}
      render={<nav aria-label={S.sidebarApps.title} />}
    >
      {/* No side padding of its own: its label and rows line up with the session list's
          headings and rows below, on the scroller's own inset. */}
      <SidebarGroup className="px-0 py-1">
        <div className="flex h-8 min-w-0 items-center gap-1 pointer-coarse:h-10">
          {/* The label and the search field trade places in one spot, cross-fading. */}
          <CrossFade
            swapKey={searching}
            className="min-w-0 flex-1"
            layerClassName="flex items-center gap-1"
          >
            {searching ? (
              <SearchInput
                autoFocus
                className="h-7 min-w-0 flex-1 pointer-coarse:h-10"
                aria-label={S.sidebarApps.search}
                placeholder={S.sidebarApps.search}
                value={query}
                onValueChange={setQuery}
                onClear={endSearch}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && !e.nativeEvent.isComposing && query === "") {
                    e.preventDefault();
                    e.stopPropagation();
                    endSearch();
                  }
                }}
                onBlur={() => {
                  if (query === "") endSearch();
                }}
              />
            ) : (
              <>
                <SidebarGroupLabel
                  render={<CollapsibleTrigger />}
                  className="min-w-0 flex-1 gap-1 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <span className="truncate">{S.sidebarApps.title}</span>
                  <LineIcon
                    icon={ChevronDownIcon}
                    box={14}
                    className={cn("motion-chevron", !shown && "-rotate-90")}
                  />
                </SidebarGroupLabel>
                <ListIconButton label={S.sidebarApps.search} onClick={() => setSearching(true)}>
                  <LineIcon icon={SearchIcon} />
                </ListIconButton>
              </>
            )}
          </CrossFade>
          <DropdownMenu>
            <DropdownMenuTrigger render={<ListIconButton label={S.sidebarApps.sort} />}>
              <LineIcon icon={SlidersIcon} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{S.sidebarApps.sort}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={sort}
                  onValueChange={(value) => setSort(value as AppOrder)}
                >
                  {(["default", "name", "recent"] as const).map((value) => (
                    <DropdownMenuRadioItem key={value} value={value} closeOnClick>
                      <span>{S.sidebarApps.order[value]}</span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <ListIconButton label={S.sidebarApps.manage} onClick={() => go("/plugins")}>
            <LineIcon icon={SettingsIcon} />
          </ListIconButton>
        </div>
        <CollapsibleContent>
          <SidebarGroupContent ref={list}>
            {visible.length === 0 && <ListNote>{S.sidebarApps.noMatches}</ListNote>}
            {/* An app opening adds its row: it fades in where it lands, and the rows below make
                room; one closing fades out while they close up. A search filters at once. */}
            <SidebarMenu aria-label={S.sidebarApps.title} compact className="relative">
              <MotionList animate={query === ""}>
                {visible.map((row) => {
                  const act: AppRowActs = {
                    audio: projectId === null ? null : audioOf(row.key),
                    onToggleAudio: () => {
                      if (projectId !== null)
                        setAppMuted(projectId, row.key, audioOf(row.key) !== "muted");
                    },
                    onClose: () => {
                      workspace.close(row.page.id);
                      onNavigate?.();
                    },
                  };
                  return (
                    <AppMenuRow
                      key={row.key}
                      layoutDependency={visible.map((r) => r.key).join("\0")}
                      row={row}
                      active={activeAppKey === row.key}
                      getMenu={() => menuOf(row, act)}
                      {...act}
                      canReorder={sort === "default"}
                      onOpen={() => open(row)}
                      onReorder={(id) => {
                        if (rows.some((item) => item.page.id === id)) {
                          workspace.reorder(id, row.page.id);
                          return true;
                        }
                        return false;
                      }}
                    />
                  );
                })}
              </MotionList>
            </SidebarMenu>
          </SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

/** What an open app's row does at its end, and in its menu. */
interface AppRowActs {
  /** Its speaker: sounding or muted; null while it is silent and not muted. */
  audio: AppAudioState | null;
  onToggleAudio: () => void;
  onClose: () => void;
}

/**
 * The warning mark's room: a round hole in the tile under it, so that the two never run into each
 * other. A disc in the row's colour cannot do it: the row lights up under the pointer, and over
 * the macOS material it has no colour of its own.
 */
const ROOM_FOR_WARNING =
  "mask-[radial-gradient(circle_6px_at_calc(100%+var(--spacing)-5px)_calc(5px-var(--spacing)),transparent_92%,black)]";

/**
 * One open app: its tile (dimmed with a spinner while it builds, with a warning mark when the
 * build failed) and its name; the row drags to reorder under the default order. Its × is always
 * there, as a browser tab's is, with the speaker before it while the app sounds or is muted, and
 * "more" on hover.
 */
function AppMenuRow({
  layoutDependency,
  row,
  active,
  getMenu,
  audio,
  onToggleAudio,
  canReorder,
  onOpen,
  onClose,
  onReorder,
}: AppRowActs & {
  layoutDependency?: string;
  row: SidebarAppRow;
  active: boolean;
  /** The row's menu, built as it opens. */
  getMenu: () => readonly RowActionItem[];
  canReorder: boolean;
  onOpen: () => void;
  /** Drop the page with this id before this row; false when it is not one of the list's. */
  onReorder: (id: string) => boolean;
}) {
  const building = row.build === "building";
  const failed = row.build === "failed";
  const name = S.sidebarApps.rowName(row.title, row.agentName, S.appCenter.running);
  const audioLabel = audio === "muted" ? S.appAudio.unmute : S.appAudio.mute;
  // The full-colour icon first, then the declared Lucide drawing or image, then the default
  // (TileIcon decides; built without a literal so it takes whatever the tile reads).
  const shortcut = {
    workbenchId: row.workbenchId,
    ...(row.system && { system: row.system }),
    ...(row.plugin !== undefined && { plugin: row.plugin }),
    ...(row.lucide !== undefined && { lucide: row.lucide }),
    ...(row.icon !== null && { icon: row.icon }),
    ...(row.colorIcon !== null && { colorIcon: row.colorIcon }),
  };
  const button = (
    <SidebarMenuButton
      size="compact"
      isActive={active}
      // Room for the ×, the speaker and "more" (the kit's own padding fits one action).
      className={cn(
        audio !== null ? "pr-19 pointer-coarse:pr-30" : "pr-13 pointer-coarse:pr-20",
        ROW_MENU_MARK,
      )}
      data-app-row={row.key}
      aria-current={active ? "page" : undefined}
      {...(name !== row.title ? { "aria-label": name } : {})}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(PAGE_DRAG_TYPE, row.page.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onClick={onOpen}
    >
      <span aria-hidden className="relative flex size-4 shrink-0 items-center justify-center">
        <span
          className={cn(
            "flex size-full items-center justify-center transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
            (building || failed) && "opacity-50",
            failed && ROOM_FOR_WARNING,
          )}
        >
          <TileIcon shortcut={shortcut} size={TILE_PX} />
        </span>
        {/* The build's marks fade in and out over the tile. */}
        <FadeMark show={building} className="absolute flex">
          <Spinner className="size-3" />
        </FadeMark>
        <FadeMark show={failed} className="absolute -end-1 -top-1 flex">
          <LineIcon icon={TriangleAlertIcon} box={10} className="text-warning" />
        </FadeMark>
      </span>
      <span className="min-w-0 flex-1 truncate">{row.title}</span>
    </SidebarMenuButton>
  );
  return (
    <RowContextMenu getItems={getMenu}>
      <MotionItem
        {...(layoutDependency === undefined ? {} : ({ layoutDependency } as object))}
        render={<SidebarMenuItem />}
        onDragOver={(event) => {
          if (canReorder && event.dataTransfer.types.includes(PAGE_DRAG_TYPE))
            event.preventDefault();
        }}
        onDrop={(event) => {
          if (canReorder && onReorder(event.dataTransfer.getData(PAGE_DRAG_TYPE))) {
            event.preventDefault();
          }
        }}
      >
        {/* No hover hint: the visible name is the title, and the accessible name carries the
            state and the Agent; a hint repeating them adds nothing. */}
        <ContextMenuTrigger render={button} />
        {audio !== null && (
          <Tooltip>
            <TooltipTrigger
              render={
                <SidebarMenuAction
                  data-audio={audio}
                  aria-label={audioLabel}
                  className="right-13 pointer-coarse:right-20"
                  onClick={onToggleAudio}
                />
              }
            >
              <LineIcon icon={audio === "muted" ? VolumeXIcon : Volume2Icon} />
            </TooltipTrigger>
            <TooltipContent>{audioLabel}</TooltipContent>
          </Tooltip>
        )}
        {/* As a browser tab: "more" on hover, then the × at the end, always there. */}
        <RowActionsMenu getItems={getMenu} className="right-7 pointer-coarse:right-10" />
        <Tooltip>
          <TooltipTrigger
            render={<SidebarMenuAction aria-label={S.common.close} onClick={onClose} />}
          >
            <LineIcon icon={XIcon} />
          </TooltipTrigger>
          <TooltipContent>{S.common.close}</TooltipContent>
        </Tooltip>
      </MotionItem>
    </RowContextMenu>
  );
}
