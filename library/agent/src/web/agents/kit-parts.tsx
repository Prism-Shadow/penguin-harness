/**
 * The Agent pages' small compositions on the kit, each one shape the UI package used to give
 * these pages: a confirm-first card, the circled "?" beside a title, a hint on a control, the
 * page column, a wait that shows only once it lasts, a fold for help a reader asks for, a
 * dropdown field over a custom panel, and a switch row. Each is the obvious kit composition,
 * kept here so the tabs draw it one way.
 */
import { useEffect, useId, useState, type ComponentType, type ReactElement, type ReactNode } from "react";
import {
  Fold,
  FoldContent,
  FoldTrigger,
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  Avatar,
  AvatarFallback,
  Button,
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  Spinner,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { ChevronDownIcon } from "lucide-react";
import { avatarInitial, useUiStrings } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";

/** A Lucide icon (or any SVG component the kit sizes). */
export type IconComponent = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

/**
 * Confirm first: the title asks, the body says what follows, and the footer answers. While the
 * action runs (`busy`) neither answer is live and the card does not close. `tone="danger"` is the
 * destructive answer, `"primary"` an overwrite that keeps data.
 */
export function ConfirmDialog({
  open,
  title,
  onClose,
  onConfirm,
  confirmLabel,
  cancelLabel = S.common.cancel,
  confirmDisabled = false,
  secondaryLabel,
  onSecondary,
  tone = "danger",
  icon: Icon,
  busy = false,
  className,
  children,
}: {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  onConfirm: () => void;
  confirmLabel: ReactNode;
  cancelLabel?: ReactNode;
  confirmDisabled?: boolean;
  /** A third answer between Cancel and the confirm (e.g. "Keep both"). */
  secondaryLabel?: ReactNode;
  onSecondary?: () => void;
  tone?: "danger" | "primary";
  /** A mark before the title, for a question that is not a delete (a command that runs). */
  icon?: IconComponent;
  busy?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <AlertDialogContent className={className}>
        <AlertDialogHeader>
          {Icon !== undefined && (
            <AlertDialogMedia>
              <Icon aria-hidden />
            </AlertDialogMedia>
          )}
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {children !== undefined && children !== null && children !== false && (
            <AlertDialogDescription render={<div />}>{children}</AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{cancelLabel}</AlertDialogCancel>
          {secondaryLabel !== undefined && onSecondary !== undefined && (
            <Button variant="outline" disabled={busy} onClick={onSecondary}>
              {secondaryLabel}
            </Button>
          )}
          <Button
            variant={tone === "danger" ? "destructive" : "default"}
            disabled={busy || confirmDisabled}
            onClick={onConfirm}
          >
            {busy && <Spinner />}
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}


/**
 * A hint on a control: an icon-only control's name (equal to its accessible name), a disabled
 * reason, or a cut label's full text. A disabled control takes no pointer events, so `wrap` hangs
 * the hint on a span around it instead.
 */
export function Tip({
  label,
  children,
  wrap = false,
  side,
}: {
  label: ReactNode;
  children: ReactElement;
  wrap?: boolean;
  side?: "top" | "bottom" | "left" | "right";
}) {
  if (label === null || label === undefined || label === "") return children;
  return (
    <Tooltip>
      {wrap ? (
        <TooltipTrigger render={<span className="inline-flex max-w-full" />}>
          {children}
        </TooltipTrigger>
      ) : (
        <TooltipTrigger render={children} />
      )}
      <TooltipContent {...(side !== undefined ? { side } : {})}>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * An icon-only button: the icon, its accessible name, and that name again as its tooltip.
 * `reason` replaces the tooltip while the button is off.
 */
export function IconAction({
  icon: Icon,
  label,
  onClick,
  disabled = false,
  reason,
  variant = "ghost",
  size = "icon-sm",
  className,
  destructive = false,
}: {
  icon: IconComponent;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  /** Why it is off; shown as its tooltip while disabled. */
  reason?: string | null;
  variant?: "ghost" | "outline";
  size?: "icon" | "icon-sm" | "icon-xs";
  className?: string;
  /** Hover turns the icon destructive: a delete. */
  destructive?: boolean;
}) {
  const reasonId = useId();
  const why = disabled && reason ? reason : null;
  return (
    <>
      <Tip label={why ?? label} wrap={disabled}>
        <Button
          variant={variant}
          size={size}
          aria-label={label}
          {...(why !== null ? { "aria-describedby": reasonId } : {})}
          disabled={disabled}
          onClick={onClick}
          className={cn(
            "text-muted-foreground hover:text-foreground",
            destructive && "hover:text-destructive",
            className,
          )}
        >
          <Icon aria-hidden />
        </Button>
      </Tip>
      {/* The reason is the off control's description, read after its name. */}
      {why !== null && (
        <span id={reasonId} className="sr-only">
          {why}
        </span>
      )}
    </>
  );
}

/**
 * The page's scroller and its column: it fills the main column, scrolls on its own, and centres
 * the column at `sm` (a settings-shaped page) or `lg` (a list).
 */
export function PageColumn({
  width = "lg",
  className,
  children,
}: {
  width?: "sm" | "lg";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("relative h-full overflow-y-auto p-4 md:p-6", className)}>
      <div className={cn("mx-auto flex flex-col gap-6", width === "sm" ? "max-w-3xl" : "max-w-5xl")}>
        {children}
      </div>
    </div>
  );
}

/** Whether `delay` ms have passed since mount: a short wait shows nothing at all. */
function useElapsed(delay: number): boolean {
  const [shown, setShown] = useState(delay <= 0);
  useEffect(() => {
    if (delay <= 0) return;
    const timer = setTimeout(() => setShown(true), delay);
    return () => clearTimeout(timer);
  }, [delay]);
  return shown;
}

/**
 * A wait: nothing for the first moment, then skeleton rows (or the caller's shapes) under a
 * status announced as loading.
 */
export function Loading({
  rows = 3,
  label,
  className,
  children,
  delay = 300,
}: {
  rows?: number;
  label?: string;
  className?: string;
  /** The skeleton shapes, in place of the rows. */
  children?: ReactNode;
  delay?: number;
}) {
  const shown = useElapsed(delay);
  return (
    <div
      role="status"
      data-state={shown ? "shown" : "pending"}
      className={cn("flex flex-col gap-2", !shown && "invisible", className)}
    >
      <span className="sr-only">{shown ? (label ?? S.common.loading) : ""}</span>
      {children ??
        Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}
    </div>
  );
}

/**
 * Help a reader opens on request: the kit's Fold, "More info" (or the fold's own `title`) on its
 * trigger and the text under it, kept in the page while folded. `label` names what it explains
 * in the trigger's accessible name.
 */
export function HelpFold({
  children,
  label,
  title,
  className,
  defaultOpen = false,
}: {
  children: ReactNode;
  label?: string;
  title?: string;
  className?: string;
  defaultOpen?: boolean;
}) {
  const strings = useUiStrings();
  const name =
    title === undefined && label !== undefined ? strings.moreInfoAbout(label) : undefined;
  return (
    <Fold defaultOpen={defaultOpen} className={className}>
      <FoldTrigger size="xs" {...(name !== undefined ? { "aria-label": name } : {})}>
        {title ?? strings.moreInfo}
      </FoldTrigger>
      <FoldContent keepMounted className="pt-1 text-sm text-pretty text-muted-foreground">
        {children}
      </FoldContent>
    </Fold>
  );
}

/**
 * A field whose control is a dropdown over a panel of the caller's (a searchable multi-select, a
 * one-choice list): drawn as a select trigger, opening a popover the panel fills.
 */
export function PickerField({
  open,
  onOpenChange,
  label,
  ariaLabel,
  muted = false,
  disabled = false,
  id,
  contentClassName,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the trigger shows: the pick, or the placeholder. */
  label: ReactNode;
  ariaLabel: string;
  /** The trigger shows a placeholder, in the muted ink. */
  muted?: boolean;
  disabled?: boolean;
  id?: string;
  contentClassName?: string;
  children: ReactNode;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        disabled={disabled}
        render={
          <Button
            id={id}
            variant="outline"
            aria-label={ariaLabel}
            className="w-full justify-between font-normal"
          />
        }
      >
        <span className={cn("min-w-0 truncate text-start", muted && "text-muted-foreground")}>
          {label}
        </span>
        <ChevronDownIcon aria-hidden className="text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={cn("w-(--anchor-width) min-w-72 gap-0 p-1", contentClassName)}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

/**
 * One switch with its label and, under the label, the consequence (R10). The switch writes at
 * once; `busy` keeps it off while its write is in flight.
 */
export function SwitchRow({
  label,
  description,
  checked,
  onCheckedChange,
  disabled = false,
  className,
}: {
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal" className={cn("items-start", className)}>
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {description !== undefined && description !== null && (
          <FieldDescription>{description}</FieldDescription>
        )}
      </FieldContent>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />
    </Field>
  );
}

/**
 * An Agent's picture on the kit's Avatar: its own picture, else (and once it fails to load) its
 * initial on the fallback disc. Decorative: the name beside it names the Agent. `size` is the
 * kit's rung (24, 32, 40px); a `className` with a `size-*` sets another edge. The picture is a
 * plain image rather than the Avatar's own, which shows only after it has loaded: the address is
 * on the page from the first paint.
 */
export function AgentMark({
  id,
  name,
  src,
  size = "sm",
  className,
}: {
  id: string;
  /** The Agent's display name, for its initial; the id stands in without one. */
  name?: string | undefined;
  /** The Agent's own picture as a URL; undefined draws the initial. */
  src?: string | undefined;
  size?: "sm" | "default" | "lg";
  className?: string;
}) {
  /** The picture that failed to load: a new `src` is tried afresh. */
  const [failed, setFailed] = useState<string | null>(null);
  const shown = src !== undefined && src !== failed;
  return (
    <Avatar size={size} aria-hidden data-agent-avatar="" className={cn("shrink-0", className)}>
      {shown ? (
        <img
          src={src}
          alt=""
          draggable={false}
          onError={() => setFailed(src)}
          className="aspect-square size-full rounded-full object-cover"
        />
      ) : (
        <AvatarFallback className="font-medium">{avatarInitial(name ?? id, id)}</AvatarFallback>
      )}
    </Avatar>
  );
}

/**
 * The asterisk after a required field's label, in the destructive ink; with `label`, that word is
 * there for screen readers too (the kit has no required mark of its own).
 */
export function RequiredMark({ label }: { label?: string }) {
  return (
    <span className="ms-0.5 text-destructive">
      <span aria-hidden>*</span>
      {label !== undefined && <span className="sr-only">{label}</span>}
    </span>
  );
}
