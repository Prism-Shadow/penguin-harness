import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@prismshadow/penguin-kit";
import { ICONS } from "@prismshadow/penguin-ui";
import { S, useChatSession } from "@prismshadow/penguin-web/internal";
import { panelLabel } from "@prismshadow/penguin-web/internal-hub";
import type { DockPanelBodyProps, PanelId } from "@prismshadow/penguin-web/internal-hub";

import { MessagingPanel } from "./messaging-panel";
function draftPlaceholder(id: PanelId) {
  return (
    <Empty className="style-penguin">
      <EmptyHeader>
        <EmptyTitle>{panelLabel(id)}</EmptyTitle>
        {/* The schedules tab says what the first message unlocks; the other tabs share one line. */}
        <EmptyDescription>
          {id === "schedules" ? S.schedule.panelDraftEmpty : S.dock.draftEmpty}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
function MessagingPanelBody({ active }: DockPanelBodyProps) {
  const { selected } = useChatSession();
  if (!selected) return draftPlaceholder("messaging");
  return (
    <div className="style-penguin h-full [--dock-gutter:--spacing(3)]">
      <MessagingPanel key={selected.sessionId} sessionId={selected.sessionId} active={active} />
    </div>
  );
}
export const mainPanelDefinition = {
  id: "messaging",
  label: () => S.messaging.panelTitle,
  glyph: ICONS.paperPlane,
  order: 50,
  Body: MessagingPanelBody,
};
