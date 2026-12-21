/**
 * The pinned sidebar's column, the kit's sidebar block (sidebar-07 in shadcn/ui's numbering):
 *
 *   SidebarHeader   the work-mode Segmented (only while company mode is on offer); the
 *                   SidebarTrigger and the Project or organization switcher
 *   SidebarGroup    the nav: New chat, the column's one Button as the kit's app-shell block has
 *                   it, then SidebarMenu > SidebarMenuItem > SidebarMenuButton (+ SidebarMenuSub)
 *   SidebarContent  the Session list, or company mode's rows and lists
 *   SidebarFooter   the account: NavUser (main-navigation.tsx, user-menu.tsx)
 *
 * The fixed block never scrolls and no entry in it can be starred, dragged or folded away
 * (PRFC-0033). Company mode has no New chat — a channel is made rarely, from the channel list's
 * own header — and its rows scroll with its lists, so it has no fixed block. The scroll area is
 * one find-in-page region (components/find/). The column paints no fill of its own: the kit's
 * Sidebar (or, on a phone, its sheet) does.
 */
import type { ReactNode, RefObject } from "react";
import {
  Button,
  Segmented,
  SegmentedItem,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { SquarePenIcon } from "kubai-icons-react/line";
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
import { CommandKbd } from "../../components/ui/chord-kbd";
import { SidebarToggle } from "../window-chrome";
import { useSwapFade } from "../../lib/swap-fade";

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
    accountRow,
    onNavigate,
    onCollapse,
    initialSearchOpen,
  } = scope;
  const dialogs = renderMainSessionDialogs(scope);
  const mainSessionList = renderMainSessionList(scope);

  /**
   * New chat: the header's one button, outlined as the kit's app-shell block has it (the page's
   * own primary, Send or a create button, is the one filled action in view), its shortcut beside its
   * name in the tooltip. While the draft is the page on screen it says so (`aria-current`).
   * Company mode has none.
   */
  const newChatButton = inCompany ? null : (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="outline"
            className="w-full justify-start"
            aria-current={activeSessionId === DRAFT_SESSION_ID ? "page" : undefined}
            onClick={() => newChat()}
          />
        }
      >
        <ControlIcon icon={SquarePenIcon} />
        {S.chat.newSessionMenu}
      </TooltipTrigger>
      <TooltipContent side="right">
        {S.chat.newSessionMenu} <CommandKbd id="chat.new" />
      </TooltipContent>
    </Tooltip>
  );

  /**
   * The fixed block, one `nav` that never scrolls: New chat, then the nav's entries. Company mode
   * has none (its rows scroll with its lists).
   */
  const fixedNav: ReactNode | undefined = inCompany ? undefined : (
    <SidebarGroup className="py-0">
      <nav aria-label={S.nav.mainNav} className="flex flex-col gap-2">
        {newChatButton}
        {navEntries.length > 0 && <SidebarMenu>{navEntries.map(renderNavEntry)}</SidebarMenu>}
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
    <ModeFrame rootRef={rootRef} modeKey={modeKey}>
      <SidebarHeader className="gap-2">
        {modeSwitch}
        <div className="flex min-w-0 items-center gap-1">
          {/* Half a unit in, so its centre is the rail's centre line, where the rail's own
              toggle stands: folding leaves the control in place. */}
          {onCollapse && <SidebarToggle side="right" className="ms-0.5" />}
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
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>{accountRow}</SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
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
