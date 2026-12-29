import { EyeIcon } from "lucide-react";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@prismshadow/penguin-kit";
import { S, useChatSession } from "@prismshadow/penguin-web/internal";
import { panelLabel, DockPanelBodyProps, PanelId } from "@prismshadow/penguin-web/internal-hub";
import { TracePanel } from "./trace-panel";
function draftPlaceholder(id: PanelId) {
  return (
    <Empty className="style-penguin h-full">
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
    <div className="style-penguin flex h-full min-h-0 flex-1 flex-col [--dock-gutter:--spacing(3)] [--pane-header-height:--spacing(12)]">
      <TracePanel
        key={selected.sessionId}
        session={selected}
        active={active}
        reloadSignal={settledTurnSignal}
      />
    </div>
  );
}
export const mainPanelDefinition = {
  id: "trace",
  label: () => S.nav.traces,
  icon: EyeIcon,
  order: 40,
  Body: TracePanelBody,
};
