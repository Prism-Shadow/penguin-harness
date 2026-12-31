/**
 * The list's first heading: what the list groups by, the create button and the list options
 * (search, grouping, sort). The search opens in place of the label; Escape, the clear button and
 * leaving it empty close it. Later sections have the label alone (SectionHeading). Every heading
 * sticks (sticky-heads.tsx).
 */
import {
  FolderPlusIcon,
  PlusIcon,
  SearchIcon,
  SlidersIcon,
  SquarePenIcon,
} from "kubai-icons-react/line";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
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
import { ShortcutKeys } from "../dock";

/** A section's label, muted and small. */
function HeadingLabel({ label }: { label: string }) {
  return (
    <SidebarGroupLabel render={<h2 />} className="h-7 min-w-0 flex-1">
      {label}
    </SidebarGroupLabel>
  );
}

/** A later section's heading (a machine's name): the label alone. */
export function SectionHeading({ label }: { label: string }) {
  return (
    <div
      data-session-list-head
      className={cn("flex h-8 min-w-0 items-center pt-1 pointer-coarse:h-11", LIST_HEAD_STICKY)}
    >
      <HeadingLabel label={label} />
    </div>
  );
}

export function renderMainListHeader(scope: MainSidebarState, label: string) {
  const {
    navigate,
    currentProjectId,
    groupMode,
    sortMode,
    searchOpen,
    setSearchOpen,
    searchInputRef,
    searchQuery,
    setSearchQuery,
    canDrag,
    setGroupMode,
    setSortMode,
    closeSearch,
    newChat,
    newEntity,
    newEntityLabel,
    addWorkspace,
    onNavigate,
  } = scope;
  /**
   * What gets created follows the grouping: an Agent, a folder picked as in the draft and there at
   * once as a group, or by time a new conversation.
   */
  const create =
    newEntity === "agent" ? (
      <ListIconButton
        touch
        label={newEntityLabel}
        onClick={() => {
          navigate("/agents", { state: { create: true } });
          onNavigate?.();
        }}
      >
        <LineIcon icon={PlusIcon} />
      </ListIconButton>
    ) : newEntity === "chat" ? (
      <ListIconButton touch label={newEntityLabel} onClick={() => newChat()}>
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
          <ListIconButton
            touch
            label={newEntityLabel}
            aria-haspopup="dialog"
            aria-expanded={finderOpen}
            onClick={toggle}
          >
            <LineIcon icon={FolderPlusIcon} />
          </ListIconButton>
        )}
      />
    );
  return (
    // h-8 pt-1: a compact row and 1 unit for the search field's focus ring, which the scroller
    // would clip. The half unit at the side puts the controls on the centre lines of the rows'
    // marks.
    <div
      data-session-list-head
      className={cn(
        "flex h-8 min-w-0 items-center gap-1 pt-1 pointer-coarse:h-11",
        LIST_HEAD_STICKY,
        "pe-2.5 pointer-coarse:pe-2",
      )}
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
            size="sm"
            touch
            className="min-w-0 flex-1"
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
          <HeadingLabel label={label} />
        )}
      </CrossFade>
      {create}
      {/* It keeps its open state itself: held in the sidebar's, opening it renders the whole list. */}
      <DropdownMenu>
        <DropdownMenuTrigger render={<ListIconButton touch label={S.chat.listSettings} />}>
          <LineIcon icon={SlidersIcon} />
        </DropdownMenuTrigger>
        {/* Closing on the search row hands the focus to the field it opened, not back to this
            button: a field left empty closes on blur. */}
        <DropdownMenuContent
          align="end"
          className="w-52"
          finalFocus={() => searchInputRef.current ?? true}
        >
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => setSearchOpen(true)}>
              <LineIcon icon={SearchIcon} />
              <span className="min-w-0 flex-1">{S.chat.searchSessions}</span>
              <ShortcutKeys id="sessions.search" />
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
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
    </div>
  );
}
