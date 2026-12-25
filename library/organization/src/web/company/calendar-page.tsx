/**
 * The organization calendar: month / week / day views over every employee's events (geometry in
 * calendar-geom.ts), each marked by its employee's face, and one dialog for creating and editing
 * an event (calendar-event-dialog.tsx).
 *
 * The page is the kit's PageHeader (the view Segmented and the one primary action), a toolbar (a
 * ButtonGroup of previous / today / next, the period, the employee Select) and the grid, which takes
 * the height that is left: a month's weeks share it, and a day shows as many events as its height
 * holds, the rest behind a count. In a low window the weeks keep a height that holds one event, and
 * the grid scrolls. An event is a kit Button, a day's overflow a Popover holding an ItemGroup. The
 * grid is always on screen: a skeleton of it while the first fetch is out, the empty grid with a
 * dismissible line when the organization has no events yet, the grid under an Alert when a refetch
 * fails. Past instances carry the outcome the scheduler recorded.
 *
 * An empty slot — a month cell, an hour row — is itself the control that creates there: a ghost
 * Button laid under the event buttons, which names the time it would create at.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";

import { useNavigate } from "react-router";
import type { OrgCalendarOutcome } from "@prismshadow/penguin-server/api";
import type {
  OrgCalendarItem,
  OrgChartResponse,
} from "@prismshadow/penguin-library-organization/types";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertTitle,
  AvatarBadge,
  Badge,
  Button,
  ButtonGroup,
  Card,
  ItemActions,
  ItemButton,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  PageFrameBleed,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  HourglassIcon,
  InfoIcon,
  PauseIcon,
  PlusIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import {
  api,
  S,
  describeRepeat,
  periodMinutes,
  toLocalInput,
  useDocumentTitle,
  useAuth,
  useLocale,
  toastApiError,
  whenOf,
  ReadFailed,
  type Locale,
  type WhenStored,
} from "@prismshadow/penguin-web/internal";

import { useCompany } from "./company-state";
import { CalendarEventDialog, OUTCOME_INK, type EventDraft } from "./calendar-event-dialog";
import { EmployeeAvatar } from "./employee-avatar";
import { OrgPage, useOrg } from "./org-layout";
import {
  chipLanes,
  dayFraction,
  dayKey,
  eventFileName,
  expandEvents,
  instancesByDay,
  monthGrid,
  shiftAnchor,
  timeLabel,
  viewRange,
  weekDays,
  type CalendarView,
  type EventInstance,
  type GridDay,
} from "./calendar-geom";

import { dismissHint, hintKey, isHintDismissed } from "./page-hints";

/** The mark a recorded outcome leaves on its instance: a check, an hourglass, a pause, a cross, an alert. */
const OUTCOME_ICON: Record<OrgCalendarOutcome, LucideIcon> = {
  fired: CheckIcon,
  queued: HourglassIcon,
  paused: PauseIcon,
  missed: XIcon,
  error: CircleAlertIcon,
};

/** An employee's face on an event and in the filter: the name is beside it or in the event's hint. */
const FACE = 16;
/** The phone-width month cell's per-day faces: small enough that three and the count share a 50px column. */
const DAY_FACE = 12;

/**
 * Which form a month's days take follows the grid's width, one step for all seven columns: from
 * `2xl` (six rem a day) a day lists its events, below that it draws faces and a count; from `4xl` an
 * event says its time. Both forms are in the cell (class names spelled out for the compiler).
 */
const DAY_COMPACT = "@2xl/month:hidden";
const DAY_FULL = "hidden @2xl/month:block";

/** The filter's value for "every employee" (a Select item needs a non-empty value). */
const ALL = "*";

/** The one-pixel lines of the month and time grids. */
const RULE = "border-border/60";

/** The day and week columns, in spacing units, so they follow the theme and the text size: an hour is this tall. */
const HOUR = 12;
const units = (n: number) => `calc(var(--spacing) * ${n})`;
/** An event's footprint there: its name over its time and employee, two lines of text. */
const CHIP_SLOT_MS = 45 * 60_000;
/** The columns open an hour above the first event, at this hour at the latest. */
const OPEN_AT_HOUR = 7;
/** Events shown per month cell until the grid has been measured. */
const MONTH_CELL_CHIPS = 3;

/**
 * The create control that fills an empty calendar slot — a month cell, an hour row of the week
 * and day columns: a ghost Button, so it takes focus, the keyboard and the kit's hover wash. It
 * lies *under* the events drawn in the same cell (later in the DOM, so they paint above it
 * without a layer of their own): an event is a button too, and a button may not nest inside a
 * button. With nobody hired there is no event to create, so the slot is disabled.
 * Positioning is the call site's.
 */
const CREATE_SLOT_CLASS = "absolute h-auto rounded-none p-0";

/** A day's number: today in the primary fill, a day of another month quieter. */
function DayNumber({ ms, today, quiet = false }: { ms: number; today: boolean; quiet?: boolean }) {
  return (
    <Badge
      variant={today ? "default" : "ghost"}
      aria-current={today ? "date" : undefined}
      className={cn(
        "pointer-events-none size-6 p-0 tabular-nums",
        quiet && !today && "text-muted-foreground",
      )}
    >
      {new Date(ms).getDate()}
    </Badge>
  );
}

/**
 * How many lines a month's day has room for: a week's share of the page's height over a line's, both
 * read from the page (the window, the theme and the text size decide them), before the paint. Not
 * the height of a drawn week: its events stretch it, and it would keep room for them that isn't
 * there. Never less than an event and the count of the others: a lower window scrolls. `day` holds
 * a day's number, then one event with the gap under it.
 */
function useDayLines(
  scroll: RefObject<HTMLElement | null>,
  day: RefObject<HTMLElement | null>,
  weeks: number,
  on: unknown,
) {
  const [lines, setLines] = useState(MONTH_CELL_CHIPS);
  useLayoutEffect(() => {
    const [page, sample] = [scroll.current, day.current];
    const line = sample?.lastElementChild;
    if (page === null || sample === null || !(line instanceof HTMLElement)) return;
    if (typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const one = line.offsetHeight;
      const room = page.clientHeight / weeks - (sample.offsetHeight - one);
      if (one > 0) setLines(Math.max(2, Math.floor(room / one)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(page);
    observer.observe(sample);
    return () => observer.disconnect();
  }, [scroll, day, weeks, on]);
  return lines;
}

/** When an instance runs, and how its event repeats: one phrase where the schedule says the time too. */
function scheduleOf(i: EventInstance, locale: Locale): string[] {
  const minutes = i.event.period === undefined ? null : periodMinutes(i.event.period);
  if (minutes === null) return [timeLabel(i.atMs)];
  const says = describeRepeat(i.event, locale, new Date());
  return minutes % (24 * 60) === 0 ? [says] : [timeLabel(i.atMs), says];
}

/** The next full hour: what a new event starts at when no time was pressed. */
const nextHour = (ms: number) => Math.ceil((ms + 1) / 3_600_000) * 3_600_000;

const hourLabel = (h: number) => `${h < 10 ? "0" : ""}${h}:00`;

export function CalendarPage() {
  const { projectId, orgId, org } = useOrg();
  const navigate = useNavigate();
  const company = useCompany();
  const { user } = useAuth();
  const { locale } = useLocale();
  useDocumentTitle(org ? `${org.name} · ${S.nav.org.calendar}` : S.nav.org.calendar);
  const [events, setEvents] = useState<OrgCalendarItem[] | null>(null);
  const [invalidFiles, setInvalidFiles] = useState<
    Array<{ agentId: string; name: string; error: string }>
  >([]);
  const [daysKnown, setDaysKnown] = useState(false);
  const [chart, setChart] = useState<OrgChartResponse | null>(null);
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);
  // A phone opens on the day: the month's seven columns do not fit its width (they scroll
  // sideways and cut every event to its first letters); the switch still offers the month.
  const [view, setView] = useState<CalendarView>(() =>
    typeof window !== "undefined" && window.matchMedia?.("(max-width: 639px)").matches === true
      ? "day"
      : "month",
  );
  const [anchor, setAnchor] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [employeeFilter, setEmployeeFilter] = useState("");
  /** What the event dialog opened on (null while it is closed); the dialog holds the edits. */
  const [opened, setOpened] = useState<EventDraft | null>(null);
  const [deleting, setDeleting] = useState<{ agentId: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  // The empty-calendar note goes away for good once read; the page's "?" carries the same
  // sentence. The key holds the organization, so switching to another one — which does not
  // unmount this page — re-reads the dismissal instead of carrying the last answer over.
  const emptyHintKey = hintKey(user?.userId ?? null, projectId, orgId, "calendar");
  const [hintDismissed, setHintDismissed] = useState(() => isHintDismissed(emptyHintKey));
  useEffect(() => {
    setHintDismissed(isHintDismissed(emptyHintKey));
  }, [emptyHintKey]);

  const load = useCallback(async () => {
    // Each half stands without the other: the events by id, the employees for a new event.
    const [cal, ch] = await Promise.allSettled([
      api.listOrgCalendar(projectId, orgId),
      api.getOrgChart(projectId, orgId),
    ]);
    if (cal.status === "fulfilled") {
      setEvents(cal.value.events);
      setDaysKnown(cal.value.knowsDays === true);
      setInvalidFiles(cal.value.invalidFiles);
    }
    if (ch.status === "fulfilled") setChart(ch.value);
    const refused = [cal, ch].find((half) => half.status === "rejected");
    setFailed(refused === undefined ? null : { cause: refused.reason });
  }, [projectId, orgId]);
  // A fired slot arrives as an org_run event; a budget pause flips `paused` on every event of that employee.
  const { runs, budget } = company.versions;
  useEffect(() => {
    void load();
  }, [load, runs, budget]);

  // The "now" the past marks and the time line read: a minute's precision is all they show.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const loaded = events !== null;
  const employees = chart?.employees ?? [];
  const names = new Map(employees.map((e) => [e.agentId, e.name]));

  const range = viewRange(anchor, view);
  // Month / Week / Day and the period's previous / today / next swap the whole grid: the box that
  // holds it stays and fades its new grid in (as does the skeleton giving way to the first one).
  const gridBox = useRef<HTMLDivElement>(null);
  useSwapFade(gridBox, `${view}:${range.startMs}:${events === null ? "loading" : "ready"}`);
  const instances = useMemo(() => {
    const list = (events ?? []).filter(
      (e) => employeeFilter === "" || e.agentId === employeeFilter,
    );
    return expandEvents(list, range.startMs, range.endMs, now);
  }, [events, employeeFilter, range.startMs, range.endMs, now]);
  const byDay = useMemo(() => instancesByDay(instances), [instances]);
  // The day and week columns open an hour above the first event; the night above is one scroll away.
  // A month taller than the window opens with today's week in sight.
  useEffect(() => {
    const el = scrollRef.current;
    if (el === null) return;
    if (view === "month") {
      const week = el
        .querySelector('[aria-current="date"]')
        ?.closest<HTMLElement>("[data-cal-week]");
      if (week) el.scrollTop = week.offsetTop + week.offsetHeight - el.clientHeight;
      return;
    }
    // A quarter of an hour more, for the label that stands on the first line.
    const first = Math.min(...instances.map((i) => dayFraction(i.atMs) * 24)) - 1;
    el.scrollTop = (el.scrollHeight * Math.max(0, Math.min(OPEN_AT_HOUR, first) - 0.25)) / 24;
    // Where it opens is decided once per view, not again as events come and go.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, loaded]);

  const sampleRef = useRef<HTMLDivElement>(null);
  const weeks = monthGrid(anchor);
  const dayLines = useDayLines(scrollRef, sampleRef, weeks.length, `${view}:${loaded}`);

  const openCreate = (atMs?: number) => {
    setOpened({
      editing: null,
      agentId: employeeFilter || (employees[0]?.agentId ?? ""),
      name: "",
      title: "",
      prompt: "",
      enabled: true,
      when: {
        startAt: toLocalInput(new Date(atMs ?? nextHour(Date.now())).toISOString()),
        period: "",
        days: [],
        endAt: "",
      },
    });
  };
  const openEdit = (ev: OrgCalendarItem) => {
    setOpened({
      editing: { agentId: ev.agentId, name: ev.name },
      agentId: ev.agentId,
      name: ev.name,
      title: ev.title ?? ev.name,
      prompt: ev.prompt,
      enabled: ev.enabled,
      when: whenOf(ev),
    });
  };
  /** Writes the dialog's event; resolves with whether it landed (the dialog then closes). */
  const save = async (form: EventDraft, when: WhenStored): Promise<boolean> => {
    setBusy(true);
    try {
      const body = {
        ...(form.title.trim() ? { title: form.title.trim() } : {}),
        prompt: form.prompt,
        enabled: form.enabled,
        ...when,
      };
      const written =
        form.editing !== null
          ? await api.updateOrgCalendarEvent(
              projectId,
              orgId,
              form.editing.agentId,
              form.editing.name,
              body,
            )
          : await api.createOrgCalendarEvent(projectId, orgId, {
              ...body,
              agentId: form.agentId,
              name: eventFileName(
                form.title,
                form.when.startAt,
                (events ?? []).filter((e) => e.agentId === form.agentId).map((e) => e.name),
              ),
            });
      toast.success(S.common.saved);
      // Rota advice, not a failure: the event is stored either way, so it rides in a second
      // toast rather than turning the save into an error.
      const warnings = written.warnings ?? [];
      if (warnings.length > 0) {
        toast.warning(`${S.company.calendar.warningsPrefix} · ${warnings.join(" · ")}`);
      }
      setOpened(null);
      void load();
      return true;
    } catch (e) {
      toastApiError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (deleting === null) return;
    setBusy(true);
    try {
      await api.deleteOrgCalendarEvent(projectId, orgId, deleting.agentId, deleting.name);
      setDeleting(null);
      setOpened(null);
      void load();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  /** Open the desk session an instance's run went to (a past, fired instance). */
  const openDesk = async (agentId: string) => {
    try {
      const desk = await api.getOrgDesk(projectId, orgId, agentId);
      navigate(`/chat/${desk.sessionId}`);
    } catch (e) {
      toastApiError(e);
    }
  };

  const todayKey = dayKey(now);

  /** The words an event's hint and accessible name carry: title, time, schedule, employee, outcome, state. */
  const eventSummary = (i: EventInstance) => {
    const outcome = i.outcome;
    return [
      i.event.title ?? i.event.name,
      ...scheduleOf(i, locale),
      names.get(i.event.agentId) ?? i.event.agentId,
      outcome !== null
        ? (S.company.calendarOutcomes[outcome] ?? outcome)
        : i.past
          ? S.company.calendar.past
          : null,
      !i.event.enabled ? S.company.calendar.disabledNote : null,
      i.event.paused ? S.company.calendar.pausedNote : null,
    ]
      .filter((p) => p !== null)
      .join(" · ");
  };

  /**
   * An event's leading mark: the employee's face, with the recorded outcome — once there is one —
   * as a small status-coloured badge on its corner.
   */
  const leadingMark = (i: EventInstance) => {
    const Mark = i.outcome !== null ? OUTCOME_ICON[i.outcome] : null;
    return (
      <EmployeeAvatar id={i.event.agentId} size={FACE} className="rounded-md">
        {Mark !== null && i.outcome !== null && (
          <AvatarBadge
            variant="plain"
            data-cal-outcome={i.outcome}
            className={OUTCOME_INK[i.outcome]}
          >
            <Mark strokeWidth={3.5} />
          </AvatarBadge>
        )}
      </EmployeeAvatar>
    );
  };

  /** Whether an instance is over without a record, or belongs to an event that doesn't run: drawn quieter. */
  const isQuiet = (i: EventInstance) =>
    (i.past && i.outcome === null) || !i.event.enabled || i.event.paused === true;

  /**
   * One event instance: a small Button with the employee's face, the title and the time. In the day
   * and week columns (`block`) the time and the employee stand on a second line. A past instance
   * without an outcome has no fill, and a disabled or paused event is struck through, so it says it
   * will not fire. Its hint (and accessible name) says all of that in words.
   *
   * It opens its event and nothing else: wherever an event is drawn, the cell's create button is
   * a *sibling* laid under it rather than an ancestor, so the click never reaches the create form.
   */
  /** `block`: a tile of the day and week; `narrow`: beside another one, the name takes its room. */
  const chip = (i: EventInstance, { block = false, narrow = false } = {}) => {
    const label = i.event.title ?? i.event.name;
    const struck = !i.event.enabled || i.event.paused ? "line-through" : "";
    const summary = eventSummary(i);
    return (
      <Tooltip key={i.key}>
        <TooltipTrigger
          render={
            <Button
              variant={isQuiet(i) ? "ghost" : "secondary"}
              size="xs"
              aria-label={summary}
              onClick={() => openEdit(i.event)}
              className={cn(
                "w-full min-w-0 justify-start font-normal",
                block && "h-full items-start text-start",
                narrow && "px-1",
                isQuiet(i) && "text-muted-foreground",
              )}
            >
              {!narrow && leadingMark(i)}
              {block ? (
                // Two lines: a name that needs both of them pushes the time out of the tile.
                <span className="flex max-h-8 min-w-0 flex-1 flex-col overflow-hidden">
                  <span
                    data-cal-title
                    className={cn(
                      "line-clamp-2 shrink-0 font-medium wrap-anywhere whitespace-normal",
                      struck,
                    )}
                  >
                    {label}
                  </span>
                  <span
                    data-cal-time
                    className="flex h-4 shrink-0 flex-wrap gap-x-1 overflow-hidden tabular-nums text-muted-foreground"
                  >
                    {timeLabel(i.atMs)}
                    {/* Whole or not at all: without the room it wraps out of the line. */}
                    {!narrow && <span>{`· ${names.get(i.event.agentId) ?? i.event.agentId}`}</span>}
                  </span>
                </span>
              ) : (
                <>
                  <span data-cal-title className={cn("min-w-0 flex-1 truncate text-start", struck)}>
                    {label}
                  </span>
                  {/* In a narrow cell the time goes before the title is cut. */}
                  <span
                    data-cal-time
                    className="hidden tabular-nums text-muted-foreground @4xl/month:inline"
                  >
                    {timeLabel(i.atMs)}
                  </span>
                </>
              )}
            </Button>
          }
        />
        <TooltipContent>{summary}</TooltipContent>
      </Tooltip>
    );
  };

  const heading =
    view === "month"
      ? S.company.calendar.monthTitle(
          new Date(anchor).getFullYear(),
          new Date(anchor).getMonth() + 1,
        )
      : view === "week"
        ? `${dayKey(range.startMs)} – ${dayKey(range.endMs - 1)}`
        : `${dayKey(anchor)} ${S.company.calendar.weekdays[(new Date(anchor).getDay() + 6) % 7] ?? ""}`;

  const actions = (
    <>
      <Segmented
        size="sm"
        value={view}
        onValueChange={(v) => setView(v as CalendarView)}
        aria-label={S.nav.org.calendar}
      >
        <SegmentedItem value="month">{S.company.calendar.month}</SegmentedItem>
        <SegmentedItem value="week">{S.company.calendar.week}</SegmentedItem>
        <SegmentedItem value="day">{S.company.calendar.day}</SegmentedItem>
      </Segmented>
      <Button size="sm" disabled={employees.length === 0} onClick={() => openCreate()}>
        <PlusIcon />
        {S.company.calendar.create}
      </Button>
    </>
  );

  /**
   * A month cell too narrow for a chip's title (a phone, a 768 window with the sidebar open):
   * the day number, the faces of up to three employees with something that day, and how many
   * events there are when that is more than the faces drawn (a lone face needs no "1"). The
   * whole cell is one button that opens the day, where the events are
   * listed in full.
   */
  const monthCellCompact = (day: GridDay) => {
    const list = byDay.get(day.key) ?? [];
    const isToday = day.key === todayKey;
    const weekday = S.company.calendar.weekdays[(new Date(day.dayStartMs).getDay() + 6) % 7] ?? "";
    const faces = [...new Set(list.map((i) => i.event.agentId))].slice(0, 3);
    return (
      <Button
        data-cal-compact
        variant="ghost"
        aria-label={S.company.calendar.dayEvents(`${day.key} ${weekday}`, list.length)}
        onClick={() => {
          setAnchor(day.dayStartMs);
          setView("day");
        }}
        className={cn(
          DAY_COMPACT,
          "h-full min-h-14 w-full min-w-0 flex-col justify-start gap-1 rounded-none px-0 py-1.5 font-normal",
        )}
      >
        <DayNumber ms={day.dayStartMs} today={isToday} quiet={!day.inMonth} />
        {list.length > 0 && (
          <span
            aria-hidden
            className="flex flex-wrap items-center justify-center gap-px text-xs text-muted-foreground"
          >
            {faces.map((agentId) => (
              <EmployeeAvatar key={agentId} id={agentId} size={DAY_FACE} className="rounded-sm" />
            ))}
            {list.length > faces.length && <span className="ml-1 tabular-nums">{list.length}</span>}
          </span>
        )}
      </Button>
    );
  };

  /**
   * A month cell: the day number and as many events as its height holds, the rest folded into a
   * Popover that lists the whole day. Creating at 09:00 is the cell's own full-bleed ghost Button,
   * laid under that content; the content above it lets the pointer through to it, and each event
   * takes its pointer back, so only the bare cell creates.
   */
  const monthCell = (day: GridDay) => {
    const list = byDay.get(day.key) ?? [];
    const shown = list.length > dayLines ? list.slice(0, dayLines - 1) : list;
    const createMs = day.dayStartMs + 9 * 3_600_000;
    const weekday = S.company.calendar.weekdays[(new Date(day.dayStartMs).getDay() + 6) % 7] ?? "";
    const createLabel = S.company.calendar.createAt(`${day.key} 09:00`);
    return (
      <div
        key={day.key}
        className={cn("min-w-0 border-r last:border-r-0", RULE, !day.inMonth && "bg-muted/40")}
      >
        {monthCellCompact(day)}
        <div className={cn(DAY_FULL, "relative h-full")}>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  aria-label={createLabel}
                  disabled={employees.length === 0}
                  onClick={() => openCreate(createMs)}
                  className={cn(CREATE_SLOT_CLASS, "inset-0")}
                />
              }
            />
            <TooltipContent>{createLabel}</TooltipContent>
          </Tooltip>
          <div className="pointer-events-none relative p-1">
            <DayNumber ms={day.dayStartMs} today={day.key === todayKey} quiet={!day.inMonth} />
            <div className="mt-1 flex flex-col gap-1">
              {shown.map((i) => (
                <div key={i.key} className="pointer-events-auto">
                  {chip(i)}
                </div>
              ))}
              {list.length > shown.length && (
                <div className="pointer-events-auto">
                  <DayOverflow
                    hidden={list.length - shown.length}
                    dateLabel={`${day.key} ${weekday}`}
                    onOpenDay={() => {
                      setAnchor(day.dayStartMs);
                      setView("day");
                    }}
                  >
                    {(close) =>
                      list.map((i) => {
                        const Mark = i.outcome !== null ? OUTCOME_ICON[i.outcome] : null;
                        const struck = !i.event.enabled || i.event.paused === true;
                        return (
                          <ItemButton
                            key={i.key}
                            size="sm"
                            aria-label={eventSummary(i)}
                            onClick={() => {
                              close();
                              openEdit(i.event);
                            }}
                            className={isQuiet(i) ? "text-muted-foreground" : ""}
                          >
                            <ItemMedia>
                              <EmployeeAvatar
                                id={i.event.agentId}
                                size={FACE}
                                className="rounded-md"
                              />
                            </ItemMedia>
                            <ItemContent>
                              <ItemTitle className={struck ? "line-through" : ""}>
                                {i.event.title ?? i.event.name}
                              </ItemTitle>
                              <ItemDescription className="tabular-nums">
                                {`${timeLabel(i.atMs)} · ${names.get(i.event.agentId) ?? i.event.agentId}`}
                              </ItemDescription>
                            </ItemContent>
                            {Mark !== null && i.outcome !== null && (
                              <ItemActions>
                                <Mark aria-hidden className={OUTCOME_INK[i.outcome]} />
                              </ItemActions>
                            )}
                          </ItemButton>
                        );
                      })
                    }
                  </DayOverflow>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  /**
   * A day column of the week and day views: hour rows that create on click — each a ghost
   * Button naming the hour it would create at — then the events placed by time and packed into
   * lanes, then today's now-line. Later in the DOM paints above, so neither needs a layer.
   */
  const timeColumn = (day: GridDay) => {
    const slots = chipLanes(byDay.get(day.key) ?? [], CHIP_SLOT_MS);
    const isToday = day.key === todayKey;
    return (
      <div
        key={day.key}
        className={`relative border-l ${RULE} ${isToday ? "bg-muted/30" : ""}`}
        style={{ height: units(HOUR * 24) }}
      >
        {Array.from({ length: 24 }, (_, h) => {
          const createLabel = S.company.calendar.createAt(`${day.key} ${hourLabel(h)}`);
          return (
            <Tooltip key={h}>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    aria-label={createLabel}
                    disabled={employees.length === 0}
                    className={cn(CREATE_SLOT_CLASS, "inset-x-0")}
                    style={{ top: units(h * HOUR), height: units(HOUR) }}
                    onClick={() => openCreate(day.dayStartMs + h * 3_600_000)}
                  />
                }
              />
              <TooltipContent>{createLabel}</TooltipContent>
            </Tooltip>
          );
        })}
        {/* The hour rules: one hairline per hour, under the slots (a border on each slot drew
            every hour as a tile of its own). */}
        {Array.from({ length: 23 }, (_, h) => (
          <div
            key={`rule-${h}`}
            aria-hidden
            className={`pointer-events-none absolute inset-x-0 border-t ${RULE}`}
            style={{ top: units((h + 1) * HOUR) }}
          />
        ))}
        {slots.map(({ item, lane, lanes }) => (
          <div
            key={item.key}
            data-cal-chip
            className="absolute max-w-md p-px"
            style={{
              top: units(dayFraction(item.atMs) * HOUR * 24),
              height: units((CHIP_SLOT_MS / 3_600_000) * HOUR),
              left: `${(lane / lanes) * 100}%`,
              width: `${100 / lanes}%`,
            }}
          >
            {chip(item, { block: true, narrow: lanes > 1 && view === "week" })}
          </div>
        ))}
        {isToday && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 h-px bg-primary"
            style={{ top: units(dayFraction(now) * HOUR * 24) }}
          />
        )}
      </div>
    );
  };

  /** The week and day views share one frame: a day header, then the scrolling hour grid with its gutter. */
  const timeGrid = (days: GridDay[]) => {
    const cols = days.length === 1 ? "grid-cols-[3rem_1fr]" : "grid-cols-[3rem_repeat(7,1fr)]";
    return (
      // The week runs out to the frame's edges when it scrolls sideways (PageFrameBleed); its
      // focus padding sits above and below, so the box is that much taller than the room.
      <PageFrameBleed aria-label={heading} className="h-[calc(100%+--spacing(2))]">
        <div className={`h-full ${days.length === 1 ? "" : "min-w-3xl"}`}>
          {/* The day header is the frame's fixed first row; the hours under it are the page's
              one scroller, as tall as the window leaves. */}
          <Card className="h-full gap-0 overflow-hidden py-0">
            <div
              className={`grid shrink-0 ${cols} border-b border-border text-xs font-medium text-muted-foreground`}
            >
              <div />
              {days.map((day) => {
                const isToday = day.key === todayKey;
                return (
                  <div
                    key={day.key}
                    aria-current={isToday ? "date" : undefined}
                    className={`flex items-center gap-1.5 border-l ${RULE} px-2 py-1.5 ${
                      isToday ? "text-foreground" : ""
                    }`}
                  >
                    {S.company.calendar.weekdays[(new Date(day.dayStartMs).getDay() + 6) % 7]}
                    <DayNumber ms={day.dayStartMs} today={isToday} />
                  </div>
                );
              })}
            </div>
            <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className={`grid ${cols}`}>
                <div className="relative" style={{ height: units(HOUR * 24) }}>
                  {Array.from({ length: 24 }, (_, h) => (
                    // Centred on its hour line.
                    <span
                      key={h}
                      className="absolute right-2 -translate-y-1/2 text-xs tabular-nums text-muted-foreground"
                      style={{ top: units(h * HOUR) }}
                    >
                      {h === 0 ? "" : hourLabel(h)}
                    </span>
                  ))}
                </div>
                {days.map(timeColumn)}
              </div>
            </div>
          </Card>
        </div>
      </PageFrameBleed>
    );
  };

  const grid =
    view === "month" ? (
      // The weekday row is the frame's fixed first row; the weeks under it share its height, and
      // scroll only in a window too low to give each one two lines. The seven columns always share the
      // width, so the month never scrolls sideways.
      <Card className="@container/month h-full gap-0 overflow-hidden py-0">
        <div className="grid shrink-0 grid-cols-7 border-b border-border text-xs font-medium text-muted-foreground">
          {S.company.calendar.weekdays.map((w) => (
            <span
              key={w}
              className="truncate py-1.5 text-center @2xl/month:px-3 @2xl/month:text-start"
            >
              {w}
            </span>
          ))}
        </div>
        <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {/* A day with one event, never seen: what its lines measure (useDayLines). */}
          <div ref={sampleRef} aria-hidden className="invisible absolute p-1">
            <DayNumber ms={range.startMs} today={false} />
            <div className="mt-1 pb-1">
              <Button size="xs" tabIndex={-1}>
                0
              </Button>
            </div>
          </div>
          <div className="grid min-h-full auto-rows-fr">
            {weeks.map((row, r) => (
              <div
                key={r}
                data-cal-week
                className={cn("grid min-h-20 grid-cols-7 border-b last:border-b-0", RULE)}
              >
                {row.map(monthCell)}
              </div>
            ))}
          </div>
        </div>
      </Card>
    ) : view === "week" ? (
      timeGrid(weekDays(anchor))
    ) : (
      timeGrid([{ key: dayKey(anchor), dayStartMs: range.startMs, inMonth: true }])
    );

  /** The stored event a form edits; undefined when it creates one. */
  const editedEvent = (form: EventDraft) =>
    form.editing != null
      ? (events ?? []).find(
          (e) => e.agentId === form.editing?.agentId && e.name === form.editing?.name,
        )
      : undefined;

  const filterItems = [
    { value: ALL, label: S.company.calendar.allEmployees },
    ...employees.map((e) => ({ value: e.agentId, label: e.name })),
  ];
  const filterFace = (agentId: string) =>
    agentId !== ALL && <EmployeeAvatar id={agentId} size={FACE} className="rounded-md" />;

  return (
    // `fill`: the title and the toolbar stay put and the grid is the one scroller.
    <OrgPage title={S.nav.org.calendar} actions={actions} wide fill>
      {/* The period's toolbar: previous / today / next as one control, the period, the filter. */}
      <div className="mb-4 flex shrink-0 flex-wrap items-center gap-3">
        <ButtonGroup>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon"
                  variant="outline"
                  aria-label={S.company.calendar.prev}
                  onClick={() => setAnchor((a) => shiftAnchor(a, view, -1))}
                >
                  <ChevronLeftIcon />
                </Button>
              }
            />
            <TooltipContent>{S.company.calendar.prev}</TooltipContent>
          </Tooltip>
          <Button variant="outline" onClick={() => setAnchor(Date.now())}>
            {S.company.calendar.today}
          </Button>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon"
                  variant="outline"
                  aria-label={S.company.calendar.next}
                  onClick={() => setAnchor((a) => shiftAnchor(a, view, 1))}
                >
                  <ChevronRightIcon />
                </Button>
              }
            />
            <TooltipContent>{S.company.calendar.next}</TooltipContent>
          </Tooltip>
        </ButtonGroup>
        <h2 className="text-sm font-medium tabular-nums">{heading}</h2>
        <Select
          items={filterItems}
          value={employeeFilter === "" ? ALL : employeeFilter}
          onValueChange={(v) => setEmployeeFilter(v === null || v === ALL ? "" : String(v))}
        >
          <SelectTrigger
            className="ml-auto w-48 max-w-full max-sm:w-full"
            aria-label={S.company.calendar.filterEmployee}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {filterItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {filterFace(item.value)}
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {failed !== null && (
        <ReadFailed
          className="mb-4 shrink-0"
          title={
            events === null
              ? S.readFailed.orgCalendar
              : chart === null
                ? S.readFailed.orgEmployees
                : S.readFailed.stale
          }
          cause={failed.cause}
          context={{ what: "an organization's calendar could not be loaded" }}
          onRetry={load}
        />
      )}

      {events !== null && events.length === 0 && invalidFiles.length === 0 && !hintDismissed && (
        <Alert className="mb-4 shrink-0">
          <InfoIcon />
          <AlertDescription>{S.company.calendar.emptyHint}</AlertDescription>
          <AlertAction>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={S.company.calendar.dismissHint}
                    onClick={() => {
                      dismissHint(emptyHintKey);
                      setHintDismissed(true);
                    }}
                  >
                    <XIcon />
                  </Button>
                }
              />
              <TooltipContent>{S.company.calendar.dismissHint}</TooltipContent>
            </Tooltip>
          </AlertAction>
        </Alert>
      )}

      {/* Files the server could not read are said above the grid: the grid takes what is left. */}
      {invalidFiles.length > 0 && (
        <Alert variant="destructive" className="mb-4 shrink-0">
          <CircleAlertIcon />
          <AlertTitle>{S.company.calendar.invalidFiles}</AlertTitle>
          <AlertDescription>
            <ul className="flex flex-col gap-1">
              {invalidFiles.map((f) => (
                <li key={`${f.agentId}/${f.name}`}>
                  <code>
                    {f.agentId}/{f.name}
                  </code>
                  {`: ${f.error}`}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {/* Not a clip: the week grid bleeds over the gutters (min-h-64 already stops the flex
          item growing to its content). */}
      <div ref={gridBox} className="min-h-64 flex-1">
        {/* Without the events, empty days would say that nothing is planned. */}
        {events !== null ? grid : failed === null && <CalendarSkeleton view={view} />}
      </div>

      {/* The event editor: the scheduled-task form minus its target, beside the calendar. */}
      {/* It stays mounted through its exit, with the form it was opened on. */}
      <DialogPresence when={opened}>
        {(opening, presence) => (
          <CalendarEventDialog
            {...presence}
            opening={opening}
            event={editedEvent(opening)}
            employees={employees}
            busy={busy}
            onClose={() => setOpened(null)}
            daysKnown={daysKnown}
            onSave={save}
            onDelete={setDeleting}
            onOpenDesk={(agentId) => void openDesk(agentId)}
          />
        )}
      </DialogPresence>
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{S.company.calendar.delete}</AlertDialogTitle>
            <AlertDialogDescription>
              {S.company.calendar.deleteConfirm(deleting?.name ?? "")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={() => void remove()}>
              {S.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </OrgPage>
  );
}

/**
 * The events a month cell could not fit, behind the count that stands for them: a ghost Button
 * that opens the day in a Popover — every event of it in time order as an ItemGroup, and a link
 * into the day view. It sits over the cell's create button rather than inside it, so reading
 * "3 more" never opens the create form. An event in it closes the popover before opening.
 */
function DayOverflow({
  hidden,
  dateLabel,
  onOpenDay,
  children,
}: {
  /** How many events the cell could not show — what the trigger counts. */
  hidden: number;
  /** The day the popover heads with, as the day view names it ("2026-09-08 Tue"). */
  dateLabel: string;
  onOpenDay: () => void;
  /** The day's rows; `close` puts the popover away as one of them opens its event. */
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            aria-label={S.company.calendar.moreEventsExpand(hidden)}
            className="w-full justify-start px-1.5 font-normal text-muted-foreground"
          />
        }
      >
        {S.company.calendar.moreEvents(hidden)}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <PopoverHeader className="flex-row items-center justify-between gap-2">
          <PopoverTitle className="truncate tabular-nums">{dateLabel}</PopoverTitle>
          <Button
            variant="link"
            size="xs"
            className="shrink-0 px-0"
            onClick={() => {
              close();
              onOpenDay();
            }}
          >
            {S.company.calendar.openDay}
          </Button>
        </PopoverHeader>
        <ItemGroup className="max-h-80 overflow-y-auto">{children(close)}</ItemGroup>
      </PopoverContent>
    </Popover>
  );
}

/** The grid's shape while the first fetch is out: the same frame, cells of placeholder instead of days. */
function CalendarSkeleton({ view }: { view: CalendarView }) {
  const columns = view === "day" ? 1 : 7;
  return (
    <Card className="h-full gap-0 overflow-hidden py-0" aria-busy="true">
      <div className="flex shrink-0 border-b border-border">
        {Array.from({ length: columns }, (_, i) => (
          <div key={i} className="flex-1 px-2 py-1.5">
            <Skeleton className="h-4 w-8" />
          </div>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 auto-rows-fr">
        {Array.from({ length: 5 }, (_, r) => (
          <div key={r} className={cn("flex border-b last:border-b-0", RULE)}>
            {Array.from({ length: columns }, (_, c) => (
              <div
                key={c}
                className={cn("flex flex-1 flex-col gap-2 border-r p-2 last:border-r-0", RULE)}
              >
                {view === "month" && <Skeleton className="h-4 w-5" />}
                {(r + c) % 3 === 0 && <Skeleton className="h-5 w-full max-w-md" />}
              </div>
            ))}
          </div>
        ))}
      </div>
    </Card>
  );
}
