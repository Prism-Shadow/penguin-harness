/**
 * The app's sidebar, the kit's sidebar block (sidebar-07 in shadcn/ui's numbering), one column open
 * and folded (fold-row.tsx):
 *
 *   SidebarHeader   the switcher, one row naming the current Project (company mode: the
 *                   organization), its menu ending with the work mode
 *   SidebarGroup    the nav: plain rows of one SidebarMenu — New chat, the main nav's pages
 *                   (Agents, the App Center, and whatever a module contributes), Search — whose
 *                   current row is one light fill sliding between them (`indicator`)
 *   SidebarContent  the open apps and the Session list, or company mode's lists; folded, the
 *                   apps' and company's rows stay as their icons, and conversations, which have
 *                   none, are gone
 *   SidebarFooter   the account's row (account-footer.tsx), which opens the account menu, then help,
 *                   the archived chats and Settings; folded, these three stand above the picture
 *
 * The header, the nav and the account's row are in both states, and their icons never move: what
 * only the open sidebar shows comes after them. That fixed block never scrolls and no entry in it
 * can be starred, dragged or folded away (PRFC-0033). Company mode has no New chat or Search — a
 * channel is made rarely, from the channel list's own header. The scroll area is one find-in-page
 * region (components/find/). The column paints no fill of its own: the window's chrome (or, on a
 * phone, the kit's sheet) does.
 */
import { cloneElement, useLayoutEffect, type ReactNode, type RefObject } from "react";
import {
  ContextMenuTrigger,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  cn,
} from "@prismshadow/penguin-kit";
import { SearchIcon, SquarePenIcon } from "kubai-icons-react/line";
import {
  DRAFT_SESSION_ID,
  MainSidebarFragments,
  renderMainSessionDialogs,
  renderMainSessionList,
} from "@prismshadow/penguin-library-session/web";
import { sectionsIn } from "../../lib/sidebar-modes";
import { S } from "../../lib/strings";
import { openPalette } from "../../lib/palette/palette-store";
import type { MainSidebarView } from "./main-navigation";
import { ControlIcon } from "./nav-icon";
import { CommandKbd } from "../../components/ui/chord-kbd";
import { ROW_MENU_MARK, RowContextMenu, pageMenu } from "../../components/ui/session-row-menu";
import { opensInOwnWindow } from "../../lib/account-menu";
import { useSwapFade } from "../../lib/swap-fade";
import { SidebarAccountFooter } from "./account-footer";
import { OpenOnly, SIDEBAR_ROW, RowFill } from "./fold-row";

/** The New chat page. */
const DRAFT_PATH = `/chat/${DRAFT_SESSION_ID}`;

/** Where the list was last left, and in which work mode. */
let left = { modeKey: "", top: 0 };

/**
 * The column is mounted afresh when it comes back from Settings: its list is scrolled to where it
 * was left before the first frame.
 */
function useListPlace(rootRef: RefObject<HTMLDivElement | null>, modeKey: string) {
  useLayoutEffect(() => {
    const list = rootRef.current?.querySelector<HTMLElement>('[data-slot="sidebar-content"]');
    if (!list) return;
    if (left.modeKey === modeKey && left.top > 0) {
      // Beside the folded column it waits for the list (web-app/shell-fold.tsx).
      if (list.closest('[data-sidebar="collapsed"]') && list.querySelector("[data-list]"))
        list.dataset.place = String(left.top);
      else list.scrollTop = left.top;
    }
    return () => {
      left = { modeKey, top: Number(list.dataset.place ?? list.scrollTop) };
    };
  }, [rootRef, modeKey]);
}

/**
 * The column's root. Switching the work mode swaps its sections, header and nav in one commit;
 * the root fades the new set in on that same commit, so what left goes under the incoming fade
 * (lib/swap-fade.ts). It keys on the mode the frame renders, not on the shell's column state,
 * which flips first while the route that swaps the sections is still loading.
 */
function ModeFrame({
  rootRef,
  modeKey,
  inCompany,
  children,
}: {
  rootRef: RefObject<HTMLDivElement | null>;
  modeKey: string;
  inCompany: boolean;
  children: ReactNode;
}) {
  useSwapFade(rootRef, modeKey);
  useListPlace(rootRef, modeKey);
  return (
    <div
      ref={rootRef}
      // Folded, a company's channels and desks stay as icons: a low window gives them the room of
      // the foot's (window-chrome.css).
      data-company-column={inCompany ? "" : undefined}
      className="flex min-h-0 w-full flex-1 flex-col"
    >
      {children}
    </div>
  );
}

export function renderMainSidebarFrame(scope: MainSidebarView) {
  const {
    locale,
    activeSessionId,
    sections,
    modeKey,
    offeredModes,
    inCompany,
    sessionVia,
    rootRef,
    canDrag,
    newChat,
    switchMode,
    navEntries,
    renderNavEntry,
    footer,
    onNavigate,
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
        size="compact"
        className={cn(SIDEBAR_ROW, ROW_MENU_MARK)}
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
    const content = (
      <RowFill icon={<ControlIcon icon={icon} />}>
        <span>{label}</span>
      </RowFill>
    );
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
  const fixedNav: ReactNode = (!inCompany || navEntries.length > 0) && (
    <SidebarGroup className="pt-0.5 pb-0">
      <nav aria-label={S.nav.mainNav}>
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
          {/* From `md` up the search is a button on the window's top row (window-chrome.tsx). */}
          {!inCompany &&
            onNavigate !== undefined &&
            controlRow(
              "search",
              SearchIcon,
              S.nav.search,
              <CommandKbd id="search.open" />,
              () => {
                // Opens the search palette on All; a second click leaves it open (never a toggle).
                openPalette();
                onNavigate();
              },
              { opensWindow: true },
            )}
        </SidebarMenu>
      </nav>
    </SidebarGroup>
  );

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

  const headerSections = sectionsIn(sections, modeKey, "header");
  const bodySections = sectionsIn(sections, modeKey, "body");
  const lists = bodySections.map(({ id, section }) => {
    const list = <section.Full key={id} {...(onNavigate ? { onNavigate } : {})} />;
    return section.foldsInPlace === true ? (
      list
    ) : (
      <OpenOnly key={id} data-list="">
        {list}
      </OpenOnly>
    );
  });
  const frame = (
    <ModeFrame rootRef={rootRef} modeKey={modeKey} inCompany={inCompany}>
      {headerSections.length > 0 && (
        <SidebarHeader className="min-h-0! gap-0 pb-0 md:pt-0">
          {headerSections.map(({ id, section: { Full } }) => (
            <Full
              key={id}
              {...(onNavigate ? { onNavigate } : {})}
              {...(modeGroup ? { modes: modeGroup } : {})}
            />
          ))}
        </SidebarHeader>
      )}
      {fixedNav}
      <div className="relative mt-1.5 flex min-h-0 flex-1 flex-col">
        <SidebarContent
          data-fold-rows=""
          data-find-region="sessions"
          className="main-lists relative overflow-x-clip px-2 pb-2"
        >
          {inCompany ? (
            lists
          ) : (
            <MainSidebarFragments.Provider value={{ sessionList: mainSessionList }}>
              {lists}
            </MainSidebarFragments.Provider>
          )}
        </SidebarContent>
      </div>
      <SidebarAccountFooter {...footer} />
      {dialogs}
      {sections.map(({ id, section: { Overlays } }) => (Overlays ? <Overlays key={id} /> : null))}
    </ModeFrame>
  );
  return sections.reduceRight<ReactNode>(
    (inner, { id, mode, section: { Scope } }) =>
      Scope ? (
        <Scope
          key={id}
          current={mode === modeKey}
          canDrag={canDrag}
          rootRef={rootRef}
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
