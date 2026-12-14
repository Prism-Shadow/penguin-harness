import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@prismshadow/penguin-kit";
import { AlarmClockIcon } from "lucide-react";
import { S, machineForSession, useChatSession } from "@prismshadow/penguin-web/internal";

import { panelLabel, type DockPanelBodyProps, type PanelId } from "../dock/index";

import { SchedulePanel } from "./schedule-panel";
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
function SchedulesPanelBody({ active }: DockPanelBodyProps) {
  const { selected, prefillComposer } = useChatSession();
  if (!selected) return draftPlaceholder("schedules");
  return (
    <SchedulePanel
      key={selected.sessionId}
      session={selected}
      machineId={machineForSession(selected.sessionId)}
      active={active}
      onPrefillComposer={prefillComposer}
    />
  );
}
export const mainPanelDefinition = {
  id: "schedules",
  label: () => S.schedule.panelTitle,
  icon: AlarmClockIcon,
  order: 60,
  Body: SchedulesPanelBody,
};
