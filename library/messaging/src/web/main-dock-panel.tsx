import { ICONS } from "@prismshadow/penguin-ui";
import { EmptyState } from "@prismshadow/penguin-ui/primitives";
import { S, useChatSession } from "@prismshadow/penguin-web/internal";
import { panelLabel } from "@prismshadow/penguin-web/internal-hub";
import type { DockPanelBodyProps, PanelId } from "@prismshadow/penguin-web/internal-hub";

import { MessagingPanel } from "./messaging-panel";
function draftPlaceholder(id: PanelId) {
  return (
    <EmptyState
      title={panelLabel(id)}
      // The schedules tab says what the first message unlocks; the other tabs share one line.
      description={id === "schedules" ? S.schedule.panelDraftEmpty : S.dock.draftEmpty}
    />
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
  order: 50,
  Body: MessagingPanelBody,
};
