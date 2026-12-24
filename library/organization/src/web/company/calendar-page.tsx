/**
 * The organization calendar: month / week / day views over every employee's events
 * (geometry in calendar-geom.ts), each employee marked by their face (EmployeeAvatar), a
 * legend of toggles that names each employee's cadence and doubles as the employee filter, and
 * one editor for creating and editing an event — the scheduled-task form minus its target
 * fields, with the employee as a select — in a Sheet, so the calendar stays in view beside it.
 *
 * The page is the kit's PageHeader (the view Segmented and the one primary action), then a
 * toolbar (a ButtonGroup of previous / today / next, the period, the employee Select), the
 * legend, and the grid. The grid itself is layout on a Card; an event is a small secondary
 * Button, a day's overflow a Popover holding an ItemGroup. The grid is always on screen: a
 * skeleton of it while the first fetch is out, the empty grid with a one-line note when the
 * organization has no events yet — dismissible, and repeated in the page's "?" so it stays
 * reachable — the grid plus an error Alert when a refetch fails. Past instances carry the
 * outcome the scheduler recorded. The editor's Save (Create) writes at once — it is live once
 * a field changed and every required one is filled — and reports back whatever the server has
 * to say about the rota; deleting confirms first in an AlertDialog, and closing the editor with
 * unsaved edits asks first.
 *
 * An empty slot — a month cell, an hour row — is itself the control that creates there: a ghost
 * Button laid under the event buttons, which names the time it would create at and spells out
 * 「新建日程」 while it is hovered or focused. A month cell keeps its last line free for that
 * hint, so a day that already has events still says what its empty space does.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DialogPresence,
  type DialogPresenceProps,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";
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
  Badge,
  Button,
  ButtonGroup,
  Card,
  DatePicker,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Item,
  ItemActions,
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
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Switch,
  Textarea,
  Toggle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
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
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import {
  api,
  S,
  formatDateTime,
  useDocumentTitle,
  useAuth,
  toastApiError,
  ReadFailed,
} from "@prismshadow/penguin-web/internal";

import { useCompany } from "./company-state";
import { EmployeeAvatar } from "./employee-avatar";
import { OrgPage, useOrg } from "./org-layout";
import {
  cadenceOf,
  chipLanes,
  dayFraction,
  dayKey,
  expandEvents,
  instancesByDay,
  legendState,
  monthGrid,
  parsePeriodMs,
  shiftAnchor,
  timeLabel,
  toLocalInput,
  viewRange,
  weekDays,
  type Cadence,
  type CalendarView,
  type EventInstance,
  type GridDay,
} from "./calendar-geom";

import { dismissHint, hintKey, isHintDismissed } from "./page-hints";

/**
 * A recorded outcome's ink, in the status colours: a run that fired is a success, a missed or
 * failed one destructive, a queued or paused one quiet. Never an employee's colour: the face
 * beside it already says whose run it was.
 */
const OUTCOME_INK: Record<OrgCalendarOutcome, string> = {
  fired: "text-success",
  queued: "text-muted-foreground",
  paused: "text-muted-foreground",
  missed: "text-destructive",
  error: "text-destructive",
};

/** The mark a recorded outcome leaves on its instance: a check, an hourglass, a pause, a cross, an alert. */
const OUTCOME_ICON: Record<OrgCalendarOutcome, LucideIcon> = {
  fired: CheckIcon,
  queued: HourglassIcon,
  paused: PauseIcon,
  missed: XIcon,
  error: CircleAlertIcon,
};

/**
 * An employee's face where a calendar names them — a chip, a legend toggle, an overflow row: the
 * avatar at 16px, squared off as the sidebar's desks draw it. Identity is the face, never a hue
 * (the chart ramp is one hue in light steps and cannot tell three people apart), and the name
 * is always beside it or in the event's hint.
 */
const FACE = 16;
/** The phone-width month cell's per-day faces: small enough that three and the count share a 50px column. */
const DAY_FACE = 12;

/**
 * The chip's forms follow its own width (a container query on the chip, so the month cell, a
 * week column and a lane all get it): from 5rem the face and the title, below that the face
 * alone. A month chip adds the time from 8rem; a week or day grid chip never prints it, since
 * the grid's rows already give it (it stays in the hint), so the title gets the width. The 5rem
 * step keeps a title's visible stem at four CJK characters or eight Latin ones at least, after
 * the 16px face, the gap and the paddings.
 */
const CHIP_TITLE = "hidden @min-[5rem]/chip:block";
const CHIP_TIME = "hidden @min-[8rem]/chip:inline";
/**
 * A month cell under 5.5rem (a phone, or a 768 window with the sidebar open) draws the day as
 * faces and a count instead of chips: the chip's title step plus the cell's padding, at either
 * spacing unit. Both forms are in the cell; the cell's width shows one (class names spelled out
 * for the compiler).
 */
const DAY_COMPACT = "@min-[5.5rem]/day:hidden";
const DAY_FULL = "hidden @min-[5.5rem]/day:block";
/** The weekday heading over such a column: centred over the compact form, inset over chips. */
const DAY_HEAD = "text-center @min-[5.5rem]/day:px-2 @min-[5.5rem]/day:text-left";

/** The filter's value for "every employee" (a Select item needs a non-empty value). */
const ALL = "*";

/** The one-pixel lines of the month and time grids. */
const RULE = "border-border/60";

/** Hour rows of the day and week columns (px per hour): a day is 24 × this tall. */
const HOUR_PX = 44;
/** The footprint of an event in those columns: half an hour, the smallest slot a line of text fits at this row height. */
const CHIP_SLOT_MS = 30 * 60_000;
/** The columns open scrolled to 06:00 and show sixteen hours; the night is reached by scrolling. */
const VISIBLE_FROM_HOUR = 6;
const VISIBLE_HOURS = 16;
/** Events shown per month cell before the rest fold into a count. */
const MONTH_CELL_CHIPS = 3;

/**
 * The create control that fills an empty calendar slot — a month cell, an hour row of the week
 * and day columns: a ghost Button, so it takes focus, the keyboard and the kit's hover wash. It
 * lies *under* the events drawn in the same cell (later in the DOM, so they paint above it
 * without a layer of their own): an event is a button too, and a button may not nest inside a
 * button. With nobody hired there is no event to create, so the slot is disabled.
 * Positioning is the call site's.
 */
const CREATE_SLOT_CLASS = "group/slot absolute h-auto rounded-sm p-0";

/**
 * What the slot under the pointer would do, spelled out inside it: a plus and 「新建日程」,
 * shown while its own slot is hovered or focused. A month cell keeps its last line for it, below
 * the events, so it is never covered there.
 */
function CreateSlotHint({ className = "" }: { className?: string }) {
  return (
    <span
      className={`pointer-events-none inline-flex items-center gap-1 text-xs text-muted-foreground opacity-0 transition-opacity group-hover/slot:opacity-100 group-focus-visible/slot:opacity-100 ${className}`}
    >
      <PlusIcon />
      {S.company.calendar.create}
    </span>
  );
}

interface FormState {
  /** Editing an existing event (its file is fixed): agentId + name; null when creating. */
  editing: { agentId: string; name: string } | null;
  agentId: string;
  name: string;
  title: string;
  prompt: string;
  enabled: boolean;
  startAt: string;
  endAt: string;
  period: string;
}

function cadenceLabel(c: Cadence): string {
  const t = S.company.calendar.cadence;
  switch (c.kind) {
    case "once":
      return t.once;
    case "minutes":
      return t.minutes(c.n);
    case "hours":
      return t.hours(c.n);
    case "days":
      return c.n === 1 ? t.daily(c.time) : t.days(c.n, c.time);
    case "weeks":
      return c.n === 1 ? t.weekly(c.time) : t.weeks(c.n, c.time);
    default:
      return t.invalid;
  }
}

const hourLabel = (h: number) => `${h < 10 ? "0" : ""}${h}:00`;

export function CalendarPage() {
  const { projectId, orgId, org } = useOrg();
  const navigate = useNavigate();
  const company = useCompany();
  const { user } = useAuth();
  useDocumentTitle(org ? `${org.name} · ${S.nav.org.calendar}` : S.nav.org.calendar);
  const [events, setEvents] = useState<OrgCalendarItem[] | null>(null);
  const [invalidFiles, setInvalidFiles] = useState<
    Array<{ agentId: string; name: string; error: string }>
  >([]);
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
  const [opened, setOpened] = useState<FormState | null>(null);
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
  // The day and week columns open at the working hours (the hour label sits astride its
  // line, so the scroll stops a few pixels short of it); the night above is one scroll away.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && view !== "month") el.scrollTop = VISIBLE_FROM_HOUR * HOUR_PX - 10;
  }, [view, loaded]);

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

  const openCreate = (atMs?: number) => {
    setOpened({
      editing: null,
      agentId: employeeFilter || (employees[0]?.agentId ?? ""),
      name: "",
      title: "",
      prompt: "",
      enabled: true,
      startAt: toLocalInput(new Date(atMs ?? Date.now()).toISOString()),
      endAt: "",
      period: "",
    });
  };
  const openEdit = (ev: OrgCalendarItem) => {
    setOpened({
      editing: { agentId: ev.agentId, name: ev.name },
      agentId: ev.agentId,
      name: ev.name,
      title: ev.title ?? "",
      prompt: ev.prompt,
      enabled: ev.enabled,
      startAt: toLocalInput(ev.startAt),
      endAt: toLocalInput(ev.endAt),
      period: ev.period ?? "",
    });
  };
  /** Writes the dialog's event; resolves with whether it landed (the dialog then closes). */
  const save = async (form: FormState): Promise<boolean> => {
    setBusy(true);
    try {
      const body = {
        ...(form.title.trim() ? { title: form.title.trim() } : {}),
        prompt: form.prompt,
        enabled: form.enabled,
        startAt: new Date(form.startAt).toISOString(),
        ...(form.period.trim() ? { period: form.period.trim() } : {}),
        ...(form.endAt ? { endAt: new Date(form.endAt).toISOString() } : {}),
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
              name: form.name.trim(),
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

  /** The words an event's hint and accessible name carry: title, time, employee, outcome, state. */
  const eventSummary = (i: EventInstance) => {
    const outcome = i.outcome;
    return [
      `${i.event.title ?? i.event.name} ${timeLabel(i.atMs)}`,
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
   * A chip's leading mark: the employee's face, with the recorded outcome — once there is one —
   * as a small status-coloured badge on its corner, so the face (who) and the outcome (how it
   * went) are both read at the chip's smallest form.
   */
  const leadingMark = (i: EventInstance) => {
    const Mark = i.outcome !== null ? OUTCOME_ICON[i.outcome] : null;
    return (
      <span className="relative inline-flex">
        <EmployeeAvatar id={i.event.agentId} size={FACE} className="rounded-md" />
        {Mark !== null && i.outcome !== null && (
          <span
            data-cal-outcome={i.outcome}
            className="absolute -right-1 -bottom-1 inline-flex size-2.5 items-center justify-center rounded-full bg-background"
          >
            <Mark strokeWidth={3.5} className={`size-2! ${OUTCOME_INK[i.outcome]}`} />
          </span>
        )}
      </span>
    );
  };

  /**
   * One event instance: a small secondary Button with its leading mark (the employee's dot, or
   * the recorded outcome's mark), the title and the time. A past instance without an outcome fades,
   * and a disabled or paused event is struck through, so it says it will not fire. Its hint (and
   * accessible name) says all of that in words.
   *
   * It opens its event and nothing else: wherever an event is drawn, the cell's create button is
   * a *sibling* laid under it rather than an ancestor, so the click never reaches the create form.
   */
  const chip = (i: EventInstance, opts: { block?: boolean } = {}) => {
    const label = i.event.title ?? i.event.name;
    const inert = !i.event.enabled || i.event.paused;
    const summary = eventSummary(i);
    return (
      // The chip's own width picks its form (CHIP_TITLE, CHIP_TIME): a lane, a week column
      // and a month cell each get the form their width allows.
      <div
        key={i.key}
        data-cal-chip
        className={`@container/chip w-full ${opts.block ? "h-full" : ""}`}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              // A past or switched-off event is drawn without the fill, in the muted ink at full
              // opacity: a faded chip on the fill fell under 4.5:1.
              <Button
                variant={(i.past && i.outcome === null) || inert ? "ghost" : "secondary"}
                size="xs"
                aria-label={summary}
                onClick={() => openEdit(i.event)}
                className={`w-full min-w-0 justify-center gap-1 px-1 font-normal @min-[5rem]/chip:justify-start ${
                  opts.block ? "h-full items-start py-0.5" : ""
                } ${(i.past && i.outcome === null) || inert ? "text-muted-foreground" : ""} ${
                  inert ? "line-through" : ""
                }`}
              >
                {/* The leading slot, one width on every chip: the employee's face, with the
                  outcome's badge on it once the instance has run, so the time stays in one
                  column. The slot is one line tall, so the face rides the first line's centre
                  in a top-aligned block chip too. */}
                <span aria-hidden className="flex h-lh shrink-0 items-center justify-center">
                  {leadingMark(i)}
                </span>
                {/* The title first: in a narrow cell the time goes before the title is cut. */}
                <span data-cal-title className={`${CHIP_TITLE} min-w-0 flex-1 truncate text-left`}>
                  {label}
                </span>
                {/* A grid chip sits on its time's row, so only a month chip prints the time. */}
                {!opts.block && (
                  <span
                    data-cal-time
                    className={`${CHIP_TIME} shrink-0 tabular-nums text-muted-foreground`}
                  >
                    {timeLabel(i.atMs)}
                  </span>
                )}
              </Button>
            }
          />
          <TooltipContent>{summary}</TooltipContent>
        </Tooltip>
      </div>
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
        className={`${DAY_COMPACT} h-full min-h-14 w-full min-w-0 flex-col justify-start gap-1 rounded-none px-0 py-1.5 font-normal`}
      >
        <span
          aria-current={isToday ? "date" : undefined}
          className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs tabular-nums ${
            isToday ? "bg-primary font-medium text-primary-foreground" : ""
          }`}
        >
          {new Date(day.dayStartMs).getDate()}
        </span>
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
   * A month cell: the day number, up to three events, the rest folded into a Popover that lists
   * the whole day. Creating at 09:00 is the cell's own full-bleed ghost Button, laid under that
   * content; the content above it lets the pointer through to it, and each event takes its
   * pointer back, so only the bare cell creates. The events stop one line short of the bottom,
   * which is the line the create hint draws on.
   */
  const monthCell = (day: GridDay) => {
    const list = byDay.get(day.key) ?? [];
    const shown = list.slice(0, MONTH_CELL_CHIPS);
    const isToday = day.key === todayKey;
    const createMs = day.dayStartMs + 9 * 3_600_000;
    const weekday = S.company.calendar.weekdays[(new Date(day.dayStartMs).getDay() + 6) % 7] ?? "";
    const createLabel = S.company.calendar.createAt(`${day.key} 09:00`);
    return (
      // Both forms are drawn and the cell's width shows one (DAY_COMPACT / DAY_FULL).
      <div
        key={day.key}
        className={`@container/day min-w-0 border-r ${RULE} last:border-r-0 ${
          day.inMonth ? "" : "bg-muted/40 text-muted-foreground"
        }`}
      >
        {monthCellCompact(day)}
        <div className={`${DAY_FULL} relative h-full min-h-24 p-1`}>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  aria-label={createLabel}
                  disabled={employees.length === 0}
                  onClick={() => openCreate(createMs)}
                  className={`${CREATE_SLOT_CLASS} inset-0`}
                >
                  <CreateSlotHint className="absolute inset-x-0 bottom-1 justify-center" />
                </Button>
              }
            />
            <TooltipContent>{createLabel}</TooltipContent>
          </Tooltip>
          <div className="pointer-events-none relative pb-5">
            <p className="mb-1 flex h-5 items-center">
              <span
                aria-current={isToday ? "date" : undefined}
                className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs tabular-nums ${
                  isToday
                    ? "bg-primary font-medium text-primary-foreground"
                    : day.inMonth
                      ? "text-foreground"
                      : "text-muted-foreground"
                }`}
              >
                {new Date(day.dayStartMs).getDate()}
              </span>
            </p>
            <div className="flex flex-col gap-1">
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
                        const inert = !i.event.enabled || i.event.paused;
                        return (
                          <Item
                            key={i.key}
                            size="sm"
                            render={<button type="button" />}
                            aria-label={eventSummary(i)}
                            onClick={() => {
                              close();
                              openEdit(i.event);
                            }}
                            className={
                              inert || (i.past && i.outcome === null) ? "text-muted-foreground" : ""
                            }
                          >
                            <ItemMedia>
                              <EmployeeAvatar
                                id={i.event.agentId}
                                size={FACE}
                                className="rounded-md"
                              />
                            </ItemMedia>
                            <ItemContent>
                              <ItemTitle className={inert ? "line-through" : ""}>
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
                          </Item>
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
    const chipHeight = (CHIP_SLOT_MS / 3_600_000) * HOUR_PX - 2;
    const isToday = day.key === todayKey;
    return (
      <div
        key={day.key}
        className={`relative border-l ${RULE} ${isToday ? "bg-muted/30" : ""}`}
        style={{ height: HOUR_PX * 24 }}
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
                    className={`${CREATE_SLOT_CLASS} inset-x-0 rounded-none`}
                    style={{ top: h * HOUR_PX, height: HOUR_PX }}
                    onClick={() => openCreate(day.dayStartMs + h * 3_600_000)}
                  >
                    <CreateSlotHint />
                  </Button>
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
            style={{ top: (h + 1) * HOUR_PX }}
          />
        ))}
        {slots.map(({ item, lane, lanes }) => (
          <div
            key={item.key}
            className="absolute"
            style={{
              top: dayFraction(item.atMs) * HOUR_PX * 24 + 1,
              height: chipHeight,
              left: `calc(${(lane / lanes) * 100}% + 2px)`,
              width: `calc(${100 / lanes}% - 4px)`,
            }}
          >
            {chip(item, { block: true })}
          </div>
        ))}
        {isToday && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 flex items-center"
            style={{ top: dayFraction(now) * HOUR_PX * 24 - 1 }}
          >
            <span className="-ml-1 size-2 rounded-full bg-primary" />
            <span className="h-0.5 flex-1 bg-primary" />
          </div>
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
        <div className={`h-full ${days.length === 1 ? "" : "min-w-[52rem]"}`}>
          {/* The day header is the frame's fixed first row; the hours under it are the page's
              one scroller, as tall as the window leaves. */}
          <Card className="h-full gap-0 overflow-hidden py-0">
            <div
              className={`grid shrink-0 ${cols} border-b border-border text-xs font-medium text-muted-foreground`}
            >
              <div />
              {days.map((day) => {
                const d = new Date(day.dayStartMs);
                const isToday = day.key === todayKey;
                return (
                  <div
                    key={day.key}
                    aria-current={isToday ? "date" : undefined}
                    className={`flex items-center gap-1.5 border-l ${RULE} px-2 py-1.5 ${
                      isToday ? "text-foreground" : ""
                    }`}
                  >
                    {S.company.calendar.weekdays[(d.getDay() + 6) % 7]}
                    <span
                      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 tabular-nums ${
                        isToday ? "bg-primary text-primary-foreground" : ""
                      }`}
                    >
                      {d.getDate()}
                    </span>
                  </div>
                );
              })}
            </div>
            <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className={`grid ${cols}`}>
                <div className="relative" style={{ height: HOUR_PX * 24 }}>
                  {Array.from({ length: 24 }, (_, h) => (
                    // Centred on its hour line: half the label's 16px line box above it.
                    <span
                      key={h}
                      className="absolute right-2 text-xs tabular-nums text-muted-foreground"
                      style={{ top: h * HOUR_PX - 8 }}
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
      <div className="h-full">
        {/* The seven columns always share the width: a column too narrow for chips draws its
            days as faces and a count (DAY_COMPACT), so the month never scrolls sideways. */}
        <div className="h-full">
          {/* The weekday row is the frame's fixed first row; the weeks under it are the page's
              one scroller, and share its height when the window has room for them. */}
          <Card className="h-full gap-0 overflow-hidden py-0">
            <div className="grid shrink-0 grid-cols-7 border-b border-border text-xs font-medium text-muted-foreground">
              {S.company.calendar.weekdays.map((w) => (
                <div key={w} className="@container/day min-w-0 py-1.5">
                  <span className={`block truncate ${DAY_HEAD}`}>{w}</span>
                </div>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className="grid min-h-full auto-rows-fr">
                {monthGrid(anchor).map((row, r) => (
                  <div
                    key={r}
                    data-cal-week
                    className={`grid grid-cols-7 border-b ${RULE} last:border-b-0`}
                  >
                    {row.map(monthCell)}
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </div>
      </div>
    ) : view === "week" ? (
      timeGrid(weekDays(anchor))
    ) : (
      timeGrid([{ key: dayKey(anchor), dayStartMs: range.startMs, inMonth: true }])
    );

  /** The stored event a form edits; undefined when it creates one. */
  const editedEvent = (form: FormState) =>
    form.editing != null
      ? (events ?? []).find(
          (e) => e.agentId === form.editing?.agentId && e.name === form.editing?.name,
        )
      : undefined;

  const filterItems = [
    { value: ALL, label: S.company.calendar.allEmployees },
    ...employees.map((e) => ({ value: e.agentId, label: e.name })),
  ];

  return (
    // `fill`: the title, the toolbar and the legend stay put and the grid is the one scroller.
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
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Legend: one Toggle per employee in the chart's order, naming its cadences; pressing one
          filters to it (the others read struck through), pressing it again shows everyone. The
          hint says what the press does and lists every cadence, which the entry may cut. */}
      {employees.length > 0 && (
        // One row on a phone, scrolled sideways out to the frame's edges, so the grid keeps
        // the height; from sm it wraps. The bleed's focus padding takes 4px of the gap under it.
        <PageFrameBleed
          data-cal-legend
          aria-label={S.company.calendar.filterEmployee}
          className="mb-3 flex shrink-0 gap-1 sm:flex-wrap"
        >
          {employees.map((e) => {
            const own = (events ?? []).filter((ev) => ev.agentId === e.agentId);
            const cadences = own.map((ev) =>
              S.company.calendar.legendEntry(ev.title ?? ev.name, cadenceLabel(cadenceOf(ev))),
            );
            const shown = cadences.slice(0, 2);
            const rest = cadences.length - shown.length;
            const state = legendState(employeeFilter, e.agentId);
            const active = state === "pressed";
            const struck = state === "struck";
            const action = active
              ? S.company.calendar.allEmployees
              : S.company.calendar.legendFilter(e.name);
            return (
              <Tooltip key={e.agentId}>
                <TooltipTrigger
                  render={
                    <Toggle
                      size="sm"
                      pressed={active}
                      onPressedChange={(on) => setEmployeeFilter(on ? e.agentId : "")}
                      className={`min-w-0 justify-start font-normal max-sm:shrink-0 sm:max-w-full ${struck ? "text-muted-foreground line-through" : ""}`}
                    >
                      <EmployeeAvatar
                        id={e.agentId}
                        size={FACE}
                        className={`shrink-0 rounded-md transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) ${struck ? "opacity-40 grayscale" : ""}`}
                      />
                      {/* The name and the schedule in two weights; both give way before the
                          toggle leaves the screen (the hint holds the whole). */}
                      <span className={`min-w-0 shrink truncate ${struck ? "" : "font-medium"}`}>
                        {e.name}
                      </span>
                      {/* Nobody is said to have no events before the events have come. */}
                      {events !== null && (
                        <span className="min-w-0 truncate text-muted-foreground">
                          {cadences.length === 0
                            ? S.company.calendar.legendEmpty
                            : `${shown.join(S.company.calendar.legendSeparator)}${rest > 0 ? ` +${rest}` : ""}`}
                        </span>
                      )}
                    </Toggle>
                  }
                />
                <TooltipContent>
                  {
                    <span className="flex max-w-72 flex-col">
                      <span>{action}</span>
                      {cadences.length > 0 && (
                        <span>{cadences.join(S.company.calendar.legendSeparator)}</span>
                      )}
                    </span>
                  }
                </TooltipContent>
              </Tooltip>
            );
          })}
        </PageFrameBleed>
      )}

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

/** The server's rule for a calendar file's stem (paths.ts CALENDAR_EVENT_NAME_PATTERN). */
const EVENT_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** The shortest period the scheduler runs (the period hint says 5m). */
const MIN_PERIOD_MS = 5 * 60_000;

interface EventErrors {
  agentId?: string;
  name?: string;
  prompt?: string;
  startAt?: string;
  period?: string;
}

/** What is wrong with an event's draft, field by field, each with its fix; empty when it can be saved. */
function eventErrors(draft: FormState): EventErrors {
  const words = S.company.calendar;
  const out: EventErrors = {};
  if (draft.agentId === "") out.agentId = words.errEmployee;
  if (!EVENT_NAME_PATTERN.test(draft.name.trim())) out.name = words.errName;
  if (draft.prompt.trim() === "") out.prompt = words.errPrompt;
  if (draft.startAt === "") out.startAt = words.errStart;
  const period = draft.period.trim();
  if (period !== "") {
    const ms = parsePeriodMs(period);
    if (ms === null || ms < MIN_PERIOD_MS) out.period = words.errPeriod;
  }
  return out;
}

/**
 * The event editor, in a Sheet beside the calendar, mounted once per opening: its fields are a
 * draft of the event it opened on (a blank one at the clicked time, or the stored event). Save —
 * Create for a new event — is always pressable (the kit's Forms pattern): it checks the form,
 * puts each problem under its field and focuses the first, and otherwise writes at once (an
 * unchanged event just closes); optional fields say so, required ones carry native `required`; closing with unsaved edits asks first, and nothing closes it while a write is
 * in flight. Delete hands the event to the page's own AlertDialog (the one modal a sheet may
 * open). Exported for test/company-dialogs-guard.test.ts.
 */
export function CalendarEventDialog({
  opening,
  event,
  employees,
  busy,
  onClose,
  onSave,
  onDelete,
  onOpenDesk,
  open = true,
  onOpenChangeComplete,
}: DialogPresenceProps & {
  opening: FormState;
  /** The stored event being edited, for its run facts; undefined when creating. */
  event: OrgCalendarItem | undefined;
  employees: OrgChartResponse["employees"];
  busy: boolean;
  onClose: () => void;
  /** Writes the draft; resolves with whether it landed. */
  onSave: (form: FormState) => Promise<boolean>;
  onDelete: (target: { agentId: string; name: string }) => void;
  onOpenDesk: (agentId: string) => void;
}) {
  const form = useFormDraft(opening, {
    normalize: (f) => ({
      ...f,
      name: f.name.trim(),
      title: f.title.trim(),
      period: f.period.trim(),
    }),
  });
  const draft = form.draft;
  const set = form.patch;
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const ids = useId();
  const id = (part: string) => `${ids}-${part}`;
  // Nothing is checked until the first press of Save; after it, each field is rechecked as it
  // changes (the kit's Forms pattern).
  const [submitted, setSubmitted] = useState(false);
  const errors = submitted ? eventErrors(draft) : {};
  const errorId = (part: keyof EventErrors) => (errors[part] ? id(`${part}-error`) : undefined);
  const save = () => {
    setSubmitted(true);
    const found = eventErrors(draft);
    const first = (["agentId", "name", "prompt", "startAt", "period"] as const).find(
      (k) => found[k] !== undefined,
    );
    if (first !== undefined) {
      document.getElementById(id(first === "agentId" ? "employee" : first))?.focus();
      return;
    }
    if (draft.editing !== null && !form.dirty) {
      onClose();
      return;
    }
    void onSave(draft);
  };
  const employeeItems = employees.map((e) => ({ value: e.agentId, label: e.name }));

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
      {...(onOpenChangeComplete ? { onOpenChangeComplete } : {})}
    >
      <SheetContent className="sm:max-w-md">
        <SheetHeader>
          <SheetTitle>
            {draft.editing !== null
              ? S.company.calendar.editTitle(event?.title?.trim() || draft.title || draft.name)
              : S.company.calendar.createTitle}
          </SheetTitle>
          {event?.paused === true && (
            <SheetDescription>
              <Badge variant="warning">{S.company.calendar.pausedNote}</Badge>
            </SheetDescription>
          )}
        </SheetHeader>
        {/* SheetBody: the one scroller, with the kit's fade at whichever edge hides rows. */}
        <SheetBody className="flex flex-col gap-6">
          {event !== undefined && event.invalidReason !== undefined && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertDescription>{event.invalidReason}</AlertDescription>
            </Alert>
          )}
          {event !== undefined &&
            (event.nextFireAt !== undefined || event.lastFiredAt !== undefined) && (
              <DescriptionList size="sm">
                {event.nextFireAt !== undefined && (
                  <DescriptionListItem>
                    <DescriptionListTerm>{S.company.calendar.nextFire}</DescriptionListTerm>
                    <DescriptionListDetails className="tabular-nums">
                      {formatDateTime(event.nextFireAt)}
                    </DescriptionListDetails>
                  </DescriptionListItem>
                )}
                {event.lastFiredAt !== undefined && (
                  <DescriptionListItem>
                    <DescriptionListTerm>{S.company.calendar.lastFired}</DescriptionListTerm>
                    <DescriptionListDetails className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                      {formatDateTime(event.lastFiredAt)}
                      {event.lastOutcome !== undefined && (
                        <span className={OUTCOME_INK[event.lastOutcome]}>
                          {S.company.calendarOutcomes[event.lastOutcome] ?? event.lastOutcome}
                        </span>
                      )}
                      {event.lastOutcome === "fired" && (
                        // A link in the line of text: no height of its own, so the label and the
                        // value stay on one baseline.
                        <Button
                          variant="link"
                          size="xs"
                          className="inline h-auto min-h-0 p-0 leading-[inherit] font-normal [font-size:inherit]"
                          onClick={() => onOpenDesk(event.agentId)}
                        >
                          {S.company.openDesk}
                        </Button>
                      )}
                    </DescriptionListDetails>
                  </DescriptionListItem>
                )}
              </DescriptionList>
            )}
          <FieldGroup>
            <Field data-invalid={errors.agentId ? true : undefined}>
              <FieldLabel htmlFor={id("employee")}>{S.company.calendar.employee}</FieldLabel>
              <Select
                items={employeeItems}
                value={draft.agentId}
                disabled={draft.editing !== null}
                onValueChange={(v) => set({ agentId: v === null ? "" : String(v) })}
              >
                <SelectTrigger
                  id={id("employee")}
                  className="w-full"
                  aria-required
                  aria-invalid={errors.agentId ? true : undefined}
                  aria-describedby={errorId("agentId")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {employeeItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.agentId && <FieldError id={errorId("agentId")}>{errors.agentId}</FieldError>}
            </Field>
            <Field data-invalid={errors.name ? true : undefined}>
              <FieldLabel
                htmlFor={id("name")}
                info={S.company.calendar.nameHint}
                infoSubject={S.company.calendar.name}
              >
                {S.company.calendar.name}
              </FieldLabel>
              <Input
                id={id("name")}
                required
                aria-invalid={errors.name ? true : undefined}
                aria-describedby={errorId("name")}
                value={draft.name}
                disabled={draft.editing !== null}
                onChange={(e) => set({ name: e.target.value })}
                className="font-mono"
                placeholder="daily_sweep"
                autoComplete="off"
              />
              {errors.name && <FieldError id={errorId("name")}>{errors.name}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor={id("title")} optional>
                {S.common.name}
              </FieldLabel>
              <Input
                id={id("title")}
                value={draft.title}
                onChange={(e) => set({ title: e.target.value })}
                autoComplete="off"
              />
            </Field>
            <Field data-invalid={errors.prompt ? true : undefined}>
              <FieldLabel
                htmlFor={id("prompt")}
                info={S.company.calendar.promptHint}
                infoSubject={S.company.calendar.prompt}
              >
                {S.company.calendar.prompt}
              </FieldLabel>
              <Textarea
                id={id("prompt")}
                required
                aria-invalid={errors.prompt ? true : undefined}
                aria-describedby={errorId("prompt")}
                rows={4}
                value={draft.prompt}
                onChange={(e) => set({ prompt: e.target.value })}
              />
              {errors.prompt && <FieldError id={errorId("prompt")}>{errors.prompt}</FieldError>}
            </Field>
            <Field data-invalid={errors.startAt ? true : undefined}>
              <FieldLabel
                info={S.company.calendar.staggerHint}
                infoSubject={S.company.calendar.startAt}
              >
                {S.company.calendar.startAt}
              </FieldLabel>
              <DatePicker
                id={id("startAt")}
                mode="datetime"
                required
                aria-invalid={errors.startAt ? true : undefined}
                aria-describedby={errorId("startAt")}
                value={draft.startAt}
                onValueChange={(startAt) => set({ startAt })}
                aria-label={S.company.calendar.startAt}
                className="w-full"
              />
              {errors.startAt && <FieldError id={errorId("startAt")}>{errors.startAt}</FieldError>}
            </Field>
            <Field data-invalid={errors.period ? true : undefined}>
              <FieldLabel htmlFor={id("period")} optional>
                {S.company.calendar.period}
              </FieldLabel>
              <Input
                id={id("period")}
                aria-invalid={errors.period ? true : undefined}
                value={draft.period}
                onChange={(e) => set({ period: e.target.value })}
                className="font-mono"
                placeholder="1d"
                autoComplete="off"
                aria-describedby={[id("period-hint"), errorId("period")].filter(Boolean).join(" ")}
              />
              <FieldDescription id={id("period-hint")}>
                {S.company.calendar.periodHint}
              </FieldDescription>
              {errors.period && <FieldError id={errorId("period")}>{errors.period}</FieldError>}
            </Field>
            <Field>
              <FieldLabel optional>{S.company.calendar.endAt}</FieldLabel>
              <DatePicker
                mode="datetime"
                value={draft.endAt}
                onValueChange={(endAt) => set({ endAt })}
                aria-label={S.company.calendar.endAt}
                className="w-full"
              />
            </Field>
            <Field orientation="horizontal">
              <Switch
                id={id("enabled")}
                checked={draft.enabled}
                onCheckedChange={(v) => set({ enabled: v })}
              />
              <FieldLabel htmlFor={id("enabled")} className="font-normal">
                {S.company.calendar.enabled}
              </FieldLabel>
            </Field>
          </FieldGroup>
        </SheetBody>
        <SheetFooter className="flex-row flex-wrap justify-end">
          {draft.editing !== null && (
            <Button
              variant="destructive"
              className="mr-auto"
              disabled={busy}
              onClick={() => {
                if (draft.editing !== null) onDelete(draft.editing);
              }}
            >
              {S.company.calendar.delete}
            </Button>
          )}
          <Button variant="outline" onClick={requestClose} disabled={busy}>
            {S.common.cancel}
          </Button>
          <Button disabled={busy} onClick={save}>
            {draft.editing !== null ? S.common.save : S.common.create}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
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
        <ItemGroup className="max-h-[60vh] overflow-y-auto">{children(close)}</ItemGroup>
      </PopoverContent>
    </Popover>
  );
}

/** The grid's shape while the first fetch is out: the same frame, cells of placeholder instead of days. */
function CalendarSkeleton({ view }: { view: CalendarView }) {
  if (view === "month") {
    return (
      <div aria-busy="true">
        <div>
          <Card className="gap-0 py-0">
            <div className="grid grid-cols-7 border-b border-border">
              {Array.from({ length: 7 }, (_, i) => (
                <div key={i} className="px-2 py-2">
                  <Skeleton className="h-3 w-8" />
                </div>
              ))}
            </div>
            {Array.from({ length: 5 }, (_, r) => (
              <div key={r} className={`grid grid-cols-7 border-b ${RULE} last:border-b-0`}>
                {Array.from({ length: 7 }, (_, c) => (
                  <div
                    key={c}
                    className={`flex min-h-24 flex-col gap-1 border-r ${RULE} p-1.5 last:border-r-0`}
                  >
                    <Skeleton className="h-3 w-4" />
                    {(r + c) % 3 === 0 && <Skeleton className="h-5 w-full" />}
                  </div>
                ))}
              </div>
            ))}
          </Card>
        </div>
      </div>
    );
  }
  return (
    <Card className="gap-0 py-0" aria-busy="true">
      <div className="flex gap-4 border-b border-border px-14 py-2">
        {Array.from({ length: view === "week" ? 7 : 1 }, (_, i) => (
          <Skeleton key={i} className="h-3 w-12" />
        ))}
      </div>
      <div className="flex flex-col p-2" style={{ height: VISIBLE_HOURS * HOUR_PX }}>
        {Array.from({ length: VISIBLE_HOURS }, (_, i) => (
          <div key={i} className="flex items-start gap-3" style={{ height: HOUR_PX }}>
            <Skeleton className="h-2.5 w-8" />
            {i % 4 === 1 && <Skeleton className="h-5 w-40" />}
          </div>
        ))}
      </div>
    </Card>
  );
}
