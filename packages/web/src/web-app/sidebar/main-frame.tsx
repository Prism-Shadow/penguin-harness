import { cloneElement, type ReactNode } from "react";
import {
  ContextMenuTrigger,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@prismshadow/penguin-kit";
import { SearchIcon, SquarePenIcon } from "kubai-icons-react/line";
import {
  DRAFT_SESSION_ID,
  MainSidebarFragments,
  renderMainSessionDialogs,
  renderMainSessionList,
} from "@prismshadow/penguin-library-session/web";
import { SidebarListBeside, SidebarPartBeside } from "../../kit-beside/sidebar-list";
import { sectionsIn } from "../../lib/sidebar-modes";
import { SidebarFrame } from "@prismshadow/penguin-ui";
import { S } from "../../lib/strings";
import { openPalette } from "../../lib/palette/palette-store";
import type { MainSidebarView } from "./main-navigation";
import { ControlIcon } from "./nav-icon";
import { CommandKbd } from "../../components/ui/chord-kbd";
import { ROW_MENU_MARK, RowContextMenu, pageMenu } from "../../components/ui/session-row-menu";
import { opensInOwnWindow } from "../../lib/account-menu";

/** The New chat page. */
const DRAFT_PATH = `/chat/${DRAFT_SESSION_ID}`;

export function renderMainSidebarFrame(
  scope: MainSidebarView & { onCollapse: (() => void) | undefined; initialSearchOpen: boolean },
) {
  const {
    locale,
    activeSessionId,
    sections,
    modeKey,
    offeredModes,
    inCompany,
    sessionVia,
    rootRef,
    collapseTitle,
    canDrag,
    newChat,
    switchMode,
    navEntries,
    renderNavEntry,
    accountRow,
    onNavigate,
    onCollapse,
    initialSearchOpen,
  } = scope;
  const dialogs = renderMainSessionDialogs(scope);
  const mainSessionList = renderMainSessionList(scope);
  /**
   * A control row of the nav (New chat, Search): a Kubai line icon and its name, the shortcut in
   * its hint, which is all the hint says beyond the visible name. `page` is the page it opens, for
   * its right-click menu; Search opens none, and has no menu.
   */
  const controlRow = (
    key: string,
    icon: typeof SquarePenIcon,
    label: string,
    shortcut: ReactNode,
    onClick: () => void,
    {
      active = false,
      page,
      opensWindow = false,
    }: { active?: boolean; page?: string; opensWindow?: boolean } = {},
  ) => {
    const button = (
      <SidebarMenuButton
        icon={<ControlIcon icon={icon} />}
        size="compact"
        className={ROW_MENU_MARK}
        isActive={active}
        aria-current={active ? "page" : undefined}
        aria-haspopup={opensWindow ? "dialog" : undefined}
        tooltip={{
          hidden: false,
          children: (
            <>
              {label} {shortcut}
            </>
          ),
        }}
        onClick={onClick}
      />
    );
    const content = <span>{label}</span>;
    return page === undefined ? (
      <SidebarMenuItem key={key}>{cloneElement(button, undefined, content)}</SidebarMenuItem>
    ) : (
      <RowContextMenu key={key} getItems={() => pageMenu(page)}>
        <SidebarMenuItem>
          <ContextMenuTrigger render={button}>{content}</ContextMenuTrigger>
        </SidebarMenuItem>
      </RowContextMenu>
    );
  };

  /**
   * The fixed block, one `nav` that never scrolls: New chat (lit while the draft is the page on
   * screen), the main nav's pages, then Search, which opens the search palette on All. Company
   * mode's is the organization's pages.
   */
  const fixedNav: ReactNode =
    !inCompany || navEntries.length > 0 ? (
      <SidebarPartBeside>
        <SidebarMenu indicator compact>
          {!inCompany &&
            controlRow(
              "new-chat",
              SquarePenIcon,
              S.chat.newSessionMenu,
              <CommandKbd id="chat.new" />,
              () => newChat(),
              {
                active: activeSessionId === DRAFT_SESSION_ID,
                ...(opensInOwnWindow(DRAFT_PATH, { sessionVia }) ? { page: DRAFT_PATH } : {}),
              },
            )}
          {navEntries.map(renderNavEntry)}
          {!inCompany &&
            controlRow(
              "search",
              SearchIcon,
              S.nav.search,
              <CommandKbd id="search.open" />,
              () => {
                // Opens the search palette on All; a second click leaves it open (never a toggle).
                openPalette();
                onNavigate?.();
              },
              { opensWindow: true },
            )}
        </SidebarMenu>
      </SidebarPartBeside>
    ) : undefined;

  /**
   * The work mode, at the end of the switcher's menu: Development | Company, offered only while
   * company mode is available (the admin master switch and the user's own switch both on); the
   * choice persists per user. It says which kind of place the switcher names, and it is a rare
   * switch, so it sits in that menu rather than over the nav. The beta tag rides on Company — the
   * mark stands on the word it qualifies.
   */
  const modeGroup =
    offeredModes.length > 0 ? (
      <DropdownMenuGroup>
        <DropdownMenuLabel>{S.company.workMode}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={modeKey} onValueChange={switchMode}>
          <DropdownMenuRadioItem value="dev" closeOnClick>
            {S.company.modeDev}
          </DropdownMenuRadioItem>
          {offeredModes.map(({ key, title, titleZh, mode }) => (
            <DropdownMenuRadioItem
              key={key}
              value={key}
              closeOnClick
              {...(mode.badge
                ? { "aria-label": `${locale === "zh" ? titleZh : title} · ${mode.badge.name()}` }
                : {})}
            >
              <span className="min-w-0 flex-1">{locale === "zh" ? titleZh : title}</span>
              {mode.badge && <mode.badge.Node />}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
    ) : undefined;

  const headerSections = sectionsIn(sections, modeKey, "header").map(
    ({ id, section: { Full } }) => (
      <Full
        key={id}
        {...(onNavigate ? { onNavigate } : {})}
        {...(modeGroup ? { modes: modeGroup } : {})}
      />
    ),
  );
  const bodySections = sectionsIn(sections, modeKey, "body").map(({ id, section: { Full } }) => (
    <Full key={id} {...(onNavigate ? { onNavigate } : {})} />
  ));

  const frame = (
    <SidebarFrame
      rootRef={rootRef}
      // The scroll area (the Session list, or company mode's rows and lists) is one find-in-page
      // region (components/find/).
      findRegion="sessions"
      {...(onCollapse
        ? {
            collapse: { label: S.nav.collapseSidebar, tooltip: collapseTitle, onClick: onCollapse },
          }
        : {})}
      switcher={<SidebarPartBeside>{headerSections}</SidebarPartBeside>}
      {...(fixedNav === undefined ? {} : { pinned: fixedNav })}
      account={accountRow}
      overlays={
        <>
          {dialogs}
          {sections.map(({ id, section: { Overlays } }) =>
            Overlays ? <Overlays key={id} /> : null,
          )}
        </>
      }
    >
      <SidebarListBeside>
        {inCompany ? (
          bodySections
        ) : (
          <MainSidebarFragments.Provider value={{ sessionList: mainSessionList }}>
            {bodySections}
          </MainSidebarFragments.Provider>
        )}
      </SidebarListBeside>
    </SidebarFrame>
  );
  return sections.reduceRight<ReactNode>(
    (inner, { id, mode, section: { Scope } }) =>
      Scope ? (
        <Scope
          key={id}
          current={mode === modeKey}
          canDrag={canDrag}
          rootRef={rootRef}
          initialSearchOpen={initialSearchOpen}
          {...(onNavigate ? { onNavigate } : {})}
        >
          {inner}
        </Scope>
      ) : (
        inner
      ),
    frame,
  );
}
