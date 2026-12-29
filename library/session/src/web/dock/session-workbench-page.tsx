import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { MessagesSquareIcon } from "lucide-react";
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@prismshadow/penguin-kit";
import {
  S,
  getSession,
  isSessionWorkbenchKind,
  machineLink,
  parseSessionWorkbenchPage,
  sessionWorkbenchPage,
  useMachines,
  usePageWorkspace,
  useProject,
} from "@prismshadow/penguin-web/internal";
import type { SessionWorkbenchKind } from "@prismshadow/penguin-web/internal";

import { useSessionWorkbenchPanels } from "./panel-registry";
import { SessionPicker } from "./session-picker";
import { ToolPage } from "./tool-page";

export function SessionWorkbenchPage() {
  const { kind } = useParams();
  const { currentProject, noProjects } = useProject();
  const project = currentProject?.projectId ?? null;
  // The first Project to be known fills the page that waits for it; another one later is another page.
  const [visit, setVisit] = useState({ project, count: 0 });
  if (project !== null && project !== visit.project)
    setVisit({ project, count: visit.project === null ? visit.count : visit.count + 1 });
  const location = useLocation();
  const address = parseSessionWorkbenchPage({ path: location.pathname + location.search })?.address;
  const definition = useSessionWorkbenchPanels(address?.machineId === null).find(
    (p) => p.id === kind,
  );
  if (!kind || !isSessionWorkbenchKind(kind) || !definition || noProjects)
    return <ToolUnavailable />;
  if (address)
    return (
      <BoundSession
        key={location.key}
        kind={kind}
        title={definition.label()}
        address={address}
        project={project}
        pick={location.pathname}
      />
    );
  // An address that does not parse names no conversation: say so under the tool's own title,
  // with the way to one that exists.
  if (location.search)
    return <ToolUnavailable title={definition.label()} pick={location.pathname} />;
  // With no conversation named, every tool lists the conversations it can open beside: a tool
  // without a resource directory of its own (Trace, memory, schedules) picks from all of them.
  return (
    <SessionPicker
      key={JSON.stringify([kind, visit.count])}
      kind={kind}
      title={definition.label()}
      project={project}
    />
  );
}

/**
 * A tool page that cannot be shown: the reason and the one way on, the tool's list of conversations
 * or the conversations. For a tool whose plugin is off the reason is the title.
 */
function ToolUnavailable({ title, pick }: { title?: string; pick?: string }) {
  return (
    <ToolPage title={title ?? S.dock.toolUnavailableTitle}>
      <Empty variant="outline" role="status">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MessagesSquareIcon />
          </EmptyMedia>
          {title !== undefined && <EmptyTitle>{S.dock.toolUnavailableTitle}</EmptyTitle>}
          <EmptyDescription>{S.dock.toolUnavailableHint}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button size="sm" nativeButton={false} render={<Link to={pick ?? "/chat"} />}>
            {pick !== undefined ? S.dock.chooseSession : S.dock.openConversation}
          </Button>
        </EmptyContent>
      </Empty>
    </ToolPage>
  );
}

function BoundSession({
  kind,
  title,
  address,
  project,
  pick,
}: {
  kind: SessionWorkbenchKind;
  title: string;
  address: { sessionId: string; machineId: string | null; projectId: string };
  /** The current Project; null until it is known. */
  project: string | null;
  /** The tool's own list of conversations: where a conversation that cannot be opened leads. */
  pick: string;
}) {
  const workspace = usePageWorkspace();
  const open = useRef(workspace?.openBesideSession);
  open.current = workspace?.openBesideSession;
  // Whether the named conversation could not be opened (not found, another project, no dock).
  // The server's words stay out of the page: every reason reads as the tool's empty state.
  const [failed, setFailed] = useState(false);
  const { sessionId, machineId, projectId } = address;
  // A Session on a machine the machines account reads as out of reach is not asked for: the page
  // says where the machine stands, by its alias, and asks once the account reads it back.
  const machines = useMachines();
  const entry =
    machineId === null
      ? undefined
      : machines.state?.machines.find((m) => !m.local && m.machineId === machineId);
  const link =
    entry === undefined || machineId === null
      ? null
      : machineLink(machines.state, machines.settled, machineId);
  const awayHeadline =
    entry === undefined ||
    link === null ||
    link === "connected" ||
    link === "unknown" ||
    link === "missing"
      ? null
      : S.chat.machineAway[link](entry.alias);
  const held = awayHeadline !== null;
  useEffect(() => {
    let active = true;
    if (project === null) return;
    if (projectId !== project || !open.current) {
      setFailed(true);
      return;
    }
    if (held) return;
    setFailed(false);
    void getSession(sessionId, machineId).then(
      ({ session }) => {
        if (!active) return;
        if (session.projectId !== projectId || session.sessionId !== sessionId) {
          setFailed(true);
          return;
        }
        // The tool's own address docks it beside its Session again; nobody asked for it just
        // now, so a dock the user put away stays away.
        open.current?.(
          sessionId,
          sessionWorkbenchPage(kind, { projectId, machineId, sessionId }, title),
          { projectId, machineId, session },
          { returning: true },
        );
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [project, projectId, sessionId, machineId, kind, title, held]);
  if (awayHeadline === null && failed) return <ToolUnavailable title={title} pick={pick} />;
  return (
    <ToolPage title={title}>
      <p role="status">{awayHeadline ?? S.common.loading}</p>
    </ToolPage>
  );
}
