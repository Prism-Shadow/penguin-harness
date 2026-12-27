/**
 * The sidebar Apps group lists the current Project’s open app pages in this window.
 * Opening a running row selects its workspace page, whether it renders a native route, a
 * contributed iframe or an Agent workbench. A row is a tab: its × closes the app, and its menu
 * (the "more" button the hover shows, or a right-click) holds full screen and reload. A
 * workbench docked in another chat can also move here. Leaving an app's window for another page
 * keeps the app running, and its row brings the window back. While an app sounds, or is muted,
 * its row wears a speaker before the × that mutes or unmutes it (lib/app-audio.ts). Ordering is
 * by drag or the group's
 * sort; what manages a workbench itself (version history, download, removal) lives in its Agent's
 * settings, on the Workbenches sub-page.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  APP_ROW_ICON_PX,
  AppFaviconIcon,
  AppRow,
  Fold,
  SidebarListHeader,
  SidebarControl,
  SearchInput,
  Dropdown,
  Menu,
  MenuRadioItem,
  GlyphIcon,
  ICONS,
  ICON_SIZE,
  type RowActionItem,
} from "@prismshadow/penguin-ui";
import {
  PAGE_DRAG_TYPE,
  S,
  appArtOfEntry,
  appIdOf,
  reloadPage,
  setAppMuted,
  useAppAudioOf,
  useNarrow,
  usePageWorkspace,
  useProject,
} from "@prismshadow/penguin-web/internal";

import { useSidebarApps, type SidebarAppRow } from "./use-sidebar-apps";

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

export function MainSidebarApps({ onNavigate }: { onNavigate?: () => void }) {
  const workspace = usePageWorkspace();
  const narrow = useNarrow();
  const { rows } = useSidebarApps(workspace?.layout.pages);
  const projectId = useProject().currentProject?.projectId ?? null;
  const audioOf = useAppAudioOf(projectId, rows.length > 0);
  const navigate = useNavigate();
  const [folded, setFolded] = useState(readFolded);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [sorting, setSorting] = useState(false);
  const [sort, setSort] = useState<"default" | "name" | "recent">("default");
  const list = useRef<HTMLUListElement>(null);
  const activeId = workspace?.current?.id;
  const activeAppKey = rows.find((row) => row.page.id === activeId)?.key;
  useLayoutEffect(() => {
    // Reveal a newly selected app in the sidebar, including when it opens from the App Center.
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [activeAppKey]);
  if (!workspace || rows.length === 0) return null;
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
  const menuOf = (row: SidebarAppRow, moveHere?: () => void): RowActionItem[] => [
    ...(moveHere
      ? [
          {
            id: "move-here",
            label: S.sidebarApps.moveHere,
            glyph: ICONS.panelRight,
            onSelect: () => {
              moveHere();
              onNavigate?.();
            },
          },
        ]
      : []),
    {
      id: "fullscreen",
      label: S.sidebarApps.fullScreen,
      glyph: ICONS.cornersOut,
      onSelect: () => {
        workspace.fullScreen(row.page);
        onNavigate?.();
      },
    },
    {
      id: "reload",
      label: S.sidebarApps.reload,
      glyph: ICONS.refresh,
      onSelect: () => reloadPage(row.page.id),
    },
  ];
  return (
    <nav aria-label={S.sidebarApps.title}>
      <SidebarListHeader
        label={S.sidebarApps.title}
        searching={searching}
        fold={{
          open: !folded,
          toggle: () => {
            writeFolded(!folded);
            setFolded(!folded);
          },
        }}
      >
        {searching ? (
          <SearchInput
            icon
            alwaysClearable
            autoFocus
            className="min-w-0 flex-1"
            aria-label={S.sidebarApps.search}
            placeholder={S.sidebarApps.search}
            clearLabel={S.chat.searchClear}
            value={query}
            onChange={setQuery}
            onClear={endSearch}
          />
        ) : (
          <SidebarControl
            glyph={ICONS.search}
            label={S.sidebarApps.search}
            onClick={() => setSearching(true)}
          />
        )}
        <Dropdown
          open={sorting}
          setOpen={setSorting}
          portal={{ direction: "down", align: "right" }}
          menuClass="w-44"
          button={
            <SidebarControl
              glyph={ICONS.slidersHorizontal}
              label={S.sidebarApps.sort}
              aria-haspopup="menu"
              aria-expanded={sorting}
              onClick={() => setSorting(!sorting)}
            />
          }
        >
          <Menu label={S.sidebarApps.sort}>
            {(["default", "name", "recent"] as const).map((value) => (
              <MenuRadioItem
                key={value}
                label={S.sidebarApps.order[value]}
                checked={sort === value}
                onSelect={() => {
                  setSort(value);
                  setSorting(false);
                }}
              />
            ))}
          </Menu>
        </Dropdown>
        <SidebarControl
          glyph={ICONS.gear}
          label={S.sidebarApps.manage}
          onClick={() => go("/plugins")}
        />
      </SidebarListHeader>
      <Fold open={!folded || searching}>
        {visible.length === 0 && (
          <p className="px-2.5 pt-2 text-xs text-fg-muted">{S.sidebarApps.noMatches}</p>
        )}
        <ul ref={list} aria-label={S.sidebarApps.title} className="space-y-px pt-0.5">
          {visible.map((row) => {
            const docked = workspace.otherWorkbenchDock(row.page);
            const state = docked ? S.sidebarApps.runningIn(docked.title) : S.appCenter.running;
            const name = S.sidebarApps.rowName(row.title, row.agentName, state);
            const audio = audioOf(row.key);
            return (
              <AppRow
                key={row.key}
                appKey={row.key}
                drag={{
                  draggable: true,
                  onDragStart(event) {
                    event.dataTransfer.setData(PAGE_DRAG_TYPE, row.page.id);
                    event.dataTransfer.effectAllowed = "move";
                  },
                  onDragOver(event) {
                    if (sort === "default" && event.dataTransfer.types.includes(PAGE_DRAG_TYPE))
                      event.preventDefault();
                  },
                  onDrop(event) {
                    const id = event.dataTransfer.getData(PAGE_DRAG_TYPE);
                    if (sort === "default" && rows.some((item) => item.page.id === id)) {
                      event.preventDefault();
                      workspace.reorder(id, row.page.id);
                    }
                  },
                }}
                icon={
                  // The app's artwork on a disc of its tile, as a browser tab wears its favicon:
                  // the App Center tile at a row's size. The row's own fill says which app is on
                  // screen, not the mark.
                  <AppFaviconIcon
                    appId={appIdOf(row)}
                    art={appArtOfEntry(row)}
                    image={row.icon}
                    colorImage={row.colorIcon}
                    size={APP_ROW_ICON_PX}
                  />
                }
                name={row.title}
                suffix={
                  docked && (
                    <span className="flex max-w-16 items-center gap-1 text-xs md:max-w-24">
                      {narrow && <GlyphIcon d={ICONS.arrowLeftCentered} size={ICON_SIZE.rowMark} />}
                      <span className="truncate">
                        {narrow ? docked.title : S.sidebarApps.returnTo(docked.title)}
                      </span>
                    </span>
                  )
                }
                // Include the destination in the name even when the suffix is truncated.
                {...(name !== row.title ? { label: name } : {})}
                active={activeAppKey === row.key}
                running
                build={row.build}
                {...(audio !== null &&
                  projectId !== null && {
                    audio: {
                      state: audio,
                      label: audio === "muted" ? S.appAudio.unmute : S.appAudio.mute,
                      onToggle: () => setAppMuted(projectId, row.key, audio !== "muted"),
                    },
                  })}
                menuActions={menuOf(row, docked?.moveHere)}
                moreLabel={S.chat.moreActions}
                closeLabel={S.common.close}
                onOpen={() => open(row)}
                onClose={() => {
                  workspace.close(row.page.id);
                  onNavigate?.();
                }}
              />
            );
          })}
        </ul>
      </Fold>
    </nav>
  );
}
