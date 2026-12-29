/** The Agent pages' small compositions on the kit, each one shape that several tabs draw. */
import {
  useEffect,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  ConfirmDialog as KitConfirmDialog,
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { ChevronDownIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

/** A Lucide icon (or any SVG component the kit sizes). */
export type IconComponent = ComponentType<{
  className?: string;
  "aria-hidden"?: boolean;
}>;

/** The kit's question before a step, its body a sentence or blocks under the title. */
export function ConfirmDialog({
  tone = "danger",
  icon: Icon,
  secondaryLabel,
  onSecondary,
  children,
  ...props
}: Omit<
  ComponentProps<typeof KitConfirmDialog>,
  "variant" | "icon" | "secondaryAction" | "description" | "children"
> & {
  /** `primary`: an overwrite that keeps data. */
  tone?: "danger" | "primary";
  icon?: IconComponent;
  /** A third answer between Cancel and the confirm ("Keep both"). */
  secondaryLabel?: ReactNode;
  onSecondary?: () => void;
  children?: ReactNode;
}) {
  return (
    <KitConfirmDialog
      {...props}
      variant={tone === "danger" ? "destructive" : "default"}
      icon={Icon !== undefined && <Icon aria-hidden />}
      description={children}
      {...(secondaryLabel !== undefined && onSecondary !== undefined
        ? { secondaryAction: { label: secondaryLabel, onClick: onSecondary } }
        : {})}
    />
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

/** A wait: nothing for a moment, so a quick answer never flashes it, then skeletons fade in. */
export function Loading({
  rows = 3,
  className,
  children,
}: {
  rows?: number;
  className?: string;
  /** The skeleton shapes, in place of the rows. */
  children?: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div
      role="status"
      data-state={shown ? "shown" : "pending"}
      className={cn(
        "flex flex-col gap-2 transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
        !shown && "opacity-0",
        className,
      )}
    >
      <span className="sr-only">{shown ? S.common.loading : ""}</span>
      {children ??
        Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}
    </div>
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
            aria-label={
              typeof label === "string" && label.trim() !== "" && label.trim() !== ariaLabel.trim()
                ? `${label.trim()} ${ariaLabel.trim()}`.trim()
                : ariaLabel
            }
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
        className={cn(
          "w-(--anchor-width) min-w-[min(18rem,var(--available-width))] gap-0 p-1",
          contentClassName,
        )}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
