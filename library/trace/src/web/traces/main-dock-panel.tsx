import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@prismshadow/penguin-kit";
import { S, NAV_ICONS, useChatSession } from "@prismshadow/penguin-web/internal";
import { panelLabel, DockPanelBodyProps, PanelId } from "@prismshadow/penguin-web/internal-hub";
import { TracePanel } from "./trace-panel";
function draftPlaceholder(id: PanelId) {
  return (
    <Empty className="h-full">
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
function TracePanelBody({ active }: DockPanelBodyProps) {
  const { selected, settledTurnSignal } = useChatSession();
  if (!selected) return draftPlaceholder("trace");
  return (
    <TracePanel
      key={selected.sessionId}
      session={selected}
      active={active}
      reloadSignal={settledTurnSignal}
    />
  );
}
export const mainPanelDefinition = {
  id: "trace",
  label: () => S.nav.traces,
  glyph: NAV_ICONS.traces,
  order: 40,
  Body: TracePanelBody,
};
