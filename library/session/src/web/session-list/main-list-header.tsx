/**
 * The list's header, on the kit's sidebar group: the label (what the list groups by) is the
 * fold's `CollapsibleTrigger`, and after it the list's controls — search, the list options
 * (grouping and sort, as radio groups in one `DropdownMenu`) and the mode's create button.
 *
 * The search opens in place of the label, as the kit's `SearchInput`, so it costs no extra row.
 * Escape and the clear button close it and drop the filter: in a box with text the kit's own
 * Escape empties it (and its `onClear` closes), in an empty box Escape closes, and leaving an
 * empty box closes it too.
 *
 * The header sticks to the top of the sidebar's scroller, on the sidebar's fill, so the search,
 * the options and the create button stay in reach however far the list has scrolled
 * (sticky-heads.tsx).
 */
import {
  ChevronDownIcon,
  FolderPlusIcon,
  PlusIcon,
  SearchIcon,
  SlidersIcon,
  SquarePenIcon,
} from "kubai-icons-react/line";
import {
  CollapsibleTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SearchInput,
  SidebarGroupLabel,
  cn,
} from "@prismshadow/penguin-kit";
import {
  GROUP_MODE_ICONS,
  LineIcon,
  ListIconButton,
  S,
  SORT_MODE_ICONS,
} from "@prismshadow/penguin-web/internal";
import type { GroupMode } from "@prismshadow/penguin-web/internal";
import { WorkspaceSelect } from "@prismshadow/penguin-web/internal-hub";

import type { MainSidebarState } from "./main-sidebar-controller";
import { LIST_HEAD_STICKY } from "./sticky-heads";
import { CrossFade } from "./list-motion";

export function renderMainListHeader(scope: MainSidebarState) {
  const {
    navigate,
    currentProjectId,
    groupMode,
    sortMode,
    searchOpen,
    setSearchOpen,
    searchInputRef,
    searchTitle,
    searchQuery,
    setSearchQuery,
    listSettingsOpen,
    setListSettingsOpen,
    canDrag,
    setGroupMode,
    setSortMode,
    closeSearch,
    newChat,
    newEntity,
    newEntityLabel,
    addWorkspace,
    onNavigate,
    listFolded,
  } = scope;
  const open = !listFolded || searchOpen;
  /*
   * Mode-dependent create: what gets created follows the grouping. Agent grouping opens the
   * Agents page's create dialog (route state); workspace grouping opens the same directory
   * finder the draft's picker uses, and the picked directory registers as a group at once;
   * time buckets are nothing to create into, so that mode starts a plain new conversation.
   */
  const create =
    newEntity === "agent" ? (
      <ListIconButton
        label={newEntityLabel}
        onClick={() => {
          navigate("/agents", { state: { create: true } });
          onNavigate?.();
        }}
      >
        <LineIcon icon={PlusIcon} />
      </ListIconButton>
    ) : newEntity === "chat" ? (
      <ListIconButton label={newEntityLabel} onClick={() => newChat()}>
        <LineIcon icon={SquarePenIcon} />
      </ListIconButton>
    ) : (
      <WorkspaceSelect
        // Remount per Project: the finder caches its listing for its lifetime, so a
        // long-lived one would show the previous Project's directories after a switch.
        key={currentProjectId ?? "no-project"}
        projectId={currentProjectId ?? ""}
        workspace=""
        onChange={addWorkspace}
        // The sidebar's + is where a workspace is created, so it is where the machine is chosen.
        chooseMachine
        clearable={false}
        trigger={(finderOpen, toggle) => (
          <ListIconButton label={newEntityLabel} aria-expanded={finderOpen} onClick={toggle}>
            <LineIcon icon={FolderPlusIcon} />
          </ListIconButton>
        )}
      />
    );
  return (
    // h-9 pt-1: the controls sit in the lower row (h-8) and the 1 unit above holds the search
    // field's focus ring, which the sidebar's scroller would otherwise clip at its top edge.
    <div
      data-session-list-head
      className={cn("flex h-9 min-w-0 items-center gap-1 pt-1", LIST_HEAD_STICKY)}
    >
      {/* The label and the search field trade places in one spot, cross-fading. */}
      <CrossFade
        swapKey={searchOpen}
        className="min-w-0 flex-1"
        layerClassName="flex items-center gap-1"
      >
        {searchOpen ? (
          <SearchInput
            ref={searchInputRef}
            autoFocus
            className="h-7 min-w-0 flex-1"
            value={searchQuery}
            onValueChange={setSearchQuery}
            onClear={closeSearch}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing && searchQuery === "") {
                e.preventDefault();
                e.stopPropagation();
                closeSearch();
              }
            }}
            onBlur={() => {
              if (searchQuery === "") closeSearch();
            }}
            placeholder={S.chat.searchSessionsPlaceholder}
            aria-label={S.chat.searchSessions}
          />
        ) : (
          <>
            <SidebarGroupLabel
              render={<CollapsibleTrigger />}
              className="-ms-2 min-w-0 flex-1 gap-1 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            >
              <span className="truncate">{S.chat.sessionListByMode[groupMode]}</span>
              <LineIcon
                icon={ChevronDownIcon}
                box={14}
                className={cn("motion-chevron", !open && "-rotate-90")}
              />
            </SidebarGroupLabel>
            <ListIconButton
              label={S.chat.searchSessions}
              tooltip={searchTitle}
              onClick={() => setSearchOpen(true)}
            >
              <LineIcon icon={SearchIcon} />
            </ListIconButton>
          </>
        )}
      </CrossFade>
      <DropdownMenu open={listSettingsOpen} onOpenChange={setListSettingsOpen}>
        <DropdownMenuTrigger render={<ListIconButton label={S.chat.listSettings} />}>
          <LineIcon icon={SlidersIcon} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{S.chat.groupModeSection}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={groupMode}
              onValueChange={(value) => setGroupMode(value as GroupMode)}
            >
              {(
                [
                  ["workspace", S.chat.groupByWorkspace],
                  ["agent", S.chat.groupByAgent],
                  ["time", S.chat.groupByTime],
                ] as const
              ).map(([mode, label]) => (
                <DropdownMenuRadioItem key={mode} value={mode} closeOnClick>
                  <LineIcon icon={GROUP_MODE_ICONS[mode]} />
                  <span>{label}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>{S.chat.sortModeSection}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={sortMode}
              onValueChange={(value) => setSortMode(value as typeof sortMode)}
            >
              {/* Manual order is offered only where a drag can actually happen (see canDrag). */}
              {canDrag && (
                <DropdownMenuRadioItem value="manual" closeOnClick>
                  <LineIcon icon={SORT_MODE_ICONS.manual} />
                  <span>{S.chat.sortManual}</span>
                </DropdownMenuRadioItem>
              )}
              <DropdownMenuRadioItem value="recent" closeOnClick>
                <LineIcon icon={SORT_MODE_ICONS.recent} />
                <span>{S.chat.sortRecent}</span>
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {create}
    </div>
  );
}
