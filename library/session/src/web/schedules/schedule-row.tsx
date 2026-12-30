/**
 * One scheduled task in a list: what it does, when it runs and last ran, and at the end its switch
 * and menu.
 * The chat dock's panel and the Agent settings' Schedule tab draw their tasks with it.
 */
import type { ScheduleItem } from "@prismshadow/penguin-library-session/schedules";
import { Fragment } from "react";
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
  Skeleton,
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
  group,
  owner,
  busy,
  onToggle,
  onEdit,
  onDelete,
}: {
  item: ScheduleItem;
  /**
   * The group it stands in beside a conversation: that conversation's own tasks, or its Agent's
   * other ones, where only a task that goes to another conversation says where it goes. Without
   * one (the Agent's own list) every task says it.
   */
  group?: "here" | "others";
  owner: boolean;
  busy: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { locale } = useLocale();
  const navigate = useNavigate();
  const elsewhere = group === "here" ? undefined : item.sessionId;
  const chat = useSessionTitle(elsewhere, useProject().currentProject?.projectId ?? null);
  // Where it goes when that isn't the chat on screen; undefined while that chat's name is read.
  const named =
    chat === undefined ? undefined : chat ? S.schedule.targetFact(chat) : S.schedule.targetOther;
  const target = item.sessionId === undefined ? S.schedule.targetNew : named;
  const title = taskTitle(item);
  const facts =
    item.invalidReason !== undefined ? [item.invalidReason] : describeSchedule(item, locale);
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
          {/* The whole prompt is not on screen. */}
          <Tooltip>
            <TooltipTrigger render={<span className="truncate" />}>{title}</TooltipTrigger>
            <TooltipContent className="max-w-80 whitespace-pre-line">{item.prompt}</TooltipContent>
          </Tooltip>
          {item.queued && <Badge variant="secondary">{S.schedule.queued}</Badge>}
        </ItemTitle>
        <span className="flex flex-wrap items-center gap-x-1">
          {/* A task that runs as set needs nothing from anyone: only another state is named. */}
          {item.status !== "active" && (
            <Status status={scheduleTone(item.status)}>
              {S.schedule.statusNames[item.status] ?? item.status}
            </Status>
          )}
          <ItemDescription className="line-clamp-none">
            {item.status !== "active" && "· "}
            {/* A narrow row breaks between two facts, not within one. */}
            {facts.map((fact, i) => (
              <Fragment key={i}>
                <span className="inline-block">
                  {i < facts.length - 1 ? `${fact} ·` : fact}
                </span>{" "}
              </Fragment>
            ))}
          </ItemDescription>
        </span>
        {(group !== undefined && elsewhere === undefined) ||
        item.status === "invalid" ? null : target !== undefined ? (
          <ItemDescription>{target}</ItemDescription>
        ) : (
          // The line has its room from the start, so the name moves nothing when it comes.
          <Skeleton className="w-fit">
            <ItemDescription>{S.schedule.targetOther}</ItemDescription>
          </Skeleton>
        )}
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
