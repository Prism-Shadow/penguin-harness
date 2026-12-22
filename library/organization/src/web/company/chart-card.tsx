/**
 * One employee card on the org chart, plus the state legend shown beside the chart.
 *
 * The card is the kit's EntityCard: the employee's avatar as its lead, the name and title, a
 * MetaLine of facts — the live state (a kit Status dot), this period's spend against the budget
 * (a warning mark from the organization's warning ratio, an error from its pause ratio) and the
 * workspace tail — and one kebab in
 * EntityCardActions. The face carries no primary action: the personnel menu — opening the desk
 * session and every personnel action — is the one thing it can do, so the title is no link. The
 * state the dot draws is passed in rather than read off the employee: the chart is a snapshot
 * re-read on organization events, and no event says a run ended (org-sessions.ts,
 * liveEmployeeStates).
 *
 * An entry whose Agent was deleted says so where the workspace would be, and its menu leaves out
 * whatever needs the Agent (org-chart-page.tsx). A flagged card (invalid, deleted Agent, or off
 * the reporting line) says so in its footer, a word with its icon; the card itself stays neutral.
 * The workspace is not drawn on the card (a path cut to fit read as "." or "r…"): it is the
 * hint on the employee's title.
 *
 * Two ways into that one menu, both the same rows: the kebab (a kit DropdownMenu, the keyboard's
 * and touch's route) and a secondary click anywhere on the card (a kit ContextMenu). The card
 * sits on a pan/zoom canvas, so the kebab names its own cursor, and both menus close when
 * `viewEpoch` moves (a pan or zoom carries the card out from under an open menu).
 */
import { useEffect, useState } from "react";

import type {
  OrgEmployeeItem,
  OrgEmployeeState,
} from "@prismshadow/penguin-library-organization/types";
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EntityCard,
  EntityCardActions,
  EntityCardContent,
  EntityCardDescription,
  EntityCardFooter,
  EntityCardMedia,
  EntityCardTitle,
  MetaLine,
  MetaLineItem,
  Status,
  StatusIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { FolderIcon, MoreHorizontalIcon, type LucideIcon } from "lucide-react";

import { S, formatPercent, type Currency } from "@prismshadow/penguin-web/internal";

import { formatOrgMoney } from "./budget-input";
import { EmployeeAvatar } from "./employee-avatar";
import { budgetTone } from "./finance-tree";
import { InvalidIcon } from "./shared";
import { CHART_NODE_H, CHART_NODE_W } from "./org-chart-tree";

/** The legend's order: the states a reader is most likely to be looking for first. */
const LEGEND_STATES: readonly OrgEmployeeState[] = ["running", "idle", "paused"];

/**
 * An employee's state as the kit's run status: running is the kit's quiet pulsing dot, on desk
 * the idle one, and a budget pause waits on a person (warning).
 */
const DOT_STATUS = {
  running: "running",
  idle: "idle",
  paused: "warning",
} as const satisfies Record<OrgEmployeeState, string>;

/** A state dot with its label beside it: the kit's Status. */
export function ChartStateDot({ state }: { state: OrgEmployeeState }) {
  return (
    <Status variant="dot" status={DOT_STATUS[state]}>
      {S.company.employeeStates[state] ?? state}
    </Status>
  );
}

/** What the dots mean, beside the chart: one dot and its word per state. */
export function ChartLegend() {
  return (
    <ul aria-label={S.company.chart.legend} className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {LEGEND_STATES.map((state) => (
        <li key={state} className="flex">
          <ChartStateDot state={state} />
        </li>
      ))}
    </ul>
  );
}

/** One row of a card's personnel menu, drawn the same in the kebab's menu and the right-click one. */
export type ChartMenuRow =
  | {
      kind: "item";
      key: string;
      icon: LucideIcon;
      label: string;
      onSelect: () => void;
      destructive?: boolean;
    }
  | { kind: "separator"; key: string }
  /** A line of text with no action (why the CEO has no "Leave"). */
  | { kind: "note"; key: string; text: string };

function MenuRows({ rows, context }: { rows: readonly ChartMenuRow[]; context: boolean }) {
  const Item = context ? ContextMenuItem : DropdownMenuItem;
  const Separator = context ? ContextMenuSeparator : DropdownMenuSeparator;
  return (
    <>
      {rows.map((row) => {
        if (row.kind === "separator") return <Separator key={row.key} />;
        if (row.kind === "note") {
          return (
            <p key={row.key} className="max-w-56 px-2 py-1.5 text-xs text-muted-foreground">
              {row.text}
            </p>
          );
        }
        const Icon = row.icon;
        return (
          <Item
            key={row.key}
            {...(row.destructive ? { variant: "destructive" as const } : {})}
            onClick={row.onSelect}
          >
            <Icon />
            <span>{row.label}</span>
          </Item>
        );
      })}
    </>
  );
}

export function ChartCard({
  employee,
  state,
  currency,
  warnRatio,
  pauseRatio,
  x,
  y,
  detached = false,
  viewEpoch,
  menu,
}: {
  employee: OrgEmployeeItem;
  warnRatio: number;
  pauseRatio: number;
  /** The state the dot draws — the live one, which the chart's own `state` cannot be. */
  state: OrgEmployeeState;
  currency: Currency;
  /** Top-left corner inside the drawing. */
  x: number;
  y: number;
  /** In the detached row: its reporting line does not reach the CEO. */
  detached?: boolean;
  /**
   * Moves whenever the canvas pans or zooms under the cards, which closes an open menu: the
   * panel hangs off a viewport point, and a transform carries the card out from under it
   * without being either of the two things the panel can detect on its own (a scroll of a
   * container it sits in, or a resize of the window).
   */
  viewEpoch: number;
  /** The personnel menu's rows: the menu is the only keyboard route to these actions. */
  menu: readonly ChartMenuRow[];
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  useEffect(() => {
    setMenuOpen(false);
    setContextOpen(false);
  }, [viewEpoch]);
  const tone = budgetTone(employee.spend.ratio, warnRatio, pauseRatio);
  const spent = formatOrgMoney(employee.spend.cumulative, currency);
  const spend =
    employee.budget === undefined
      ? spent
      : S.company.spendOfBudget(spent, formatOrgMoney(employee.budget, currency));
  const spendTitle = `${S.company.chart.spend}: ${spend} · ${
    employee.spend.ratio === undefined ? S.company.noBudget : formatPercent(employee.spend.ratio)
  }`;
  const missing = employee.agentMissing === true;
  // The server's sentence is English and names the id; a deleted Agent is said in the reader's
  // language instead.
  const flag = missing
    ? S.company.chart.agentMissing
    : (employee.invalid ?? (detached ? S.company.chart.detached : undefined));
  const menuLabel = `${employee.name} · ${S.company.chart.nodeMenu}`;
  const warned = tone === "attention" || tone === "danger";
  return (
    <div
      className="absolute"
      style={{ left: x, top: y, width: CHART_NODE_W, height: CHART_NODE_H }}
    >
      {/* Secondary click opens the card's menu at the pointer; the native menu is suppressed on
          the card only, so the rest of the app keeps the browser's own. */}
      <ContextMenu open={contextOpen} onOpenChange={setContextOpen}>
        <ContextMenuTrigger
          render={
            // The box is the layout's fixed node: name, role and the footer line fit it inside
            // its padding (py-2.5, a 1-unit gap) and the footer settles on the bottom padding;
            // with p-3 and gap-y-2 the footer hung 6px into the bottom padding.
            <EntityCard
              aria-label={employee.name}
              className="absolute inset-0 gap-x-3 gap-y-1 px-3 py-2.5"
            />
          }
        >
          <EntityCardMedia className="size-8 bg-transparent">
            <EmployeeAvatar id={employee.agentId} size={32} />
          </EntityCardMedia>
          {/* min-w-0: the card's box is fixed by the chart's layout, so the kit's text-column floor
              (which lets a flowing card wrap its parts) would only push the text under the face. */}
          <EntityCardContent className="min-w-0 pe-6">
            <EntityCardTitle>{employee.name}</EntityCardTitle>
            <Tooltip>
              <TooltipTrigger
                render={
                  <EntityCardDescription className="line-clamp-1">
                    {employee.title}
                  </EntityCardDescription>
                }
              />
              <TooltipContent>
                <span className="block">{employee.title}</span>
                <span className="flex items-center gap-1 font-mono">
                  <FolderIcon aria-hidden className="size-3.5 shrink-0" />
                  {employee.resolvedWorkspace ?? employee.workspace}
                </span>
              </TooltipContent>
            </Tooltip>
          </EntityCardContent>
          <EntityCardFooter className="mt-0 w-full">
            {/* One line, always: the card's box is fixed by the layout, so a line that wrapped
                would hang below it. The state's word gives way before the figures do. The kit
                draws a footer line's items one rule (a unit plus its border) to the start of where
                they lay out; the box is that much wider so the drawn line ends at the footer's end
                (shrink-0, or the footer row shrinks it back). */}
            <MetaLine className="w-[calc(100%+--spacing(4)+1px)] shrink-0 flex-nowrap text-xs">
              {/* No Agent, no run state: a dot would claim one. */}
              {!missing && (
                <MetaLineItem className="min-w-0 shrink [&_[data-slot=status-label]]:truncate [&_[data-slot=status]]:min-w-0">
                  <ChartStateDot state={state} />
                </MetaLineItem>
              )}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <MetaLineItem
                      className={cn(
                        "shrink-0 tabular-nums last:shrink-0",
                        warned && "text-foreground",
                      )}
                    >
                      {warned && <StatusIcon status={tone === "danger" ? "error" : "warning"} />}
                      {spend}
                    </MetaLineItem>
                  }
                />
                <TooltipContent>{spendTitle}</TooltipContent>
              </Tooltip>
              {flag !== undefined && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <MetaLineItem className="min-w-0 text-destructive">
                        <InvalidIcon aria-hidden />
                        <span className="truncate">{flag}</span>
                      </MetaLineItem>
                    }
                  />
                  <TooltipContent>{flag}</TooltipContent>
                </Tooltip>
              )}
            </MetaLine>
          </EntityCardFooter>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-52">
          <MenuRows rows={menu} context />
        </ContextMenuContent>
      </ContextMenu>
      {/* The personnel menu's own trigger: the pointer's discoverable route and the keyboard's. */}
      <EntityCardActions className="absolute end-2 top-2">
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <Tooltip>
            <TooltipTrigger
              render={
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={menuLabel}
                      className="cursor-pointer text-muted-foreground"
                    />
                  }
                >
                  <MoreHorizontalIcon />
                </DropdownMenuTrigger>
              }
            />
            <TooltipContent>{S.company.chart.nodeMenu}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start" className="w-52">
            <MenuRows rows={menu} context={false} />
          </DropdownMenuContent>
        </DropdownMenu>
      </EntityCardActions>
    </div>
  );
}
