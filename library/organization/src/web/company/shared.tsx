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
  Popover,
  PopoverContent,
  PopoverTrigger,
  Progress,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import {
  ArrowUpRightIcon,
  CircleAlertIcon,
  CircleHelpIcon,
  HashIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";

import type {
  OrgStatus,
  OrgTicketPriority,
  OrgTicketStatus,
} from "@prismshadow/penguin-library-organization/types";
import { S, formatMoney, formatPercent } from "@prismshadow/penguin-web/internal";
import type { Currency } from "@prismshadow/penguin-web/internal";

import { EmployeeAvatar } from "./employee-avatar";
import { toStoredUsd, unitLabel } from "./budget-input";
import { budgetTone, type BudgetTone } from "./finance-tree";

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
export type BadgeVariant = "secondary" | "outline" | "success" | "warning" | "destructive" | "info";

/** A budget tone as text ink and as a fill. */
export const BUDGET_INK: Record<BudgetTone, string> = {
  muted: "text-muted-foreground",
  success: "text-foreground",
  attention: "text-warning",
  danger: "text-destructive",
};
export const BUDGET_FILL: Record<BudgetTone, string> = {
  muted: "bg-muted-foreground/40",
  success: "bg-primary",
  attention: "bg-warning",
  danger: "bg-destructive",
};
/** The same fills on a kit Progress's indicator (literal classes, so Tailwind sees them). */
const BUDGET_PROGRESS: Record<BudgetTone, string> = {
  muted: "[&_[data-slot=progress-indicator]]:bg-muted-foreground/40",
  success: "[&_[data-slot=progress-indicator]]:bg-primary",
  attention: "[&_[data-slot=progress-indicator]]:bg-warning",
  danger: "[&_[data-slot=progress-indicator]]:bg-destructive",
};

/**
 * A hint on a control whose words are not on screen (an icon-only button, a mark, a cut line):
 * the kit's Tooltip around the element given as `render`.
 */
export function Hint({
  label,
  side,
  children,
}: {
  label: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  /** The element the hint is about; rendered as the trigger. */
  children: React.ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent {...(side !== undefined ? { side } : {})}>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The circled "?" beside a title or a total: hovering opens what it discloses, a click pins it.
 * `label` names what it is about ("More info: <label>").
 */
export function InfoHint({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    // p4: InfoPopover
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={S.common.moreInfoAbout(label)}
            className={cn(
              "size-4 shrink-0 rounded-full text-muted-foreground hover:text-foreground",
              className,
            )}
          />
        }
      >
        <CircleHelpIcon className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent className="w-auto max-w-80 text-xs leading-relaxed">{children}</PopoverContent>
    </Popover>
  );
}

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
    <Hint label={label}>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={label}
        onClick={onClick}
        className={cn("text-muted-foreground", className)}
      >
        <ArrowUpRightIcon />
      </Button>
    </Hint>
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
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "min-w-0 rounded-sm text-start underline-offset-4 outline-none hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {children}
    </button>
  );
  return hint !== undefined ? <Hint label={hint}>{button}</Hint> : button;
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
const ORG_STATUS_DOT: Record<OrgStatusKind, string> = {
  invalid: "bg-destructive",
  paused: "bg-warning",
  active: "bg-muted-foreground/50",
};

/** An organization's headline state as a badge: invalid outranks paused, paused outranks active. The reason rides in the tooltip when the configuration is invalid. */
export function OrgStatusPill({ org }: { org: { status: OrgStatus; invalid?: string } }) {
  const kind = orgStatusKind(org);
  const badge = <Badge variant={ORG_STATUS_BADGE[kind]}>{orgStatusLabel(kind)}</Badge>;
  return org.invalid !== undefined ? <Hint label={org.invalid}>{badge}</Hint> : badge;
}

/** The same state as a small dot (the switcher's rows), its name in the tooltip and sr text. */
export function OrgStatusDot({ org }: { org: { status: OrgStatus; invalid?: string } }) {
  const kind = orgStatusKind(org);
  const label = orgStatusLabel(kind);
  return (
    <Hint label={label}>
      <span className="inline-flex shrink-0 items-center">
        <span className={cn("block size-1.5 rounded-full", ORG_STATUS_DOT[kind])} />
        <span className="sr-only">{label}</span>
      </span>
    </Hint>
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
    ? `${formatMoney(cost, currency)} · ${S.company.noBudget}`
    : `${S.company.spendOfBudget(formatMoney(cost, currency), formatMoney(budget, currency))} · ${formatPercent(ratio)}`;
}

/**
 * A ring of `ratio` (0–1, capped) drawn clockwise from 12 o'clock over a track, in a fill
 * class's colour. The kit has no ring of its own (kit gap: a radial Progress).
 */
export function RingMeter({
  ratio,
  label,
  size = 64,
  tone,
  children,
}: {
  ratio: number | undefined;
  label: string;
  size?: number;
  tone: BudgetTone;
  children?: ReactNode;
}) {
  const share = ratio === undefined ? 0 : Math.min(1, Math.max(0, ratio));
  const stroke = Math.max(3, Math.round(size * 0.1));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <Hint label={label}>
      <span
        role="img"
        aria-label={label}
        className="relative inline-flex shrink-0"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-muted" />
          {share > 0 && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${c * share} ${c}`}
              className={cn(
                tone === "danger"
                  ? "stroke-destructive"
                  : tone === "attention"
                    ? "stroke-warning"
                    : "stroke-primary",
              )}
            />
          )}
        </svg>
        {children !== undefined && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 flex items-center justify-center leading-none font-semibold tabular-nums"
            style={{ fontSize: Math.round(size * 0.22) }}
          >
            {children}
          </span>
        )}
      </span>
    </Hint>
  );
}

/**
 * Spend against a budget as a ring: the used share in the budget's tone (warning from 80%,
 * destructive from 100%, full when over), the percent inside; an empty ring with a dash when
 * there is no budget. The exact amounts ride in the accessible name and tooltip.
 */
export function SpendRing({
  cost,
  budget,
  ratio,
  currency,
  size = 64,
}: {
  cost: number;
  budget?: number;
  ratio?: number;
  currency: Currency;
  size?: number;
}) {
  return (
    <RingMeter
      ratio={ratio}
      tone={budgetTone(ratio)}
      size={size}
      label={spendLabel(cost, currency, budget, ratio)}
    >
      {budget === undefined ? "—" : formatPercent(ratio)}
    </RingMeter>
  );
}

/** Spend against a budget as a bar: warning from 80%, destructive from 100%; an empty bar when there is no budget. */
export function BudgetBar({
  cost,
  budget,
  ratio,
  currency,
  compact = false,
}: {
  cost: number;
  budget?: number;
  ratio?: number;
  currency: Currency;
  compact?: boolean;
}) {
  const tone = budgetTone(ratio);
  const width = ratio === undefined ? 0 : Math.min(100, Math.max(0, ratio * 100));
  const label = spendLabel(cost, currency, budget, ratio);
  return (
    <div className={compact ? "min-w-24" : ""}>
      {!compact && <p className={cn("mb-1 text-xs font-medium", BUDGET_INK[tone])}>{label}</p>}
      <Hint label={label}>
        <Progress
          value={Math.round(width)}
          aria-label={label}
          className={cn("w-full gap-0", BUDGET_PROGRESS[tone])}
        />
      </Hint>
    </div>
  );
}

/** The unit that follows a budget box: the currency the reader picked, and the period ("$ / month"). */
export function MoneyPerMonthUnit({ currency }: { currency: Currency }) {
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
      {S.company.budgetStoredAs(formatMoney(usd, "USD"))}
    </span>
  );
}

/**
 * A field's title with its "?" beside it, for a control that has no info slot of its own (a
 * Select, a picker, the budget box). The "?" is a button, so it sits beside the label rather
 * than inside it. Pass `htmlFor` when the control has an id. `required` draws the mark only.
 */
export function InfoFieldLabel({
  label,
  info,
  required,
  htmlFor,
}: {
  label: string;
  info: ReactNode;
  required?: boolean;
  htmlFor?: string;
}) {
  return (
    <span className="flex items-center gap-1">
      <FieldLabel {...(htmlFor !== undefined ? { htmlFor } : {})}>
        {label}
        {required && (
          <span aria-hidden className="text-destructive">
            *
          </span>
        )}
      </FieldLabel>
      <InfoHint label={label}>{info}</InfoHint>
    </span>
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
  onChange: (text: string) => void;
}) {
  const controlId = useId();
  const errorId = `${controlId}-error`;
  return (
    <Field data-invalid={error !== undefined || undefined}>
      {info !== undefined ? (
        <InfoFieldLabel label={label} info={info} htmlFor={controlId} />
      ) : (
        <FieldLabel htmlFor={controlId}>{label}</FieldLabel>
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

/** Proposed and in progress are quiet; review waits on a person; done finishes; rejected fails. */
const STATUS_BADGE: Record<OrgTicketStatus, BadgeVariant> = {
  proposed: "outline",
  in_progress: "secondary",
  review: "warning",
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
    <Hint label={S.company.tickets.blockedTooltip(reason, by ?? "—")}>
      <Badge variant="warning">{S.company.tickets.blocked}</Badge>
    </Hint>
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
export function PersonInitial({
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
