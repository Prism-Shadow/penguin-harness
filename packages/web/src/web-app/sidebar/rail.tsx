/**
 * What only the folded sidebar shows, in the place of the open one's lists: the way back to the
 * last conversation (company mode: the organization's all-hands channel, then its other channels
 * and its desks). Every other icon on the rail is the open sidebar's own row (main-frame.tsx).
 */
import { useMemo } from "react";
import { useMatch, useNavigate } from "react-router";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@prismshadow/penguin-kit";
import { HistoryIcon } from "kubai-icons-react/line";
import { DRAFT_SESSION_ID } from "@prismshadow/penguin-library-session/web";

import { S } from "../../lib/strings";
import { latestConversation, withoutOrgSessions } from "../../lib/session-grouping";
import { useProject } from "../../state/project";
import { useSessions } from "../../state/sessions";
import { sidebarDeps } from "./deps";
import { SIDEBAR_ROW, RailOnly, RowIcon } from "./fold-row";
import { currentModeIndex, sectionsIn } from "./modes";
import { ControlIcon } from "./nav-icon";

/** Lit on any conversation; disabled (its hint kept) only once the list has settled with none. */
function LastConversation() {
  const navigate = useNavigate();
  const { setCurrentAgentId } = useProject();
  const { sessions, loading } = useSessions();
  const activeSessionId = useMatch("/chat/:sessionId")?.params.sessionId ?? null;
  /** The newest loaded conversation of the current Project (an organization's are not of this list). */
  const last = useMemo(() => latestConversation(withoutOrgSessions(sessions)), [sessions]);
  return (
    <SidebarMenuButton
      size="compact"
      aria-label={S.nav.lastConversation}
      tooltip={S.nav.lastConversation}
      isActive={activeSessionId !== null && activeSessionId !== DRAFT_SESSION_ID}
      aria-disabled={!last && !loading ? true : undefined}
      className={`${SIDEBAR_ROW} aria-disabled:opacity-50`}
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
}

export function SidebarRail() {
  const { modes, sections, useModes } = sidebarDeps.useDeps();
  const current = currentModeIndex(useModes());
  const Top = current < 0 ? LastConversation : modes[current]!.mode.RailTop;
  return (
    <RailOnly className="no-scrollbar absolute inset-0 overflow-y-auto px-2">
      <SidebarMenu compact>
        {Top && (
          <SidebarMenuItem>
            <Top />
          </SidebarMenuItem>
        )}
      </SidebarMenu>
      {sectionsIn(sections, current < 0 ? "dev" : modes[current]!.key, "body").map(
        ({ id, section: { Rail } }) => (Rail ? <Rail key={id} /> : null),
      )}
    </RailOnly>
  );
}
