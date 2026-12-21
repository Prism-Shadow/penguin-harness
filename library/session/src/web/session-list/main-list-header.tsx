/**
 * The list's first section heading, on the kit's sidebar group label: what the first section is
 * (its machine, the directory its folders live in, or what the list groups by), and after it the
 * list's two quiet controls — the mode's create button (a new folder, by default) and the list
 * options (a `DropdownMenu`: search the chats, then the grouping and the sort as radio groups).
 * The later sections' headings are the same label with no controls (SectionHeading).
 *
 * The search opens in place of the label, as the kit's `SearchInput`, so it costs no extra row;
 * the options menu's first row and the `sessions.search` shortcut open it. Escape and the clear
 * button close it and drop the filter: in a box with text the kit's own Escape empties it (and its
 * `onClear` closes), in an empty box Escape closes, and leaving an empty box closes it too.
 *
 * Every heading sticks to the top of the sidebar's scroller, on the sidebar's fill, so the
 * controls stay in reach while the first section is on screen (sticky-heads.tsx).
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
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  SearchInput,
  SidebarGroupLabel,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import {
  CommandKbd,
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

/** What a section heading names: its label, and its whole value when the label shortens it. */
export interface HeadingText {
  label: string;
  title: string | null;
}

/** A section's label, muted and small; the whole value it shortens shows on hover. */
function HeadingLabel({ label, title }: HeadingText) {
  const text = (
    <SidebarGroupLabel render={<h2 />} className="min-w-0 flex-1">
      {label}
    </SidebarGroupLabel>
  );
  if (title === null) return text;
  return (
    <Tooltip>
      <TooltipTrigger render={text} />
      <TooltipContent side="bottom" align="start" className="max-w-80 break-all">
        {title}
      </TooltipContent>
    </Tooltip>
  );
}

/** A later section's heading: the label alone, a little apart from the section above. */
export function SectionHeading(text: HeadingText) {
  return (
    <div
      data-session-list-head
      className={cn("mt-3 flex h-9 min-w-0 items-center pt-1", LIST_HEAD_STICKY)}
    >
      <HeadingLabel {...text} />
    </div>
  );
}

export function renderMainListHeader(scope: MainSidebarState, heading: HeadingText) {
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
  } = scope;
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
          <HeadingLabel {...heading} />
        )}
      </CrossFade>
      {create}
      <DropdownMenu open={listSettingsOpen} onOpenChange={setListSettingsOpen}>
        <DropdownMenuTrigger render={<ListIconButton label={S.chat.listSettings} />}>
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
              <DropdownMenuShortcut>
                <CommandKbd id="sessions.search" />
              </DropdownMenuShortcut>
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
