/**
 * What only the folded sidebar shows, in the place of the open one's lists: the way back to the
 * last conversation. Every other icon on the rail is the open sidebar's own row (main-frame.tsx);
 * lists that fold in place (company mode's) leave no room for this.
 */
import { useMemo } from "react";
import { useNavigate } from "react-router";
import {
  ContextMenuTrigger,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  cn,
} from "@prismshadow/penguin-kit";
import { HistoryIcon } from "kubai-icons-react/line";
import { DRAFT_SESSION_ID } from "@prismshadow/penguin-library-session/web";

import { ROW_MENU_MARK, RowContextMenu, pageMenu } from "../../components/ui/session-row-menu";
import { opensInOwnWindow } from "../../lib/account-menu";
import { useConversationId } from "../../lib/session-app-dock";
import { S } from "../../lib/strings";
import { latestConversation, withoutOrgSessions } from "../../lib/session-grouping";
import { useAuth } from "../../state/auth";
import { useProject } from "../../state/project";
import { useSessionList } from "../../state/sessions";
import { sidebarDeps } from "./deps";
import { SIDEBAR_ROW, RailOnly, RowIcon } from "./fold-row";
import { currentModeIndex, sectionsIn } from "./modes";
import { ControlIcon } from "./nav-icon";

/** Lit on any conversation; disabled (its hint kept) only once the list has settled with none. */
function LastConversation() {
  const navigate = useNavigate();
  const { setCurrentAgentId } = useProject();
  const { sessions, loading } = useSessionList();
  const { sessionVia } = useAuth();
  const activeSessionId = useConversationId();
  /** The newest loaded conversation of the current Project (an organization's are not of this list). */
  const last = useMemo(() => latestConversation(withoutOrgSessions(sessions)), [sessions]);
  const page = last ? `/chat/${last.sessionId}` : null;
  const button = (
    <SidebarMenuButton
      size="compact"
      aria-label={S.nav.lastConversation}
      tooltip={S.nav.lastConversation}
      isActive={activeSessionId !== null && activeSessionId !== DRAFT_SESSION_ID}
      aria-disabled={!last && !loading ? true : undefined}
      className={cn(SIDEBAR_ROW, ROW_MENU_MARK, "aria-disabled:opacity-50")}
      onClick={() => {
        if (!last) return;
        // The current Agent follows the opened conversation's.
        setCurrentAgentId(last.agentId);
        navigate(`/chat/${last.sessionId}`);
      }}
    >
      <RowIcon>
        <ControlIcon icon={HistoryIcon} />
      </RowIcon>
    </SidebarMenuButton>
  );
  if (page === null || !opensInOwnWindow(page, { sessionVia }))
    return <SidebarMenuItem>{button}</SidebarMenuItem>;
  return (
    <RowContextMenu getItems={() => pageMenu(page)}>
      <SidebarMenuItem>
        <ContextMenuTrigger render={button} />
      </SidebarMenuItem>
    </RowContextMenu>
  );
}

export function SidebarRail() {
  const { modes, sections, useModes } = sidebarDeps.useDeps();
  const current = currentModeIndex(useModes());
  const ModeTop = current < 0 ? undefined : modes[current]!.mode.RailTop;
  return (
    <RailOnly className="no-scrollbar absolute inset-x-0 top-0 bottom-(--rail-foot) overflow-y-auto px-2">
      <SidebarMenu compact>
        {current < 0 && <LastConversation />}
        {ModeTop && (
          <SidebarMenuItem>
            <ModeTop />
          </SidebarMenuItem>
        )}
      </SidebarMenu>
      {sectionsIn(sections, current < 0 ? "dev" : modes[current]!.key, "body").map(
        ({ id, section: { Rail } }) => (Rail ? <Rail key={id} /> : null),
      )}
    </RailOnly>
  );
}
