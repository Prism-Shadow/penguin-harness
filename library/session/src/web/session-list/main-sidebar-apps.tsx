/**
 * The sidebar Apps group lists the current Project’s open app pages in this window, as one more
 * collapsible sidebar group: the label folds it, and after it come search, the order (a radio
 * group in a `DropdownMenu`) and the way to manage apps. Each app is a `SidebarMenuItem`: its
 * tile and name open its page; full screen and close are one click away on the row's hover and
 * focus (`SidebarMenuAction`s beside "more"), and "more" and the context menu carry all of
 * the window's actions — minimize or restore, separate, full screen, close, move up or down —
 * and, for an Agent workbench, what manages the workbench itself (reload, version history,
 * download, removal last), since the app's pane draws nothing above its content.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { ReactNode, RefObject } from "react";
import {
  AppWindowIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ExpandIcon,
  ExternalLinkIcon,
  MinusIcon,
  SearchIcon,
  SettingsIcon,
  SlidersIcon,
  TriangleAlertIcon,
  XIcon,
} from "kubai-icons-react/line";
import {
  Collapsible,
  CollapsibleContent,
  MotionItem,
  MotionList,
  CollapsibleTrigger,
  ContextMenu,
  ContextMenuContent,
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
  GlyphPath,
  LineIcon,
  ListIconButton,
  PAGE_DRAG_TYPE,
  RowActionsMenu,
  RowMenuItems,
  S,
  agentSettingsPath,
  usePageWorkspace,
  useProject,
} from "@prismshadow/penguin-web/internal";
import type { RowActionItem } from "@prismshadow/penguin-web/internal";
import { TileIcon, useWorkbenchActions } from "@prismshadow/penguin-web/internal-hub";

import { ListNote } from "./list-parts";
import { CrossFade, FadeMark } from "./list-motion";
import { useSidebarApps, type SidebarAppRow } from "./use-sidebar-apps";

/** The menu entries the row also offers as hover buttons, left of "more", with their place. */
const WINDOW_ACTIONS = [
  { id: "fullscreen", offset: "right-13" },
  { id: "close", offset: "right-7" },
] as const;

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

/** A workbench action as the hub's `useWorkbenchActions` hands it over. */
type HubAction = ReturnType<ReturnType<typeof useWorkbenchActions>["actions"]>[number];

/** A workbench action as the hub hands it over (a registry path), in the list's terms. */
function fromLegacy(item: HubAction): RowActionItem {
  return {
    id: item.id,
    label: item.label,
    icon: <GlyphPath d={item.glyph} />,
    ...(item.danger === true ? { danger: true } : {}),
    ...(item.separated === true ? { separated: true } : {}),
    onSelect: item.onSelect,
  };
}

/** One workbench row's management actions and the dialogs they open, scoped to its own Agent. */
function WorkbenchRowActions({
  row,
  children,
}: {
  row: SidebarAppRow;
  children: (manage: RowActionItem[]) => ReactNode;
}) {
  const projectId = useProject().currentProject?.projectId ?? null;
  const { actions, modals } = useWorkbenchActions({
    projectId,
    agentId: row.agentId,
    machineId: row.machineId,
  });
  return (
    <>
      {children(actions({ id: row.workbenchId }, true).map(fromLegacy))}
      {modals}
    </>
  );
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
  const [folded, setFolded] = useState(readFolded);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<AppOrder>("default");
  const list = useRef<HTMLDivElement>(null);
  const activeId = workspace?.current?.id;
  const activeAppKey = rows.find((row) => row.page.id === activeId)?.key;
  useLayoutEffect(() => {
    // Reveal a newly selected app in the sidebar, including when it opens from the App Center.
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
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
  const menuOf = (row: SidebarAppRow, manage: readonly RowActionItem[]): RowActionItem[] => {
    const page = row.page;
    const act = (fn: () => void) => () => {
      fn();
      onNavigate?.();
    };
    const actions: RowActionItem[] = [
      workspace.layout.visible.includes(page.id)
        ? {
            id: "minimize",
            label: S.appCenter.windowMinimize,
            icon: <LineIcon icon={MinusIcon} />,
            onSelect: act(() => workspace.minimize(page.id)),
          }
        : {
            id: "restore",
            label: S.pageWorkspace.restore,
            icon: <LineIcon icon={AppWindowIcon} />,
            onSelect: () => open(row),
          },
      {
        id: "separate",
        label: S.pageWorkspace.separate,
        icon: <LineIcon icon={ExternalLinkIcon} />,
        onSelect: act(() => workspace.separate(page)),
      },
      {
        id: "fullscreen",
        label: S.appCenter.windowFullScreen,
        icon: <LineIcon icon={ExpandIcon} />,
        onSelect: act(() => workspace.fullScreen(page)),
      },
      {
        id: "close",
        label: S.common.close,
        icon: <LineIcon icon={XIcon} />,
        onSelect: act(() => workspace.close(page.id)),
      },
    ];
    if (sort === "default") {
      const index = visible.findIndex((item) => item.key === row.key);
      const previous = visible[index - 1];
      const next = visible[index + 1];
      if (previous)
        actions.push({
          id: "up",
          label: S.sidebarApps.moveUp,
          icon: <LineIcon icon={ChevronUpIcon} />,
          onSelect: () => workspace.reorder(page.id, previous.page.id),
        });
      if (next)
        actions.push({
          id: "down",
          label: S.sidebarApps.moveDown,
          icon: <LineIcon icon={ChevronDownIcon} />,
          onSelect: () => workspace.reorder(next.page.id, page.id),
        });
    }
    if (!row.system) {
      // The workbench's own group, ruled off from the window's; removal stays last.
      const remove = manage.find((item) => item.danger === true);
      const group: RowActionItem[] = [
        ...manage.filter((item) => item !== remove),
        {
          id: "settings",
          label: S.sidebarApps.viewInSettings,
          icon: <LineIcon icon={SettingsIcon} />,
          onSelect: () => go(agentSettingsPath(row.agentId, row.machineId, "workbenches")),
        },
        ...(remove ? [remove] : []),
      ];
      group[0] = { ...group[0]!, separated: true };
      actions.push(...group);
    }
    return actions;
  };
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
      <SidebarGroup className="py-1">
        <div className="flex h-8 min-w-0 items-center gap-1">
          {/* The label and the search field trade places in one spot, cross-fading. */}
          <CrossFade
            swapKey={searching}
            className="min-w-0 flex-1"
            layerClassName="flex items-center gap-1"
          >
            {searching ? (
              <SearchInput
                autoFocus
                className="h-7 min-w-0 flex-1"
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
            <SidebarMenu aria-label={S.sidebarApps.title} className="relative">
              <MotionList animate={query === ""}>
                {visible.map((row) => {
                  const render = (manage: readonly RowActionItem[]) => (
                    <AppMenuRow
                      key={row.key}
                      row={row}
                      active={activeAppKey === row.key}
                      menu={menuOf(row, manage)}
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
                  // A system app has no versions and is never removed: its row manages the window only.
                  return row.system ? (
                    render([])
                  ) : (
                    <WorkbenchRowActions key={row.key} row={row}>
                      {render}
                    </WorkbenchRowActions>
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

/**
 * One open app: its tile (dimmed with a spinner while it builds, with a warning mark when the
 * build failed) and its name; the row drags to reorder under the default order.
 */
function AppMenuRow({
  row,
  active,
  menu,
  canReorder,
  onOpen,
  onReorder,
}: {
  row: SidebarAppRow;
  active: boolean;
  menu: readonly RowActionItem[];
  canReorder: boolean;
  onOpen: () => void;
  /** Drop the page with this id before this row; false when it is not one of the list's. */
  onReorder: (id: string) => boolean;
}) {
  const building = row.build === "building";
  const failed = row.build === "failed";
  const name = S.sidebarApps.rowName(row.title, row.agentName, S.appCenter.running);
  // The window's two everyday actions stay one click away, as they were on the row before; the
  // menu holds them too, with the rest.
  const quick = WINDOW_ACTIONS.flatMap(({ id, offset }) => {
    const item = menu.find((entry) => entry.id === id);
    return item ? [{ item, offset }] : [];
  });
  const button = (
    <SidebarMenuButton
      isActive={active}
      // Room for the quick actions and "more" (the kit's own padding fits one action).
      className={quick.length > 0 ? "pr-19" : undefined}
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
            "flex transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
            (building || failed) && "opacity-50",
          )}
        >
          <TileIcon
            shortcut={{
              workbenchId: row.workbenchId,
              ...(row.system && { system: row.system }),
              ...(row.lucide !== undefined ? { lucide: row.lucide } : {}),
            }}
            title={row.title}
            size={TILE_PX}
          />
        </span>
        {/* The build's marks fade in and out over the tile. */}
        <FadeMark show={building} className="absolute flex">
          <Spinner className="size-3" />
        </FadeMark>
        <FadeMark show={failed} className="absolute -end-1 -top-1 flex">
          <LineIcon
            icon={TriangleAlertIcon}
            box={10}
            className="rounded-full bg-sidebar text-warning"
          />
        </FadeMark>
      </span>
      <span className="min-w-0 flex-1 truncate">{row.title}</span>
    </SidebarMenuButton>
  );
  return (
    <ContextMenu>
      <MotionItem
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
        {/* The row's tooltip names the Agent behind a workbench, when the title alone does not. */}
        {name !== row.title ? (
          <Tooltip>
            <TooltipTrigger render={<ContextMenuTrigger render={button} />} />
            <TooltipContent side="right">{name}</TooltipContent>
          </Tooltip>
        ) : (
          <ContextMenuTrigger render={button} />
        )}
        {quick.map(({ item, offset }) => (
          <Tooltip key={item.id}>
            <TooltipTrigger
              render={
                <SidebarMenuAction
                  showOnHover
                  aria-label={item.label}
                  className={offset}
                  onClick={item.onSelect}
                />
              }
            >
              {item.icon}
            </TooltipTrigger>
            <TooltipContent>{item.label}</TooltipContent>
          </Tooltip>
        ))}
        <RowActionsMenu items={menu} />
      </MotionItem>
      <ContextMenuContent className="min-w-48">
        <RowMenuItems items={menu} kind="context" />
      </ContextMenuContent>
    </ContextMenu>
  );
}
