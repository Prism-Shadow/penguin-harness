import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@prismshadow/penguin-kit";
import { SendIcon } from "lucide-react";
// The dock still draws a panel's mark from path data (`glyph`), the dock's own contract (slice 3);
// `icon` is the Lucide mark beside it for when the dock moves to the kit.
import { ICONS } from "@prismshadow/penguin-ui";
import { S, useChatSession } from "@prismshadow/penguin-web/internal";
import { panelLabel } from "@prismshadow/penguin-web/internal-hub";
import type { DockPanelBodyProps, PanelId } from "@prismshadow/penguin-web/internal-hub";

import { MessagingPanel } from "./messaging-panel";
function draftPlaceholder(id: PanelId) {
  return (
    <Empty>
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
  return <MessagingPanel key={selected.sessionId} sessionId={selected.sessionId} active={active} />;
}
export const mainPanelDefinition = {
  id: "messaging",
  label: () => S.messaging.panelTitle,
  glyph: ICONS.paperPlane,
  icon: SendIcon,
  order: 50,
  Body: MessagingPanelBody,
};
