/**
 * The pinned sidebar's column, the kit's sidebar block (sidebar-07 in shadcn/ui's numbering):
 *
 *   SidebarHeader   the switcher, one row naming the current Project (company mode: the
 *                   organization), its menu ending with the work mode; outside the desktop
 *                   window, whose top strip carries its own, the SidebarTrigger before it
 *   SidebarGroup    the nav: plain rows of one SidebarMenu — New chat, the main nav's pages
 *                   (Agents, the App Center, and whatever a module contributes), Search — whose
 *                   current row is one soft fill sliding between them (`indicator="soft"`)
 *   SidebarContent  the Session list, or company mode's rows and lists
 *   SidebarFooter   the account's row (account-footer.tsx), which opens the account menu
 *
 * The fixed block never scrolls and no entry in it can be starred, dragged or folded away
 * (PRFC-0033). Company mode has no New chat or Search — a channel is made rarely, from the
 * channel list's own header — and its rows scroll with its lists, so it has no fixed block. The
 * scroll area is one find-in-page region (components/find/). The column paints no fill of its
 * own: the kit's Sidebar (or, on a phone, its sheet) does.
 */
import type { ReactNode, RefObject } from "react";
import {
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
  Tooltip,
  TooltipContent,
  TooltipTrigger,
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
import { SidebarToggle } from "../window-chrome";
import { useSwapFade } from "../../lib/swap-fade";
import { SidebarAccountFooter } from "./account-footer";

/**
 * The column's root. Switching the work mode swaps its sections, header and nav in one commit;
 * the root fades the new set in on that same commit, so what left goes under the incoming fade
 * (lib/swap-fade.ts). It keys on the mode the frame renders, not on the shell's column state,
 * which flips first while the route that swaps the sections is still loading.
 */
function ModeFrame({
  rootRef,
  modeKey,
  children,
}: {
  rootRef: RefObject<HTMLDivElement | null>;
  modeKey: string;
  children: ReactNode;
}) {
  useSwapFade(rootRef, modeKey);
  return (
    <div ref={rootRef} className="flex min-h-0 w-full flex-1 flex-col">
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
    renderSections,
    inCompany,
    rootRef,
    canDrag,
    newChat,
    switchMode,
    navEntries,
    renderNavEntry,
    footer,
    onNavigate,
    onCollapse,
    initialSearchOpen,
  } = scope;
  const dialogs = renderMainSessionDialogs(scope);
  const mainSessionList = renderMainSessionList(scope);

  /**
   * A control row of the nav (New chat, Search): a Kubai line icon and its name, the shortcut in
   * its hint, which is all the hint says beyond the visible name.
   */
  const controlRow = (
    key: string,
    icon: typeof SquarePenIcon,
    label: string,
    shortcut: ReactNode,
    onClick: () => void,
    active = false,
  ) => (
    <SidebarMenuItem key={key}>
      <Tooltip>
        <TooltipTrigger
          render={
            <SidebarMenuButton
              size="compact"
              isActive={active}
              aria-current={active ? "page" : undefined}
              onClick={onClick}
            />
          }
        >
          <ControlIcon icon={icon} />
          <span>{label}</span>
        </TooltipTrigger>
        <TooltipContent side="right">
          {label} {shortcut}
        </TooltipContent>
      </Tooltip>
    </SidebarMenuItem>
  );

  /**
   * The fixed block, one `nav` that never scrolls: New chat (lit while the draft is the page on
   * screen), the main nav's pages, then Search, which opens the search palette on All. Company mode has
   * none (its rows scroll with its lists).
   */
  const fixedNav: ReactNode | undefined = inCompany ? undefined : (
    <SidebarGroup className="pb-0">
      <nav aria-label={S.nav.mainNav}>
        <SidebarMenu indicator="soft" compact>
          {controlRow(
            "new-chat",
            SquarePenIcon,
            S.chat.newSessionMenu,
            <CommandKbd id="chat.new" />,
            () => newChat(),
            activeSessionId === DRAFT_SESSION_ID,
          )}
          {navEntries.map(renderNavEntry)}
          {controlRow("search", SearchIcon, S.nav.search, <CommandKbd id="search.open" />, () => {
            // Opens the search palette on All; a second click leaves it open (never a toggle).
            openPalette();
            onNavigate?.();
          })}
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
  const frame = (
    <ModeFrame rootRef={rootRef} modeKey={modeKey}>
      {(onCollapse || headerSections.length > 0) && (
        // In the desktop window the strip above is the pane header's row, so this one is as tall
        // as its switcher; in a browser it is that row, with the toggle in it.
        <SidebarHeader className={onCollapse ? undefined : "min-h-0! pb-0"}>
          <div className="flex min-w-0 items-center gap-1">
            {/* Half a unit in, so its centre is the rail's centre line, where the rail's own
                toggle stands: folding leaves the control in place. */}
            {onCollapse && <SidebarToggle side="right" className="ms-0.5" />}
            <div className="min-w-0 flex-1">
              {headerSections.map(({ id, section: { Full } }) => (
                <Full
                  key={id}
                  {...(onNavigate ? { onNavigate } : {})}
                  {...(modeGroup ? { modes: modeGroup } : {})}
                />
              ))}
            </div>
          </div>
        </SidebarHeader>
      )}
      {fixedNav}
      <SidebarContent data-find-region="sessions" className="relative overflow-x-clip px-2 pb-2">
        {/* Company mode's rows (the organization's pages) at the top of the scroll area, above its
            channel list: plain rows that scroll with the lists under them. */}
        {inCompany && navEntries.length > 0 && (
          <nav aria-label={S.nav.mainNav} className="pt-2">
            <SidebarMenu indicator="soft" compact>
              {navEntries.map(renderNavEntry)}
            </SidebarMenu>
          </nav>
        )}
        {inCompany ? (
          renderSections("body")
        ) : (
          <MainSidebarFragments.Provider value={{ sessionList: mainSessionList }}>
            {sectionsIn(sections, "dev", "body").map(({ id, section: { Full } }) => (
              <Full key={id} {...(onNavigate ? { onNavigate } : {})} />
            ))}
          </MainSidebarFragments.Provider>
        )}
      </SidebarContent>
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
