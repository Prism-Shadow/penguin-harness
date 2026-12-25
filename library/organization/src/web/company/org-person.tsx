/**
 * One person on the org chart: the kit's Item as a button, and what it opens.
 *
 * - **The face says who it is and what they are doing.** Name and title always. Who works now has
 *   the turning ring their row in the sidebar has, and the ticket they work on; a ticket in
 *   progress nobody works on at the moment has the ticket's icon. A budget stop is named, and money
 *   only from the warning ratio on.
 * - **A click opens the person**: state, tickets in progress, duties, workspace and this period's
 *   spend against the budget, with the desk as the main action and every personnel action in the
 *   menu beside it. A secondary click on the face opens the same menu at the pointer.
 * - The state is passed in rather than read off the employee: the chart is a snapshot re-read on
 *   organization events, and no event says a run ended (org-sessions.ts, liveEmployeeStates).
 * - An entry whose Agent was deleted, that is invalid or off the reporting line says so on its
 *   face; its menu leaves out what needs the Agent (org-chart-page.tsx).
 */
import { useState } from "react";

import type {
  OrgEmployeeItem,
  OrgEmployeeState,
  OrgTicketItem,
} from "@prismshadow/penguin-library-organization/types";
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  CopyButton,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Link,
  MetaLine,
  MetaLineItem,
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  Status,
  StatusIcon,
  StatusLabel,
  Truncate,
} from "@prismshadow/penguin-kit";
import { ChevronDownIcon, SquareKanbanIcon } from "lucide-react";
import {
  S,
  formatPercent,
  ROW_MENU_WIDTH,
  RowMenuItems,
  type Currency,
  type RowActionItem,
} from "@prismshadow/penguin-web/internal";

import { formatOrgMoney } from "./budget-input";
import { EmployeeAvatar } from "./employee-avatar";
import { budgetTone } from "./finance-tree";

export function OrgPerson({
  employee,
  state,
  tickets,
  currency,
  warnRatio,
  pauseRatio,
  menu,
  onOpenDesk,
  onEdit,
  onOpenTicket,
}: {
  employee: OrgEmployeeItem;
  /** The live state, which the chart's own `state` cannot be. */
  state: OrgEmployeeState;
  /** The tickets this person has in progress. */
  tickets: readonly OrgTicketItem[];
  currency: Currency;
  warnRatio: number;
  pauseRatio: number;
  /** Every personnel action, the desk first. */
  menu: readonly RowActionItem[];
  /** Absent when the Agent is gone, and its desk with it. */
  onOpenDesk?: (() => void) | undefined;
  onEdit: () => void;
  onOpenTicket: (ticketId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const chart = S.company.chart;
  const tone = budgetTone(employee.spend.ratio, warnRatio, pauseRatio);
  const spent = formatOrgMoney(employee.spend.cumulative, currency);
  const spend =
    employee.budget === undefined
      ? spent
      : S.company.spendOfBudget(spent, formatOrgMoney(employee.budget, currency));
  const workspace = employee.resolvedWorkspace ?? employee.workspace;
  const missing = employee.agentMissing === true;
  // The server's sentence is English and names the id; a deleted Agent is said in the reader's
  // language instead.
  const flag = missing ? chart.agentMissing : employee.invalid;
  const stateWord = S.company.employeeStates[state] ?? state;
  const [ticket] = tickets;
  const working = state === "running" && flag === undefined;
  const notable =
    flag !== undefined ? (
      <Status status="error">{flag}</Status>
    ) : state === "paused" ? (
      <Status status="warning">{stateWord}</Status>
    ) : tone === "attention" || tone === "danger" ? (
      <Status status={tone === "danger" ? "error" : "warning"}>
        {chart.budgetUsed(formatPercent(employee.spend.ratio ?? 0))}
      </Status>
    ) : undefined;
  const pick = (then: () => void) => () => {
    setOpen(false);
    then();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <Item
              size="xs"
              variant="outline"
              render={<PopoverTrigger data-org-person={employee.agentId} />}
            />
          }
        >
          <ItemMedia>
            <EmployeeAvatar id={employee.agentId} size={32} />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>{employee.name}</ItemTitle>
            <ItemDescription>{employee.title}</ItemDescription>
            {working ? (
              <Status status="running">
                {/* The sidebar's ring. Beside a ticket's title it has its word for a screen reader. */}
                {ticket === undefined ? <StatusIcon /> : <StatusIcon aria-label={stateWord} />}
                <StatusLabel>{ticket?.title ?? stateWord}</StatusLabel>
              </Status>
            ) : (
              ticket !== undefined && (
                <MetaLine>
                  <MetaLineItem>
                    <SquareKanbanIcon aria-hidden />
                    {ticket.title}
                  </MetaLineItem>
                </MetaLine>
              )
            )}
            {notable}
          </ItemContent>
        </ContextMenuTrigger>
        <ContextMenuContent className={ROW_MENU_WIDTH}>
          <RowMenuItems items={menu} kind="context" />
        </ContextMenuContent>
      </ContextMenu>
      <PopoverContent align="center">
        <PopoverHeader>
          <PopoverTitle>{employee.name}</PopoverTitle>
          <PopoverDescription>{employee.title}</PopoverDescription>
        </PopoverHeader>
        {flag !== undefined ? (
          <Status status="error">{flag}</Status>
        ) : (
          <Status
            status={state === "running" ? "running" : state === "paused" ? "warning" : "idle"}
          >
            {/* The marks of the face; somebody who is simply there has the word alone. */}
            {(state === "running" || state === "paused") && <StatusIcon />}
            <StatusLabel>{stateWord}</StatusLabel>
          </Status>
        )}
        <DescriptionList orientation="vertical" size="sm">
          {tickets.length > 0 && (
            <DescriptionListItem>
              <DescriptionListTerm>{chart.workingOn}</DescriptionListTerm>
              {tickets.map((t) => (
                <DescriptionListDetails key={t.ticketId}>
                  <Link
                    variant="standalone"
                    render={<button type="button" />}
                    onClick={pick(() => onOpenTicket(t.ticketId))}
                  >
                    {t.title}
                  </Link>
                </DescriptionListDetails>
              ))}
            </DescriptionListItem>
          )}
          {employee.duties !== undefined && employee.duties !== "" && (
            <DescriptionListItem>
              <DescriptionListTerm>{chart.duties}</DescriptionListTerm>
              <DescriptionListDetails>{employee.duties}</DescriptionListDetails>
            </DescriptionListItem>
          )}
          <DescriptionListItem>
            <DescriptionListTerm>{chart.spend}</DescriptionListTerm>
            <DescriptionListDetails>
              {spend}
              {employee.spend.ratio !== undefined && ` · ${formatPercent(employee.spend.ratio)}`}
            </DescriptionListDetails>
          </DescriptionListItem>
          <DescriptionListItem>
            <DescriptionListTerm>{chart.workspace}</DescriptionListTerm>
            <DescriptionListDetails>
              <span className="flex min-w-0 items-center gap-1">
                <Truncate position="middle" className="min-w-0">
                  {workspace}
                </Truncate>
                <CopyButton
                  value={workspace}
                  size="icon-xs"
                  aria-label={S.chat.copyWorkspacePath}
                />
              </span>
            </DescriptionListDetails>
          </DescriptionListItem>
        </DescriptionList>
        <div className="flex flex-wrap gap-2">
          {onOpenDesk !== undefined && (
            <Button size="sm" onClick={pick(onOpenDesk)}>
              {S.company.openDesk}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={pick(onEdit)}>
            {S.common.edit}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button size="sm" variant="outline" />}>
              {chart.nodeMenu}
              <ChevronDownIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className={ROW_MENU_WIDTH}>
              <RowMenuItems
                items={menu
                  .filter((item) => item.id !== "openDesk" && item.id !== "edit")
                  .map((item) => ({ ...item, onSelect: pick(item.onSelect) }))}
                kind="dropdown"
              />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </PopoverContent>
    </Popover>
  );
}
