import { machineForSession } from "../../lib/session-machines";
import { ICONS } from "@prismshadow/penguin-ui";
import { EmptyState } from "@prismshadow/penguin-ui/primitives";
import { S } from "../../lib/strings";
import { panelLabel } from "@prismshadow/penguin-library-session/web";
import type { DockPanelBodyProps, PanelId } from "@prismshadow/penguin-library-session/web";

import { SchedulePanel } from "./schedule-panel";
import { useChatSession } from "../../lib/chat-session";
function draftPlaceholder(id: PanelId) {
  return (
    <EmptyState
      title={panelLabel(id)}
      // The schedules tab says what the first message unlocks; the other tabs share one line.
      description={id === "schedules" ? S.schedule.panelDraftEmpty : S.dock.draftEmpty}
    />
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
  glyph: ICONS.alarmClock,
  order: 60,
  Body: SchedulesPanelBody,
};
