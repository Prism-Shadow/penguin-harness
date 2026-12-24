/**
 * The org chart: who reports to whom, and what each of them is doing. The tree is the kit's
 * OrgChart, which always fits the page's width (what doesn't fit side by side hangs under its
 * manager as a list), so there is nothing to pan or to zoom; each box is a person
 * (org-person.tsx), and a click opens them. The page's one main action is hiring: from the bar
 * the form asks whom the newcomer reports to, from a person's menu it is that person.
 *
 * The hire, budget, thinking-level and reporting line dialogs write on their Save
 * (employee-dialogs.tsx); the desk renewal is a confirmation of its own, and leaving confirms
 * before it writes. An employee whose Agent was deleted keeps only what needs no Agent, so
 * 「离任」 is how it is removed; a deleted CEO cannot leave, and the page says how to restore it
 * instead. People whose reporting line never reaches the CEO stand under the tree in a part of
 * their own.
 *
 * A person's state is NOT the chart's own `state`: that snapshot is re-read on organization
 * events, and a run ending publishes none of them. It is read from the session list's live
 * statuses instead (org-sessions.ts, liveEmployeeStates), falling back to the snapshot.
 */
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useNavigate } from "react-router";
import type {
  OrgChartResponse,
  OrgEmployeeItem,
  OrgTicketItem,
} from "@prismshadow/penguin-library-organization/types";
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Empty,
  EmptyHeader,
  EmptyTitle,
  OrgChart,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Spinner,
  toast,
} from "@prismshadow/penguin-kit";
import {
  CircleDollarSignIcon,
  DoorOpenIcon,
  LogOutIcon,
  NetworkIcon,
  RotateCwIcon,
  SparklesIcon,
  TriangleAlertIcon,
  UserPenIcon,
  UserPlusIcon,
} from "lucide-react";
import {
  api,
  S,
  useDocumentTitle,
  useProject,
  useLiveSessionStatuses,
  useTheme,
  orgKey,
  toastApiError,
  ReadFailed,
  MENU_KEY,
  type RowActionItem,
} from "@prismshadow/penguin-web/internal";

import { useCompany } from "./company-state";

import { OrgPage, OrgPageSkeleton, useOrg } from "./org-layout";

import { liveEmployeeStates } from "./org-sessions";
import { buildChartTree, chartNodes } from "./org-chart-tree";
import { OrgPerson } from "./org-person";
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

export function OrgChartPage() {
  const { projectId, orgId, org } = useOrg();
  const navigate = useNavigate();
  const company = useCompany();
  const { reloadAgents } = useProject();
  const { currency } = useTheme();
  useDocumentTitle(org ? `${org.name} · ${S.nav.org.chart}` : S.nav.org.chart);
  const [chart, setChart] = useState<OrgChartResponse | null>(null);
  /** Why the last read failed; it stands until one succeeds. */
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);
  const [tickets, setTickets] = useState<readonly OrgTicketItem[]>([]);
  /** Whom a hire is for: a person from their own menu, or the company (`choose`) from the bar. */
  const [hireFor, setHireFor] = useState<{ manager: OrgEmployeeItem; choose: boolean } | null>(
    null,
  );
  const [profileFor, setProfileFor] = useState<OrgEmployeeItem | null>(null);
  const [editFor, setEditFor] = useState<{ employee: OrgEmployeeItem; edit: EmployeeEdit } | null>(
    null,
  );
  const [renewFor, setRenewFor] = useState<OrgEmployeeItem | null>(null);
  const [leaveFor, setLeaveFor] = useState<OrgEmployeeItem | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      // What people work on only adds to the chart: without it the chart still stands. Shown
      // together, so no box grows a line a moment later.
      const [next, read] = await Promise.all([
        api.getOrgChart(projectId, orgId),
        api.listOrgTickets(projectId, orgId).catch(() => null),
      ]);
      setChart(next);
      if (read !== null) setTickets(read.columns.in_progress);
      setFailed(null);
    } catch (e) {
      setFailed({ cause: e });
    }
  }, [projectId, orgId]);
  // A run starting moves a state dot, a ticket change can attach a session to an employee, and
  // a budget event pauses one: reload on those, never on a timer. A run ENDING publishes
  // nothing at all, which is why the dots are drawn from the live statuses below rather than
  // from the state this response carries.
  const { runs, tickets: ticketsVersion, budget } = company.versions;
  useEffect(() => {
    void load();
  }, [load, runs, ticketsVersion, budget]);

  // The dots' states: the live session list first, the chart's own state for an employee whose
  // Sessions that list has not loaded. The ticket sessions come from the organization's own
  // snapshot, which is the only listing that says which employee is working which ticket.
  const liveStatuses = useLiveSessionStatuses();
  const orgSessions = company.orgSessions.get(orgKey(projectId, orgId));
  const employeeStates = useMemo(
    () => liveEmployeeStates(chart?.employees ?? [], orgSessions, liveStatuses),
    [chart, orgSessions, liveStatuses],
  );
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

  if (failed !== null && chart === null) {
    return (
      <OrgPage title={S.nav.org.chart} state="error">
        <ReadFailed
          whole
          title={S.readFailed.orgChart}
          cause={failed.cause}
          context={{ what: "an organization's chart could not be read" }}
          onRetry={load}
        />
      </OrgPage>
    );
  }
  if (chart === null) {
    return (
      <OrgPage title={S.nav.org.chart} state="loading">
        <OrgPageSkeleton />
      </OrgPage>
    );
  }

  const byId = new Map(chart.employees.map((e) => [e.agentId, e]));
  const { nodes, detached } = buildChartTree(chart.employees, chart.ceoAgentId);
  const ceo = byId.get(chart.ceoAgentId);
  /** The CEO's Agent was deleted: the organization cannot run until it is created again. */
  const ceoMissing = ceo?.agentMissing === true;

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
      item("hire", "open", MENU_KEY.new, chart.hire, () =>
        setHireFor({ manager: employee, choose: false }),
      ),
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

  const person = (id: string, offLine = false) => {
    const employee = byId.get(id)!;
    return (
      <OrgPerson
        employee={employee}
        state={employeeStates.get(id) ?? employee.state}
        tickets={tickets.filter((t) => t.owner === `agent:${id}`)}
        currency={currency}
        warnRatio={chart.budgetWarnRatio}
        pauseRatio={chart.budgetPauseRatio}
        detached={offLine}
        menu={nodeMenu(employee, id === chart.ceoAgentId)}
        onOpenDesk={employee.agentMissing === true ? undefined : () => void openDesk(employee)}
        onOpenTicket={(ticketId) => company.openTicket(projectId, orgId, ticketId)}
      />
    );
  };

  return (
    <OrgPage
      title={S.nav.org.chart}
      state="ready"
      wide
      {...(ceo !== undefined
        ? {
            actions: (
              <Button onClick={() => setHireFor({ manager: ceo, choose: true })}>
                <UserPlusIcon />
                {S.company.chart.hireEmployee}
              </Button>
            ),
          }
        : {})}
    >
      {/* A refresh that failed while a chart is on screen: say so above it, keep the chart. */}
      {failed !== null && (
        <ReadFailed
          className="mb-3"
          title={S.readFailed.stale}
          cause={failed.cause}
          context={{ what: "an organization's chart could not be read" }}
          onRetry={load}
        />
      )}
      {ceoMissing && (
        <Alert variant="warning" role="status" className="mb-3">
          <TriangleAlertIcon />
          <AlertDescription>{S.company.chart.ceoMissing(chart.ceoAgentId)}</AlertDescription>
        </Alert>
      )}
      {detached.length > 0 && (
        <Alert variant="warning" role="status" className="mb-3">
          <TriangleAlertIcon />
          <AlertDescription>{S.company.chart.detachedNotice(detached.length)}</AlertDescription>
        </Alert>
      )}
      {chart.employees.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{S.company.chart.empty}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <OrgChart aria-label={S.nav.org.chart} nodes={chartNodes(nodes)}>
          {(node) => person(node.id)}
        </OrgChart>
      )}
      {detached.length > 0 && (
        <Section>
          <SectionHeader>
            <SectionTitle>{S.company.chart.detached}</SectionTitle>
          </SectionHeader>
          <SectionContent>
            <OrgChart aria-label={S.company.chart.detached} nodes={detached.map((id) => ({ id }))}>
              {(node) => person(node.id, true)}
            </OrgChart>
          </SectionContent>
        </Section>
      )}

      {/* Each dialog stays mounted through its exit, with the employee it was opened on. */}
      <DialogPresence when={hireFor}>
        {(hire, presence) => (
          <HireDialog
            {...presence}
            projectId={projectId}
            orgId={orgId}
            manager={hire.manager}
            chooseManager={hire.choose}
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
