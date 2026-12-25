/**
 * What an empty conversation shows. On an employee's desk it is who sits there: the picture, the
 * name, the title and what they do, then the tickets they have open, each of which opens over the
 * page. Every other conversation shows the brand (start-brand.tsx).
 */
import { useEffect, useState } from "react";
import type {
  OrgEmployeeItem,
  OrgTicketItem,
  OrganizationSummary,
  SessionInfo,
} from "@prismshadow/penguin-server/api";
import {
  AgentAvatar,
  Badge,
  Button,
  ClampedText,
  ClampedTextContent,
  ClampedTextTrigger,
  GlideHighlight,
  ItemButton,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemTitle,
} from "@prismshadow/penguin-kit";
import { useNavigate } from "react-router";
import {
  S,
  api,
  orgPagePath,
  useAgentAvatarSrc,
  useCompanyContext,
} from "@prismshadow/penguin-web/internal";
import { EmptyChatBrand } from "./start-brand";

/** The tickets shown before the board has to be opened. */
const SHOWN = 3;

/** A conversation without messages, over its message box: an employee's desk, or the brand. */
export function EmptyChat({ session }: { session: SessionInfo | undefined }) {
  const { currentOrg, currentOrgKey, lastOrgKey, workMode, orgChart, orgChartError } =
    useCompanyContext();
  const employee = orgChart?.employees.find(
    (e) => session !== undefined && e.desk?.sessionId === session.sessionId,
  );
  if (currentOrg !== null && employee !== undefined)
    return <EmptyDesk key={employee.agentId} org={currentOrg} employee={employee} />;
  // An organization's own conversation waits for the employees: the brand would give way to a face.
  // They are read once an organization is open, or was the last one in company mode.
  const reads = currentOrgKey !== null || (workMode === "company" && lastOrgKey !== null);
  const coming =
    session?.orgId !== undefined && reads && orgChart === null && orgChartError === null;
  return coming ? null : <EmptyChatBrand />;
}

function EmptyDesk({ org, employee }: { org: OrganizationSummary; employee: OrgEmployeeItem }) {
  const { projectId, orgId } = org;
  const { agentId, avatarRev } = employee;
  const company = useCompanyContext();
  const navigate = useNavigate();
  const agentPicture = useAgentAvatarSrc();
  const [tickets, setTickets] = useState<OrgTicketItem[]>([]);
  const { tickets: version } = company.versions;
  useEffect(() => {
    let left = false;
    // Without them the desk still says whose it is: the board tells a failure.
    api
      .listOrgTickets(projectId, orgId)
      .then((res) => {
        // What is being worked on comes first.
        const { in_progress: working, review, proposed } = res.columns;
        const open = [...working, ...review, ...proposed];
        if (!left) setTickets(open.filter((t) => t.owner === `agent:${agentId}`));
      })
      .catch(() => undefined);
    return () => {
      left = true;
    };
  }, [projectId, orgId, agentId, version]);
  return (
    <div className="h-full overflow-y-auto px-8">
      {/* The room over the person is a part of the window's: tickets come in below and move nobody. */}
      <div className="h-1/5" />
      <div className="mx-auto flex w-full max-w-md flex-col items-center">
        <div className="flex max-w-full flex-col items-center gap-3 py-6 text-center">
          <AgentAvatar
            id={agentId}
            size={72}
            src={
              avatarRev === undefined
                ? agentPicture(agentId)
                : api.orgEmployeeAvatarUrl(projectId, orgId, agentId, avatarRev)
            }
          />
          <div className="flex max-w-full flex-col gap-1">
            <p className="text-xl font-medium wrap-anywhere">{employee.name}</p>
            <p className="text-sm text-muted-foreground wrap-anywhere">{employee.title}</p>
          </div>
          {employee.duties !== undefined && (
            <ClampedText lines={3} className="items-center text-sm">
              <ClampedTextContent className="text-pretty whitespace-pre-line">
                {employee.duties}
              </ClampedTextContent>
              <ClampedTextTrigger />
            </ClampedText>
          )}
        </div>
        <div className="flex w-full flex-col items-center gap-1 pb-6">
          {tickets.length > 0 && (
            <GlideHighlight
              render={
                <ItemGroup
                  aria-label={S.company.sessionList.deskTickets(employee.name)}
                  // The words stand on the text's edge; the ground under the pointer reaches out.
                  className="-mx-3 w-auto gap-1 self-stretch"
                />
              }
            >
              {tickets.slice(0, SHOWN).map((ticket) => (
                <ItemButton
                  key={ticket.ticketId}
                  size="sm"
                  onClick={() => company.openTicket(projectId, orgId, ticket.ticketId)}
                >
                  <ItemContent>
                    <ItemTitle>{ticket.title}</ItemTitle>
                  </ItemContent>
                  <ItemActions>
                    <Badge variant={ticket.blocked === undefined ? "secondary" : "warning"}>
                      {ticket.blocked === undefined
                        ? S.company.tickets.columns[ticket.status]
                        : S.company.tickets.blocked}
                    </Badge>
                  </ItemActions>
                </ItemButton>
              ))}
            </GlideHighlight>
          )}
          {tickets.length > SHOWN && (
            <Button
              variant="link"
              size="sm"
              onClick={() => navigate(orgPagePath(projectId, orgId, "tickets"))}
            >
              {S.company.sessionList.moreTickets(tickets.length - SHOWN)}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
