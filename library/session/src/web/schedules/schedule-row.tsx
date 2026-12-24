/**
 * One scheduled task in a list: what it does, when it runs, and at the end its switch and menu.
 * The chat dock's panel and the Agent settings' Schedule tab draw their tasks with it.
 */
import type { ScheduleItem } from "@prismshadow/penguin-library-session/schedules";
import { MessageSquareIcon } from "lucide-react";
import { useNavigate } from "react-router";
import {
  Badge,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Status,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import {
  MENU_KEY,
  S,
  ThingMenu,
  ThingMenuButton,
  deleteEntry,
  describeInstant,
  editEntry,
  useLocale,
  useProject,
  useSessionTitle,
} from "@prismshadow/penguin-web/internal";
import { describeSchedule } from "./schedule-describe";
import { scheduleTone } from "./schedule-panel-state";
import { taskTitle } from "./schedule-upsert";

export function ScheduleRow({
  item,
  here = false,
  owner,
  busy,
  onToggle,
  onEdit,
  onDelete,
}: {
  item: ScheduleItem;
  /** Whether it is bound to the conversation on screen. */
  here?: boolean;
  owner: boolean;
  busy: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { locale } = useLocale();
  const navigate = useNavigate();
  const elsewhere = here ? undefined : item.sessionId;
  const chat = useSessionTitle(elsewhere, useProject().currentProject?.projectId ?? null);
  const target = chat === null ? S.schedule.targetOther : S.schedule.targetFact(chat);
  const title = taskTitle(item);
  const getItems = () => [
    ...(elsewhere === undefined
      ? []
      : [
          {
            id: "open",
            label: S.schedule.openChat,
            icon: <MessageSquareIcon aria-hidden />,
            group: "open" as const,
            hotkey: MENU_KEY.open,
            onSelect: () => void navigate(`/chat/${elsewhere}`),
          },
        ]),
    ...(owner ? [editEntry(onEdit), deleteEntry(onDelete)] : []),
  ];
  return (
    <ThingMenu getItems={getItems} render={<Item />}>
      <ItemContent>
        <ItemTitle className="w-full min-w-0">
          {/* The whole prompt, where an unbound task goes and its last run are not on screen. */}
          <Tooltip>
            <TooltipTrigger render={<span className="truncate" />}>{title}</TooltipTrigger>
            <TooltipContent className="max-w-80 whitespace-pre-line">
              {[
                item.prompt,
                item.sessionId === undefined ? S.schedule.targetNew : "",
                item.lastFiredAt === undefined
                  ? ""
                  : S.agent.scheduleLastFired(
                      describeInstant(item.lastFiredAt, locale, new Date()),
                    ),
              ]
                .filter((line) => line !== "")
                .join("\n")}
            </TooltipContent>
          </Tooltip>
          {item.queued && <Badge variant="secondary">{S.schedule.queued}</Badge>}
        </ItemTitle>
        <span className="flex flex-wrap items-center gap-x-2">
          {/* A task that runs as set needs nothing from anyone: only another state is named. */}
          {item.status !== "active" && (
            <Status status={scheduleTone(item.status)}>
              {S.schedule.statusNames[item.status] ?? item.status}
            </Status>
          )}
          <ItemDescription>{item.invalidReason ?? describeSchedule(item, locale)}</ItemDescription>
        </span>
        {elsewhere !== undefined && <ItemDescription>{target}</ItemDescription>}
      </ItemContent>
      {(owner || elsewhere !== undefined) && (
        <ItemActions>
          {owner && (
            <Switch
              checked={item.enabled}
              disabled={busy}
              aria-label={S.agent.scheduleSwitch(title)}
              onCheckedChange={onToggle}
            />
          )}
          <ThingMenuButton label={S.agent.scheduleRowActions(title)} />
        </ItemActions>
      )}
    </ThingMenu>
  );
}
