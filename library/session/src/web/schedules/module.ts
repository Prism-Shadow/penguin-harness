/** Scheduled tasks: their events, the mark on a conversation's row, and the dock's panel. */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { mainPanelDefinition } from "./main-dock-panel";
import { scheduleUserEvents } from "./schedule-store";
import { scheduledRowMark } from "./session-row-mark";

@Module({
  contributes: {
    "SessionsModule.userEvents": [{ id: "schedules.events", order: 30 }],
    "SessionListModule.rowActions": [{ id: "schedules.mark", order: 20 }],
    "DockModule.panels": [
      {
        id: "schedules.panel",
        kind: "schedules",
        title: "Scheduled tasks",
        titleZh: "定时任务",
        icon: "alarmClock",
        order: 60,
      },
    ],
  },
})
export class SchedulesModule {
  @Bind("schedules.events") events = scheduleUserEvents;
  @Bind("schedules.mark") mark = scheduledRowMark;
  @Bind("schedules.panel") panel = { mainDefinitions: [mainPanelDefinition] };
}
