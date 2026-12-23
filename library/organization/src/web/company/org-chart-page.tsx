/**
 * The org chart: the reporting line as a top-down tree with the CEO at the top centre
 * (layout in org-chart-tree.ts), each node an employee card (chart-card.tsx). The card has
 * one menu and no other action: it opens the desk session, and holds the personnel actions
 * below that — hire a subordinate, set budget, set the thinking level (the employee's Agent
 * config, which its desk reads), change the reporting line, renew the desk (a fresh desk
 * session, and the workspace it runs in), leave. The hire, budget, thinking-level and reporting
 * line dialogs write on their Save (employee-dialogs.tsx); the desk renewal is a confirmation of
 * its own, and leaving confirms before it writes. An employee whose Agent was deleted keeps only what needs no Agent — no
 * desk to open or renew, no config to write — so 「离任」 is how it is removed; a deleted CEO
 * cannot leave, and the page says how to restore it instead. The card owns when that menu is open (three
 * gestures reach it — see chart-card.tsx); this page only supplies the rows, against the
 * panel's own close, and bumps `viewEpoch` whenever the canvas moves the cards out from under
 * an open one.
 *
 * A card's state dot is NOT the chart's own `state`: that snapshot is re-read on organization
 * events, and a run ending publishes none of them, so an employee that finished would keep its
 * running dot until something unrelated moved. The dots read the session list's live statuses
 * instead (org-sessions.ts, liveEmployeeStates), falling back to the snapshot per employee.
 *
 * The drawing is a canvas, not a page section: the frame fills what is left of the window and
 * clips, and the whole tree is one absolutely positioned layer placed by a single transform,
 * so panning and zooming never re-layout a card. It opens fitted — the whole tree visible and
 * centred — unless that would draw the captions under 11px: then it opens at the readable
 * scale (CHART_READABLE_SCALE) with the root centred, and every side the cards run past fades
 * out so the reader sees the tree continues. No view ever goes below that scale — not the
 * percent button, not −, not the wheel. From there the wheel zooms around the cursor, a drag
 * anywhere that is not a control pans, and the header's − / + step around the frame's centre
 * while the percent readout goes back to the opening view. The fit is re-taken as the drawing or the frame changes size
 * (a hire widens the tree, a sidebar collapse widens the frame) until the reader moves the
 * view themselves; from then on it is theirs, and only the percent button gives it back.
 * The arithmetic is the host's lib/canvas-view.ts, reached through the internal seam.
 */
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import { useNavigate } from "react-router";
import type {
  OrgChartResponse,
  OrgEmployeeItem,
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
  Badge,
  Button,
  ButtonGroup,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  toast,
} from "@prismshadow/penguin-kit";
import {
  CircleAlertIcon,
  CircleDollarSignIcon,
  DoorOpenIcon,
  LogOutIcon,
  MinusIcon,
  NetworkIcon,
  PlusIcon,
  RotateCwIcon,
  SparklesIcon,
  TriangleAlertIcon,
  UserPenIcon,
  UserPlusIcon,
} from "lucide-react";
import {
  api,
  S,
  apiErrorText,
  useDocumentTitle,
  useProject,
  useLiveSessionStatuses,
  useTheme,
  orgKey,
  toastApiError,
  failureNode,
  ZOOM_MAX,
  ZOOM_STEP,
  clampView,
  fitView,
  panBy,
  viewTransform,
  wheelZoomFactor,
  zoomAt,
  type CanvasSize,
  type CanvasView,
  MENU_KEY,
  type RowActionItem,
} from "@prismshadow/penguin-web/internal";

import { useCompany } from "./company-state";

import { OrgPage, OrgPageSkeleton, useOrg } from "./org-layout";

import { liveEmployeeStates } from "./org-sessions";
import {
  CHART_READABLE_SCALE,
  chartClippedSides,
  chartFadeMask,
  chartOpeningView,
  layoutOrgTree,
  readableZoomFactor,
} from "./org-chart-tree";

import { ChartCard, ChartLegend } from "./chart-card";
import {
  DeskRenewDialog,
  EmployeeEditDialog,
  EmployeeProfileDialog,
  HireDialog,
  type EmployeeEdit,
} from "./employee-dialogs";

/** Node-menu glyphs: the open door of a desk session, a plus person for hiring, a coin for budget, the composer's spark for the thinking level, an arrow for the line, a turning arrow for a fresh desk, a door out for leaving. */
const MENU_ICONS = {
  openDesk: DoorOpenIcon,
  hire: UserPlusIcon,
  profile: UserPenIcon,
  budget: CircleDollarSignIcon,
  thinkingLevel: SparklesIcon,
  reportsTo: NetworkIcon,
  renewDesk: RotateCwIcon,
} as const;

/** A read's failure as the page draws it: alone on an empty page, and as a refresh above a chart. */
interface ChartFailure {
  first: ReactNode;
  refresh: ReactNode;
}

/** The canvas never collapses below this, however little of the window the rows above it leave. */
const CANVAS_MIN_H = 240;
/** One arrow-key press, in frame pixels: the canvas has to be navigable without a pointer. */
const CANVAS_KEY_PAN = 48;
/** Before the chart is there, no side is cut. */
const NO_SIDES = { top: false, right: false, bottom: false, left: false };

/** The text size in use as a share of the middle one. */
function textShare(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;
}

/**
 * A press that landed on a control is that control's own: the cards' kebabs must open their
 * menu rather than start a pan, and a press inside an open menu belongs to the menu.
 */
function isInteractive(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("button, a, input, select, textarea") !== null;
}

/**
 * The lowest edge the canvas may reach: the inside of the scrolling column the page sits in,
 * its bottom padding kept. Measured rather than written as a `calc()` — what stands between
 * the window's top and the canvas is a title row plus however many notices the chart has
 * raised, which is not a height CSS can know. The window's edge is the fallback when the walk
 * finds no scroller, which only leaves the canvas one padding too tall.
 */
function columnBottom(el: HTMLElement): number {
  // The padding may be the scroller's own or its column's (the kit's PageFrame pads the column).
  let padding = 0;
  for (let node = el.parentElement; node !== null; node = node.parentElement) {
    const style = getComputedStyle(node);
    padding += parseFloat(style.paddingBottom) || 0;
    if (style.overflowY === "auto" || style.overflowY === "scroll") {
      return node.getBoundingClientRect().bottom - padding;
    }
  }
  return window.innerHeight;
}

/** Float slack when comparing a scale against the readable floor (a − press lands on it via a division). */
const SCALE_EPSILON = 1e-6;

export function OrgChartPage() {
  const { projectId, orgId, org } = useOrg();
  const navigate = useNavigate();
  const company = useCompany();
  const { reloadAgents } = useProject();
  const { currency } = useTheme();
  useDocumentTitle(org ? `${org.name} · ${S.nav.org.chart}` : S.nav.org.chart);
  const [chart, setChart] = useState<OrgChartResponse | null>(null);
  /** The last read's failure: its words, and its report when it offers one. */
  const [error, setError] = useState<ChartFailure | null>(null);
  const [hireFor, setHireFor] = useState<OrgEmployeeItem | null>(null);
  const [profileFor, setProfileFor] = useState<OrgEmployeeItem | null>(null);
  const [editFor, setEditFor] = useState<{ employee: OrgEmployeeItem; edit: EmployeeEdit } | null>(
    null,
  );
  const [renewFor, setRenewFor] = useState<OrgEmployeeItem | null>(null);
  const [leaveFor, setLeaveFor] = useState<OrgEmployeeItem | null>(null);
  const [busy, setBusy] = useState(false);
  /** The view the reader moved to; null follows the fit, which is what the chart opens at. */
  const [view, setView] = useState<CanvasView | null>(null);
  /**
   * Whether the last move of the view was a step (−, +, the percent button, a key): a step
   * glides to its new view on spatial.default (DESIGN.md §Motion). The wheel, a pinch and a
   * drag follow the hand, so they move the layer at once, as typing moves the caret.
   */
  const [gliding, setGliding] = useState(false);
  /**
   * Bumped by every move of the view. A card's menu is anchored at a viewport point, and a
   * pan or a zoom slides the card out from under it — neither a scroll nor a resize, so the
   * panel cannot notice on its own; the cards close theirs when this moves.
   */
  const [viewEpoch, setViewEpoch] = useState(0);
  const [frame, setFrame] = useState<CanvasSize>({ width: 0, height: 0 });
  const [panning, setPanning] = useState(false);
  /** The canvas frame, held as state rather than in a ref: it mounts only once the chart has arrived, and the listeners below attach to it. */
  const [frameEl, setFrameEl] = useState<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      setChart(await api.getOrgChart(projectId, orgId));
      setError(null);
    } catch (e) {
      const what = "an organization's chart could not be read";
      setError({
        first: failureNode(e, { what }),
        refresh: failureNode(e, { what, text: S.company.chart.refreshFailed(apiErrorText(e)) }),
      });
    }
  }, [projectId, orgId]);
  // A run starting moves a state dot, a ticket change can attach a session to an employee, and
  // a budget event pauses one: reload on those, never on a timer. A run ENDING publishes
  // nothing at all, which is why the dots are drawn from the live statuses below rather than
  // from the state this response carries.
  const { runs, tickets, budget } = company.versions;
  useEffect(() => {
    void load();
  }, [load, runs, tickets, budget]);

  /** The text size as a share of the middle one; the cards are drawn that much larger. */
  const [text, setText] = useState(textShare);
  const layout = useMemo(
    () => (chart === null ? null : layoutOrgTree(chart.employees, chart.ceoAgentId, text)),
    [chart, text],
  );

  // The dots' states: the live session list first, the chart's own state for an employee whose
  // Sessions that list has not loaded. The ticket sessions come from the organization's own
  // snapshot, which is the only listing that says which employee is working which ticket.
  const liveStatuses = useLiveSessionStatuses();
  const orgSessions = company.orgSessions.get(orgKey(projectId, orgId));
  const employeeStates = useMemo(
    () => liveEmployeeStates(chart?.employees ?? [], orgSessions, liveStatuses),
    [chart, orgSessions, liveStatuses],
  );
  const drawing = useMemo<CanvasSize>(
    () => ({ width: layout?.width ?? 0, height: layout?.height ?? 0 }),
    [layout],
  );
  const fit = useMemo(() => fitView(frame, drawing), [frame, drawing]);
  // The chart opens with the whole tree in the frame whenever that keeps it readable. When it
  // would not (a phone, a wide tree), it opens at the readable scale instead, the root card
  // centred and the tree's top in view: the text keeps its size, the sides with cards past
  // them fade out, and the rest is a pan away. The percent button returns here, never to a
  // fit that would draw captions under 11px.
  const opening = useMemo<CanvasView>(
    () => (layout === null ? fit : chartOpeningView(fit, frame, layout)),
    [fit, frame, layout],
  );
  const current = view ?? opening;
  const percent = Math.round(current.scale * 100);
  const atFloor = current.scale <= CHART_READABLE_SCALE + SCALE_EPSILON;
  const fadeMask = chartFadeMask(
    layout === null ? NO_SIDES : chartClippedSides(layout, current, frame),
  );

  // The wheel listener and the pan gesture outlive the render that created them, so they read
  // the view and the two boxes it is clamped against from here rather than from their closure.
  const live = useRef({ view: current, frame, drawing });
  live.current = { view: current, frame, drawing };

  /** Every move of the view goes through here, so none of them can push the drawing off the frame. */
  const applyView = useCallback((next: CanvasView, glide = false) => {
    setViewEpoch((n) => n + 1);
    setGliding(glide);
    setView(clampView(next, live.current.frame, live.current.drawing));
  }, []);
  /** Back to the opening view, as a step. */
  const resetView = useCallback(() => {
    setViewEpoch((n) => n + 1);
    setGliding(true);
    setView(null);
  }, []);

  /** −/+ and their keys step around the frame's centre: what the reader is looking at is what stays put. */
  const zoomStep = useCallback(
    (direction: 1 | -1) => {
      const { view: from, frame: box } = live.current;
      const centre = { x: box.width / 2, y: box.height / 2 };
      const factor = direction === 1 ? ZOOM_STEP : 1 / ZOOM_STEP;
      applyView(zoomAt(from, centre, readableZoomFactor(from.scale, factor)), true);
    },
    [applyView],
  );

  // The canvas fills the rest of the scrolling column, which has to be measured: see
  // columnBottom. Re-measured after every render as well as on a resize, because the notices
  // above the canvas come and go and each one moves its top edge without changing its own box,
  // which is a move no ResizeObserver reports.
  const measure = useCallback(() => {
    if (frameEl === null) return;
    setText(textShare());
    const rect = frameEl.getBoundingClientRect();
    const height = Math.max(CANVAS_MIN_H, columnBottom(frameEl) - rect.top);
    setFrame((prev) =>
      Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - height) < 0.5
        ? prev
        : { width: rect.width, height },
    );
  }, [frameEl]);
  useLayoutEffect(measure);
  useEffect(() => {
    if (frameEl === null) return;
    window.addEventListener("resize", measure);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => measure());
    ro?.observe(frameEl);
    return () => {
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, [frameEl, measure]);

  // Wheel zooms around the cursor, and a trackpad pinch — which arrives as a ctrl+wheel —
  // needs no branch of its own. A native listener registered non-passive: React's synthetic
  // onWheel is passive, so a preventDefault there cannot stop the column scrolling instead.
  useEffect(() => {
    if (frameEl === null) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      // clientLeft/clientTop take the frame's border off: the drawing layer is placed from the
      // inside of that border, and an anchor a border's width out drifts as the wheel repeats.
      const rect = frameEl.getBoundingClientRect();
      const pointer = {
        x: event.clientX - rect.left - frameEl.clientLeft,
        y: event.clientY - rect.top - frameEl.clientTop,
      };
      const from = live.current.view;
      const factor = wheelZoomFactor(event.deltaY, event.deltaMode);
      applyView(zoomAt(from, pointer, readableZoomFactor(from.scale, factor)));
    };
    frameEl.addEventListener("wheel", onWheel, { passive: false });
    return () => frameEl.removeEventListener("wheel", onWheel);
  }, [frameEl, applyView]);

  // Drag pans, from anywhere on the canvas that is not a control — the cards are inert, so
  // grabbing one is grabbing the canvas under it. Pointer capture, so a fast pull that leaves
  // the frame (or the window) keeps panning and still ends cleanly.
  // Primary button only: a secondary click opens a card's menu instead.
  const panStart = useRef<{ id: number; x: number; y: number; view: CanvasView } | null>(null);
  /** Set while a press focuses the canvas, so the ring is the keyboard's alone. */
  const pointerFocus = useRef(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (panStart.current?.id !== event.pointerId) return;
    panStart.current = null;
    setPanning(false);
  };
  const panDrag = {
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      // A press inside a card's menu reaches here through React's tree (the menu is portaled
      // out of the canvas, not out of its handlers): it is the menu's, never a pan.
      if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
      if (event.button !== 0 || panStart.current !== null || isInteractive(event.target)) return;
      // The keyboard shortcuts act on the focused canvas, and a click is how a pointer user
      // gets there; Safari does not focus a tabindex'd div on its own.
      // That focus is a pointer's: it draws no ring (DESIGN.md §Focus and state).
      pointerFocus.current = true;
      event.currentTarget.focus();
      pointerFocus.current = false;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      panStart.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        view: live.current.view,
      };
      setPanning(true);
    },
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
      const start = panStart.current;
      if (start === null || start.id !== event.pointerId) return;
      applyView(panBy(start.view, event.clientX - start.x, event.clientY - start.y));
    },
    onPointerUp: endPan,
    onPointerCancel: endPan,
    onLostPointerCapture: endPan,
  };

  /** The canvas's own keys: zoom in, out, back to fit, and the arrows for a pan without a pointer. */
  const onCanvasKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // A key pressed on a card's kebab is the menu's business, not the canvas's.
    if (event.target !== event.currentTarget) return;
    const from = live.current.view;
    switch (event.key) {
      case "+":
      case "=":
        zoomStep(1);
        break;
      case "-":
      case "_":
        zoomStep(-1);
        break;
      case "0":
        resetView();
        break;
      case "ArrowLeft":
        applyView(panBy(from, CANVAS_KEY_PAN, 0), true);
        break;
      case "ArrowRight":
        applyView(panBy(from, -CANVAS_KEY_PAN, 0), true);
        break;
      case "ArrowUp":
        applyView(panBy(from, 0, CANVAS_KEY_PAN), true);
        break;
      case "ArrowDown":
        applyView(panBy(from, 0, -CANVAS_KEY_PAN), true);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const openDesk = async (employee: OrgEmployeeItem) => {
    try {
      const desk = await api.getOrgDesk(projectId, orgId, employee.agentId);
      // The call may have CREATED the desk: the sidebar's 工位 group has to learn its
      // Session id, or it cannot mark the row the shell is about to be on.
      if (desk.created) {
        void company.reloadOrgChart();
        void company.reloadOrgSessions();
      }
      navigate(`/chat/${desk.sessionId}`);
    } catch (e) {
      toastApiError(e);
    }
  };

  const runLeave = async () => {
    if (leaveFor === null) return;
    setBusy(true);
    try {
      await api.leaveOrganization(projectId, orgId, leaveFor.agentId);
      toast.success(S.company.chart.left(leaveFor.name));
      setLeaveFor(null);
      void load();
      void company.reloadOrganizations();
      // The sidebar's 工位 group reads the company store's own copies, which no event
      // refreshes for a departure: without this the employee's row stays until one does.
      void company.reloadOrgChart();
      void company.reloadOrgSessions();
      // The Agent stays, no longer this organization's employee: the Agent list carries every
      // employment mark the shell shows, so it is read again.
      void reloadAgents().catch(() => undefined);
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  if (error !== null && chart === null) {
    return (
      <OrgPage title={S.nav.org.chart} state="error">
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{error.first}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => void load()}>
              {S.common.retry}
            </Button>
          </EmptyContent>
        </Empty>
      </OrgPage>
    );
  }
  if (chart === null || layout === null) {
    return (
      <OrgPage title={S.nav.org.chart} state="loading">
        <OrgPageSkeleton />
      </OrgPage>
    );
  }

  const byId = new Map(chart.employees.map((e) => [e.agentId, e]));
  /** The CEO's Agent was deleted: the organization cannot run until it is created again. */
  const ceoMissing = byId.get(chart.ceoAgentId)?.agentMissing === true;

  /* Opening the desk sits first and apart: it is where the reader goes, while everything
     below it rewrites the chart file. The card's menus close themselves when a row is picked. */
  const nodeMenu = (employee: OrgEmployeeItem, isCeo: boolean): RowActionItem[] => {
    /** The entry's Agent is gone: nothing that opens a desk or writes the Agent's config. */
    const missing = employee.agentMissing === true;
    const chart = S.company.chart;
    const item = (
      id: keyof typeof MENU_ICONS,
      group: "open" | "change" | "move",
      hotkey: string,
      label: string,
      onSelect: () => void,
    ): RowActionItem => {
      const Icon = MENU_ICONS[id];
      return { id, label, icon: <Icon aria-hidden />, group, hotkey, onSelect };
    };
    const edit = (what: EmployeeEdit) => () => setEditFor({ employee, edit: what });
    const items: (RowActionItem | false)[] = [
      !missing &&
        item("openDesk", "open", MENU_KEY.open, S.company.openDesk, () => void openDesk(employee)),
      item("hire", "open", MENU_KEY.new, chart.hire, () => setHireFor(employee)),
      item("profile", "change", MENU_KEY.rename, chart.nameAndAvatar, () =>
        setProfileFor(employee),
      ),
      item("budget", "change", MENU_KEY.budget, chart.setBudget, edit("budget")),
      !missing &&
        item(
          "thinkingLevel",
          "change",
          MENU_KEY.thinking,
          chart.setThinkingLevel,
          edit("thinkingLevel"),
        ),
      !isCeo && item("reportsTo", "move", MENU_KEY.move, chart.changeReportsTo, edit("reportsTo")),
      !missing &&
        item("renewDesk", "move", MENU_KEY.renew, chart.renewDesk, () => setRenewFor(employee)),
      {
        id: "leave",
        label: chart.leave,
        icon: <LogOutIcon aria-hidden />,
        group: "remove",
        hotkey: MENU_KEY.remove,
        danger: true,
        ...(isCeo ? { disabled: chart.ceoCannotLeave } : {}),
        onSelect: () => setLeaveFor(employee),
      },
    ];
    return items.filter((entry) => entry !== false);
  };

  // The zoom is one ButtonGroup: out, the percent (which goes back to the fit), in.
  const zoomControl = (
    <ButtonGroup aria-label={S.company.chart.zoom}>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon"
              variant="outline"
              aria-label={S.company.chart.zoomOut}
              disabled={atFloor}
              onClick={() => zoomStep(-1)}
            >
              <MinusIcon />
            </Button>
          }
        />
        <TooltipContent>{S.company.chart.zoomOut}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="outline"
              aria-label={`${S.company.chart.zoomFit} · ${percent}%`}
              onClick={resetView}
              className="min-w-14 tabular-nums"
            >
              {percent}%
            </Button>
          }
        />
        <TooltipContent>{S.company.chart.zoomFit}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon"
              variant="outline"
              aria-label={S.company.chart.zoomIn}
              disabled={current.scale >= ZOOM_MAX}
              onClick={() => zoomStep(1)}
            >
              <PlusIcon />
            </Button>
          }
        />
        <TooltipContent>{S.company.chart.zoomIn}</TooltipContent>
      </Tooltip>
    </ButtonGroup>
  );

  return (
    <OrgPage
      title={S.nav.org.chart}
      state="ready"
      wide
      {...(layout.nodes.length > 0 ? { actions: zoomControl } : {})}
    >
      {/* A refresh that failed while a chart is on screen: say so above it, keep the chart. */}
      {error !== null && (
        <Alert variant="destructive" className="mb-3">
          <CircleAlertIcon />
          <AlertDescription>{error.refresh}</AlertDescription>
          <AlertAction>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              {S.common.retry}
            </Button>
          </AlertAction>
        </Alert>
      )}
      {ceoMissing && (
        <Alert variant="warning" role="status" className="mb-3">
          <TriangleAlertIcon />
          <AlertDescription>{S.company.chart.ceoMissing(chart.ceoAgentId)}</AlertDescription>
        </Alert>
      )}
      {layout.detached.length > 0 && (
        <Alert variant="warning" role="status" className="mb-3">
          <TriangleAlertIcon />
          <AlertDescription>
            {S.company.chart.detachedNotice(layout.detached.length)}
          </AlertDescription>
        </Alert>
      )}
      {layout.nodes.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{S.company.chart.empty}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <ChartLegend />
            <Badge variant="secondary">
              {S.company.chart.employeeCount(chart.employees.length)}
            </Badge>
          </div>
          {/* The canvas: a clipping frame that fills the window, and one transformed layer
              inside it. `select-none` because a drag across the cards is a pan, not a
              selection; `touch-action: none` because it is a one-finger pan, not a scroll. */}
          <div
            ref={setFrameEl}
            role="group"
            aria-label={S.company.chart.canvas}
            tabIndex={0}
            onKeyDown={onCanvasKeyDown}
            onFocus={(event) => {
              if (event.target === event.currentTarget) {
                setKeyboardFocus(
                  !pointerFocus.current && event.currentTarget.matches(":focus-visible"),
                );
              }
            }}
            onBlur={(event) => {
              if (event.target === event.currentTarget) setKeyboardFocus(false);
            }}
            {...panDrag}
            style={{ height: frame.height, touchAction: "none" }}
            className={`relative select-none overflow-hidden rounded-xl bg-surface outline-none ${
              keyboardFocus ? "ring-2 ring-ring" : "ring-1 ring-foreground/10"
            } ${panning ? "cursor-grabbing" : "cursor-grab"}`}
          >
            {/* The mask fades the cards out on each side they run past (chartFadeMask), so a
                clipped tree says it continues; it moves with every pan and zoom. */}
            <div
              className="absolute inset-0"
              style={{
                maskImage: fadeMask,
                WebkitMaskImage: fadeMask,
                // The two ramps multiply, so a side's fade survives the other axis's solid ramp.
                maskComposite: "intersect",
                WebkitMaskComposite: "source-in",
              }}
            >
              <div
                className="absolute top-0 left-0 origin-top-left"
                style={{
                  width: layout.width,
                  height: layout.height,
                  transform: viewTransform(current),
                  transition: gliding
                    ? "transform var(--duration-spring-spatial-default) var(--ease-spring-spatial-default)"
                    : "none",
                }}
                onTransitionEnd={(event) => {
                  if (event.target === event.currentTarget) setGliding(false);
                }}
              >
                <svg
                  width={layout.width}
                  height={layout.height}
                  className="absolute inset-0 text-border"
                  aria-hidden
                >
                  {layout.edges.map((edge) => (
                    <path
                      key={`${edge.fromId}>${edge.toId}`}
                      d={edge.path}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                  ))}
                </svg>
                {layout.detachedTop !== null && (
                  <p
                    className="absolute inset-x-0 text-center text-xs font-medium text-destructive"
                    style={{ top: layout.detachedTop - layout.detachedLabelH }}
                  >
                    {S.company.chart.detached}
                  </p>
                )}
                {layout.nodes.map((node) => {
                  const employee = byId.get(node.id);
                  if (employee === undefined) return null;
                  const isCeo = employee.agentId === chart.ceoAgentId;
                  return (
                    <ChartCard
                      key={node.id}
                      employee={employee}
                      state={employeeStates.get(employee.agentId) ?? employee.state}
                      currency={currency}
                      warnRatio={chart.budgetWarnRatio}
                      pauseRatio={chart.budgetPauseRatio}
                      x={node.x}
                      y={node.y}
                      size={layout.card}
                      detached={node.detached}
                      viewEpoch={viewEpoch}
                      menu={nodeMenu(employee, isCeo)}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Each dialog stays mounted through its exit, with the employee it was opened on. */}
      <DialogPresence when={hireFor}>
        {(manager, presence) => (
          <HireDialog
            {...presence}
            projectId={projectId}
            orgId={orgId}
            manager={manager}
            employees={chart.employees}
            onClose={() => setHireFor(null)}
            onHired={() => {
              setHireFor(null);
              void load();
              void company.reloadOrganizations();
            }}
          />
        )}
      </DialogPresence>
      <DialogPresence when={profileFor}>
        {(profiled, presence) => (
          <EmployeeProfileDialog
            {...presence}
            projectId={projectId}
            orgId={orgId}
            // The chart's own row, so the dialog shows the picture it just wrote.
            employee={chart.employees.find((e) => e.agentId === profiled.agentId) ?? profiled}
            onClose={() => setProfileFor(null)}
            onChanged={() => {
              void load();
              void company.reloadOrgChart();
              void company.reloadOrgSessions();
            }}
          />
        )}
      </DialogPresence>
      <DialogPresence when={editFor}>
        {(editing, presence) => (
          <EmployeeEditDialog
            {...presence}
            edit={editing.edit}
            projectId={projectId}
            orgId={orgId}
            employee={editing.employee}
            employees={chart.employees}
            onClose={() => setEditFor(null)}
            onSaved={() => {
              setEditFor(null);
              void load();
            }}
          />
        )}
      </DialogPresence>
      <DialogPresence when={renewFor}>
        {(renewing, presence) => (
          <DeskRenewDialog
            {...presence}
            projectId={projectId}
            orgId={orgId}
            employee={renewing}
            onClose={() => setRenewFor(null)}
            onChartChanged={() => void load()}
            onRenewed={(sessionId) => {
              setRenewFor(null);
              void company.reloadOrgChart();
              void company.reloadOrgSessions();
              navigate(`/chat/${sessionId}`);
            }}
          />
        )}
      </DialogPresence>
      <AlertDialog
        open={leaveFor !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setLeaveFor(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{S.company.chart.leave}</AlertDialogTitle>
            <AlertDialogDescription>
              {leaveFor === null ? "" : S.company.chart.leaveConfirm(leaveFor.name)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy}
              onClick={() => void runLeave()}
            >
              {busy && <Spinner />}
              {S.company.chart.leave}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </OrgPage>
  );
}
