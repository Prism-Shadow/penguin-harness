/** The dock's scheduled-tasks panel, started over for each conversation. */
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@prismshadow/penguin-kit";
import { AlarmClockIcon } from "lucide-react";
import { S, machineForSession, useChatSession } from "@prismshadow/penguin-web/internal";

import { panelLabel, type DockPanelBodyProps } from "../dock/index";

import { SchedulePanel } from "./schedule-panel";

function SchedulesPanelBody({ active }: DockPanelBodyProps) {
  const { selected, prefillComposer } = useChatSession();
  if (!selected)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{panelLabel("schedules")}</EmptyTitle>
          <EmptyDescription>{S.schedule.panelDraftEmpty}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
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
