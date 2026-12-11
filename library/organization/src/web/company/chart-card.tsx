/**
 * One employee card on the org chart, plus the state-dot legend shown beside the chart.
 *
 * The face carries no primary action: it is a plain card that reads, and the personnel menu —
 * opening the desk session and every personnel action — is the one thing it can do. A
 * whole-card link would promise one of those many actions and steal the click from the rest.
 * Three rows: avatar with the name and title; the live state dot and its label, the workspace
 * tail, this period's spend against the budget; a thin ratio bar. The CEO's card carries no mark of
 * its own: the CEO is the tree's root, and an organization is created with the CEO titled "CEO".
 * The state the dot draws is passed in rather than read off the employee: the chart is a
 * snapshot re-read on organization events, and no event says a run ended (org-sessions.ts,
 * liveEmployeeStates).
 * Every status colour is a tone picked by meaning; running and on-desk share emerald and
 * are told apart by motion (the running dot pulses) and by their labels.
 *
 * An entry whose Agent was deleted says so where the workspace would be — 「Agent 已删除」
 * beside the invalid glyph, since the workspace means nothing without an Agent to work in it —
 * and its menu leaves out whatever needs the Agent (org-chart-page.tsx).
 *
 * Two ways into that one menu, both the same rows: the kebab in the top-right corner (the only
 * focusable thing on the card, the pointer's discoverable route and the keyboard's — a kit
 * DropdownMenu), and a secondary click anywhere on the card (a kit ContextMenu, hung off the
 * pointer). The kit's menus bring the dismiss stack, focus handling and viewport clamping.
 *
 * The card sits on a pan/zoom canvas (org-chart-page.tsx), which is why the kebab names its
 * own cursor: the canvas wears `grab` over the whole surface, the card included — pressing
 * the inert face drags the canvas — and the one control on it has to say it is not that. A
 * secondary click never starts that pan: the canvas pans on the primary button only.
 *
 * Touch reaches the menu through the kebab, which is drawn on every card rather than revealed
 * on hover: the canvas takes pointer capture on press, so a press-and-hold on the face is a pan.
 *
 * A pan or a zoom moves the card out from under an open menu, so both menus close when
 * `viewEpoch` moves.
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
  StatusDot,
} from "@prismshadow/penguin-kit";
import { FolderIcon, MoreHorizontalIcon, type LucideIcon } from "lucide-react";

import { S, formatMoney, formatPercent, type Currency } from "@prismshadow/penguin-web/internal";

import { EmployeeAvatar } from "./employee-avatar";
import { budgetTone } from "./finance-tree";
import { BUDGET_FILL, BUDGET_INK, Hint, InvalidIcon } from "./shared";
import { CHART_NODE_H, CHART_NODE_W, workspaceTail } from "./org-chart-tree";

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

/** A state dot with its label beside it. */
export function ChartStateDot({ state }: { state: OrgEmployeeState }) {
  const label = S.company.employeeStates[state] ?? state;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      <StatusDot aria-hidden status={DOT_STATUS[state]} />
      <span>{label}</span>
    </span>
  );
}

/** What the dots mean, beside the chart: one dot and its word per state. */
export function ChartLegend() {
  return (
    <ul
      aria-label={S.company.chart.legend}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"
    >
      {LEGEND_STATES.map((state) => (
        <li key={state}>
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
  x,
  y,
  detached = false,
  viewEpoch,
  menu,
}: {
  employee: OrgEmployeeItem;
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
  const tone = budgetTone(employee.spend.ratio);
  const spent = formatMoney(employee.spend.cumulative, currency);
  const spend =
    employee.budget === undefined
      ? spent
      : S.company.spendOfBudget(spent, formatMoney(employee.budget, currency));
  const spendTitle = `${S.company.chart.spend}: ${spend} · ${
    employee.spend.ratio === undefined ? S.company.noBudget : formatPercent(employee.spend.ratio)
  }`;
  const fill =
    employee.spend.ratio === undefined ? 0 : Math.min(100, Math.max(0, employee.spend.ratio * 100));
  const missing = employee.agentMissing === true;
  const flagged = employee.invalid !== undefined || detached;
  // The server's sentence is English and names the id; a deleted Agent is said in the reader's
  // language instead.
  const flag = missing
    ? S.company.chart.agentMissing
    : (employee.invalid ?? (detached ? S.company.chart.detached : undefined));
  const hint =
    flag !== undefined ? `${employee.name} · ${flag}` : `${employee.name} · ${employee.title}`;
  const menuLabel = `${employee.name} · ${S.company.chart.nodeMenu}`;
  return (
    <div
      className="group absolute"
      style={{ left: x, top: y, width: CHART_NODE_W, height: CHART_NODE_H }}
    >
      {/* Secondary click opens the card's menu at the pointer; the native menu is suppressed on
          the card only, so the rest of the app keeps the browser's own. The hint carries what
          the two truncating lines may have cut, and why a flagged card is flagged — nothing
          else: the face has no click of its own, so it must not promise one either. */}
      <ContextMenu open={contextOpen} onOpenChange={setContextOpen}>
        <Hint label={hint}>
          <ContextMenuTrigger
            className={`absolute inset-0 flex flex-col rounded-xl bg-card px-3 py-2.5 text-card-foreground ring-1 ${
              flagged ? "ring-destructive/50" : "ring-foreground/10"
            }`}
          >
            <span className="flex items-center gap-2 pe-6">
              <EmployeeAvatar id={employee.agentId} size={28} className="shrink-0 rounded-md" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm leading-4 font-semibold">
                  {employee.name}
                </span>
                <span className="block truncate text-xs leading-4 text-muted-foreground">
                  {employee.title}
                </span>
              </span>
            </span>
            <span className="mt-2 flex items-center gap-1.5 text-xs leading-4 text-muted-foreground">
              {/* No Agent, no run state: a dot would claim one. */}
              {!missing && <ChartStateDot state={state} />}
              <Hint label={flag ?? employee.resolvedWorkspace ?? employee.workspace}>
                <span className={`flex min-w-0 flex-1 items-center gap-1${missing ? "" : " font-mono"}`}>
                  {flag !== undefined ? (
                    <InvalidIcon aria-hidden className="size-3 shrink-0 text-destructive" />
                  ) : (
                    <FolderIcon aria-hidden className="size-3 shrink-0" />
                  )}
                  <span className="truncate">
                    {missing ? S.company.chart.agentMissing : workspaceTail(employee.workspace)}
                  </span>
                </span>
              </Hint>
              <Hint label={spendTitle}>
                <span
                  className={`shrink-0 tabular-nums ${
                    tone === "attention" || tone === "danger"
                      ? `font-medium ${BUDGET_INK[tone]}`
                      : "text-foreground"
                  }`}
                >
                  {spend}
                </span>
              </Hint>
            </span>
            {/* The ratio bar in the budget's tone; an empty track without a budget. */}
            <span className="mt-1.5 block h-[3px] w-full overflow-hidden rounded-full bg-muted" aria-hidden>
              <span
                className={`block h-full rounded-full ${BUDGET_FILL[tone]}`}
                style={{ width: `${fill}%` }}
              />
            </span>
          </ContextMenuTrigger>
        </Hint>
        <ContextMenuContent className="w-52">
          <MenuRows rows={menu} context />
        </ContextMenuContent>
      </ContextMenu>
      {/* The personnel menu's own trigger: the pointer's discoverable route and the keyboard's. */}
      <div className="absolute end-1.5 top-1.5">
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <Hint label={S.company.chart.nodeMenu}>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={menuLabel}
                  className={`cursor-pointer text-muted-foreground group-hover:opacity-100 focus-visible:opacity-100 ${
                    menuOpen ? "opacity-100" : "opacity-70"
                  }`}
                />
              }
            >
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="start" className="w-52">
            <MenuRows rows={menu} context={false} />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
