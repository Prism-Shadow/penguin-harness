/**
 * The pinned sidebar's column on the kit's Sidebar parts, top to bottom: the work-mode switch
 * (only while company mode is on offer), the switcher row (the fold button and the Project or
 * organization switcher), the fixed block (New chat and the nav's entries), the scroll area
 * (the Session list, or company mode's rows and lists), and the account row at the foot.
 *
 * The fixed block never scrolls and no entry in it can be starred, dragged or folded away
 * (PRFC-0033). Company mode has no New chat — a channel is made rarely, from the channel list's
 * own header — and its rows scroll with its lists, so it has no fixed block. The scroll area is
 * one find-in-page region (components/find/). The column paints no fill of its own: the kit's
 * Sidebar (or, on a phone, its sheet) does.
 */
import type { ReactNode } from "react";
import {
  Button,
  Segmented,
  SegmentedItem,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { PanelLeftCloseIcon, SquarePenIcon } from "kubai-icons-react/line";
import {
  DRAFT_SESSION_ID,
  MainSidebarFragments,
  renderMainSessionDialogs,
  renderMainSessionList,
} from "@prismshadow/penguin-library-session/web";
import { sectionsIn } from "../../lib/sidebar-modes";
import { S } from "../../lib/strings";
import type { MainSidebarView } from "./main-navigation";
import { ControlIcon } from "./nav-icon";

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
    newChatTitle,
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

  /** New chat, then the nav's entries, one run of rows. Company mode has none. */
  const fixedNav: ReactNode | undefined = inCompany ? undefined : (
    <SidebarGroup className="py-0">
      <nav aria-label={S.nav.mainNav}>
        <SidebarMenu>
          <SidebarMenuItem>
            <Tooltip>
              <TooltipTrigger
                render={
                  <SidebarMenuButton
                    isActive={activeSessionId === DRAFT_SESSION_ID}
                    onClick={() => newChat()}
                    className="font-medium"
                  />
                }
              >
                <ControlIcon icon={SquarePenIcon} />
                <span>{S.chat.newSessionMenu}</span>
              </TooltipTrigger>
              {/* The label is on screen: the hint only adds the shortcut, when one is bound. */}
              {newChatTitle !== S.chat.newSessionMenu && (
                <TooltipContent side="right">{newChatTitle}</TooltipContent>
              )}
            </Tooltip>
          </SidebarMenuItem>
          {navEntries.map(renderNavEntry)}
        </SidebarMenu>
      </nav>
    </SidebarGroup>
  );

  /**
   * The work-mode switch, above the switcher: Development | Company. Rendered only while company
   * mode is available (the admin master switch and the user's own switch both on); the choice
   * persists per user. The beta tag rides on Company — the switch is the one control that names
   * the mode, so the mark stands on the word it qualifies.
   */
  const modeSwitch =
    offeredModes.length > 0 ? (
      <Segmented
        aria-label={S.company.workMode}
        value={modeKey}
        onValueChange={switchMode}
        className="w-full"
      >
        <SegmentedItem value="dev" className="flex-1">
          {S.company.modeDev}
        </SegmentedItem>
        {offeredModes.map(({ key, title, titleZh, mode }) => (
          <SegmentedItem
            key={key}
            value={key}
            className="flex-1 gap-1.5"
            {...(mode.badge
              ? { "aria-label": `${locale === "zh" ? titleZh : title} · ${mode.badge.name()}` }
              : {})}
          >
            {locale === "zh" ? titleZh : title}
            {mode.badge && <mode.badge.Node />}
          </SegmentedItem>
        ))}
      </Segmented>
    ) : null;

  const frame = (
    <div ref={rootRef} className="flex min-h-0 w-full flex-1 flex-col">
      <SidebarHeader className="gap-2">
        {modeSwitch}
        <div className="flex min-w-0 items-center gap-1">
          {onCollapse && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={S.nav.collapseSidebar}
                    onClick={onCollapse}
                    className="text-muted-foreground"
                  />
                }
              >
                <ControlIcon icon={PanelLeftCloseIcon} />
              </TooltipTrigger>
              <TooltipContent>{collapseTitle}</TooltipContent>
            </Tooltip>
          )}
          {/* The Project switcher; the organization switcher in company mode. */}
          <div className="min-w-0 flex-1">{renderSections("header")}</div>
        </div>
      </SidebarHeader>
      {fixedNav}
      <SidebarContent data-find-region="sessions" className="relative overflow-x-clip px-2 pb-2">
        {/* Company mode's rows (the organization's pages) at the top of the scroll area, above its
            channel list: plain rows that scroll with the lists under them. */}
        {inCompany && navEntries.length > 0 && (
          <nav aria-label={S.nav.mainNav} className="pt-2">
            <SidebarMenu>{navEntries.map(renderNavEntry)}</SidebarMenu>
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
      <SidebarFooter className="border-t border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>{accountRow}</SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      {dialogs}
      {sections.map(({ id, section: { Overlays } }) => (Overlays ? <Overlays key={id} /> : null))}
    </div>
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
