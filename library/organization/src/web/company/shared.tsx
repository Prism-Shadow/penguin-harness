/**
 * Small pieces every organization page shares, on the kit: the organization's status badge and
 * dot, the budget bar and ring, the budget field and the two marks a budget box wears (its unit,
 * and what a converted amount will be stored as), a field title with its "?" for a control that
 * has no info slot of its own, the ticket status and priority badges, the blocked badge, the
 * failed-refresh line, the two ways out of a summary — the title that opens what it names, and
 * the corner button a titleless card or row uses instead — and principal naming.
 *
 * Status colour follows the design language: running is quiet, colour marks what waits
 * (paused, review, blocked), fails (invalid, rejected, over budget) or finishes (done); a word
 * always rides with it.
 */
import { useId, type ReactNode } from "react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Field,
  FieldError,
  FieldLabel,
  Input,
  Link,
  StatusDot,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import {
  ArrowUpRightIcon,
  CircleAlertIcon,
  HashIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";

import type {
  OrgStatus,
  OrgTicketPriority,
  OrgTicketStatus,
} from "@prismshadow/penguin-library-organization/types";
import { S, formatPercent } from "@prismshadow/penguin-web/internal";
import type { Currency } from "@prismshadow/penguin-web/internal";

import { EmployeeAvatar } from "./employee-avatar";
import { formatOrgMoney, toStoredUsd, unitLabel } from "./budget-input";

import { parsePrincipal } from "./principals";
import { orgStatusKind, type OrgStatusKind } from "./shell-org-status";
import { isAllHands } from "./channel-list";

/** Circled exclamation: the mark of an invalid chart entry or ticket file, and of the finance page's alert count. */
export const InvalidIcon = CircleAlertIcon;

/**
 * A channel's mark on a page (Lucide; the sidebar draws the same marks in Kubai): the hash every
 * channel wears, two people for the all-hands channel everyone is in.
 */
export const channelIcon = (channelId: string): LucideIcon =>
  isAllHands(channelId) ? UsersIcon : HashIcon;

/** A badge's look, by what the state means (the kit's Badge variants). */
type BadgeVariant = "secondary" | "outline" | "success" | "warning" | "destructive" | "info";

/**
 * The way out of a card or a row that has no title to click: a ghost icon button that opens the
 * page, the session or the ticket the thing beside it stands for, named for its destination.
 * Always drawn (a control that appears only under a pointer cannot be reached by touch). Where
 * the thing has a title, TitleButton carries the jump instead.
 */
export function JumpButton({
  label,
  onClick,
  className,
}: {
  /** Where it goes, as the tooltip and the accessible name both read it. */
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={label}
            onClick={onClick}
            className={cn("text-muted-foreground", className)}
          >
            <ArrowUpRightIcon />
          </Button>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A title that opens what it names: the click target of a card or a row that has one — a real
 * button, underlined on hover, while the rest of the surface stays inert. The visible text is
 * the accessible name; `hint` is the whole text for when the row cuts it.
 */
export function TitleButton({
  onClick,
  hint,
  className,
  children,
}: {
  onClick: () => void;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  const button = (
    <Link
      variant="standalone"
      render={
        // kit-native: the kit Link renders a button here to open a dialog.
        <button
          type="button"
          onClick={onClick}
          data-tooltip-owned={hint !== undefined ? "" : undefined}
        />
      }
      className={cn("min-w-0 text-start", className)}
    >
      {children}
    </Link>
  );
  return hint !== undefined ? (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent className="max-w-[min(20rem,calc(100vw-1rem))] wrap-anywhere">{hint}</TooltipContent>
    </Tooltip>
  ) : (
    button
  );
}

/**
 * A cut-off line's whole text for its hint: the title with the id after it, or the id alone when
 * no title is known (a blank title, or a stand-in that is the id itself, counts as none).
 */
export function titledHint(title: string | undefined, id: string): string {
  return title === undefined || title.trim() === "" || title === id ? id : `${title} · ${id}`;
}

/** The label of an organization's headline state. */
function orgStatusLabel(kind: OrgStatusKind): string {
  if (kind === "invalid") return S.company.orgInvalid;
  return kind === "paused" ? S.company.statusPaused : S.company.statusActive;
}

/** An organization's headline state in words, for an accessible name that has to carry it. */
export function orgStatusText(org: { status: OrgStatus; invalid?: string }): string {
  return orgStatusLabel(orgStatusKind(org));
}

/** Running is quiet; a pause waits on a person; an invalid configuration fails. */
const ORG_STATUS_BADGE: Record<OrgStatusKind, BadgeVariant> = {
  invalid: "destructive",
  paused: "warning",
  active: "secondary",
};
const ORG_STATUS_DOT: Record<OrgStatusKind, "error" | "warning" | "idle"> = {
  invalid: "error",
  paused: "warning",
  active: "idle",
};

/** An organization's headline state as a badge: invalid outranks paused, paused outranks active. The reason rides in the tooltip when the configuration is invalid. */
export function OrgStatusPill({ org }: { org: { status: OrgStatus; invalid?: string } }) {
  const kind = orgStatusKind(org);
  const badge = <Badge variant={ORG_STATUS_BADGE[kind]}>{orgStatusLabel(kind)}</Badge>;
  return org.invalid !== undefined ? (
    <Tooltip>
      <TooltipTrigger render={badge} />
      <TooltipContent>{org.invalid}</TooltipContent>
    </Tooltip>
  ) : (
    badge
  );
}

/** The same state as a small dot (the switcher's rows), its name in the tooltip and sr text. */
export function OrgStatusDot({ org }: { org: { status: OrgStatus; invalid?: string } }) {
  const kind = orgStatusKind(org);
  const label = orgStatusLabel(kind);
  return (
    <Tooltip>
      <TooltipTrigger render={<StatusDot status={ORG_STATUS_DOT[kind]} aria-label={label} />} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A refresh that failed while the page still holds what it last read: one destructive alert
 * naming the failure, the server's reason beside it, and the retry — never a skeleton over
 * data that is already on screen.
 */
export function ErrorLine({
  message,
  detail,
  onRetry,
  className,
}: {
  message: ReactNode;
  /** The server's own wording (failureNode), shown after the message. */
  detail?: ReactNode;
  onRetry: () => void;
  className?: string;
}) {
  return (
    <Alert variant="destructive" role="alert" className={className}>
      <CircleAlertIcon />
      <AlertTitle>{message}</AlertTitle>
      {detail !== undefined && detail !== message && <AlertDescription>{detail}</AlertDescription>}
      <AlertAction>
        <Button size="sm" variant="outline" onClick={onRetry}>
          {S.common.retry}
        </Button>
      </AlertAction>
    </Alert>
  );
}

/** "$1.20 / $10 · 12%", or "$1.20 · No budget": the full statement of spend against a budget. */
export function spendLabel(cost: number, currency: Currency, budget?: number, ratio?: number) {
  return budget === undefined
    ? `${formatOrgMoney(cost, currency)} · ${S.company.noBudget}`
    : `${S.company.spendOfBudget(formatOrgMoney(cost, currency), formatOrgMoney(budget, currency))} · ${formatPercent(ratio)}`;
}

/** The unit that follows a budget box: the currency the reader picked, and the period ("$ / month"). */
function MoneyPerMonthUnit({ currency }: { currency: Currency }) {
  return (
    <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
      {unitLabel(currency, S)}
    </span>
  );
}

/** What a budget typed in another currency will actually be stored as (budgets live in USD). */
export function StoredUsdNote({ usd, currency }: { usd: number | null; currency: Currency }) {
  if (currency === "USD" || usd === null) return null;
  return (
    <span className="mt-1 block text-xs text-muted-foreground">
      {S.company.budgetStoredAs(formatOrgMoney(usd, "USD"))}
    </span>
  );
}

/**
 * A field's title with its "?" after it: the kit's FieldLabel `info`, which keeps the "?" outside
 * the `<label>`. `optional` says "(optional)" after it (the kit's Forms pattern).
 */
export function InfoFieldLabel({
  label,
  info,
  optional = false,
  htmlFor,
}: {
  label: string;
  info: ReactNode;
  /** Marks the field optional, as the kit's Forms pattern has it; a required field is unmarked. */
  optional?: boolean;
  htmlFor?: string;
}) {
  return (
    <FieldLabel
      {...(htmlFor !== undefined ? { htmlFor } : {})}
      info={info}
      infoSubject={label}
      optional={optional}
    >
      {label}
    </FieldLabel>
  );
}

/**
 * A budget field: a number box in the reader's currency with the unit after it, what the cap
 * means behind the title's "?", the error beneath, and the stored amount under that while the
 * two currencies differ.
 */
export function MoneyPerMonthInput({
  label,
  currency,
  value,
  info,
  error,
  placeholder,
  disabled = false,
  autoFocus = false,
  optional = false,
  onChange,
}: {
  label: string;
  currency: Currency;
  value: string;
  info?: ReactNode;
  error?: string;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Left empty, there is no cap: the label says (optional). */
  optional?: boolean;
  onChange: (text: string) => void;
}) {
  const controlId = useId();
  const errorId = `${controlId}-error`;
  return (
    <Field data-invalid={error !== undefined || undefined}>
      {info !== undefined ? (
        <InfoFieldLabel label={label} info={info} htmlFor={controlId} optional={optional} />
      ) : (
        <FieldLabel htmlFor={controlId} optional={optional}>
          {label}
        </FieldLabel>
      )}
      <div className="flex items-center gap-2">
        <Input
          id={controlId}
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          className="min-w-0 flex-1"
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          aria-invalid={error !== undefined || undefined}
          {...(placeholder !== undefined ? { placeholder } : {})}
          {...(error !== undefined ? { "aria-describedby": errorId } : {})}
          onChange={(e) => onChange(e.target.value)}
        />
        <MoneyPerMonthUnit currency={currency} />
      </div>
      {error !== undefined && <FieldError id={errorId}>{error}</FieldError>}
      <StoredUsdNote usd={toStoredUsd(value, currency)} currency={currency} />
    </Field>
  );
}

/**
 * Proposed, in progress and review are the board's normal flow and stay quiet (the column says
 * which); done finishes; rejected fails. What waits on a person is the blocked badge's.
 */
const STATUS_BADGE: Record<OrgTicketStatus, BadgeVariant> = {
  proposed: "outline",
  in_progress: "secondary",
  review: "outline",
  done: "success",
  rejected: "destructive",
};

export function TicketStatusBadge({ status }: { status: OrgTicketStatus }) {
  return (
    <Badge variant={STATUS_BADGE[status]}>{S.company.tickets.columns[status] ?? status}</Badge>
  );
}

const PRIORITY_BADGE: Record<OrgTicketPriority, BadgeVariant> = {
  P0: "destructive",
  P1: "warning",
  P2: "outline",
};

export function PriorityBadge({ priority }: { priority: OrgTicketPriority }) {
  return <Badge variant={PRIORITY_BADGE[priority]}>{priority}</Badge>;
}

/** The blocked mark: a warning badge whose tooltip carries the reason and who it waits on. */
export function BlockedBadge({ reason, by }: { reason: string; by?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Badge variant="warning">{S.company.tickets.blocked}</Badge>} />
      <TooltipContent>{S.company.tickets.blockedTooltip(reason, by ?? "—")}</TooltipContent>
    </Tooltip>
  );
}

/** A principal's display name: an employee's name (or its id), a member's user id, "System", "Everyone". */
export function principalLabel(principal: string, names: ReadonlyMap<string, string>): string {
  const p = parsePrincipal(principal);
  switch (p.kind) {
    case "agent":
      return names.get(p.id) ?? p.id;
    case "user":
      return p.id;
    case "all":
      return S.company.principalAll;
    case "system":
      return S.company.principalSystem;
    default:
      return p.raw;
  }
}

/** A person's initial disc, the size of an employee's tile beside it. */
function PersonInitial({
  name,
  size = 14,
  className,
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: Math.round(size * 0.6) }}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground",
        className,
      )}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** A principal as an avatar plus its name (agents get their tile; people a plain initial disc). */
export function PrincipalChip({
  principal,
  names,
  size = 14,
}: {
  principal: string;
  names: ReadonlyMap<string, string>;
  size?: number;
}) {
  const p = parsePrincipal(principal);
  const label = principalLabel(principal, names);
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {p.kind === "agent" ? (
        <EmployeeAvatar id={p.id} size={size} className="shrink-0 rounded" />
      ) : (
        <PersonInitial name={label} size={size} />
      )}
      <span className="truncate">{label}</span>
    </span>
  );
}

/** A section with a quiet one-line empty message. */
export function QuietLine({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("py-1 text-xs text-muted-foreground", className)}>{children}</p>;
}
