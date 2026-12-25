/**
 * Compound card slots for `@prismshadow/penguin-ui/primitives`: `CardHeader` composed from
 * `CardTitle`, `CardDescription` and `CardAction`, plus `CardContent` and `CardFooter`.
 *
 * The composed header renders the same DOM as the root entry's prop-based `CardHeader`
 * (`title`, `description`, `info`, `actions`); given `title`, this `CardHeader` simply renders
 * that one. The root entry's `Card` and `CardHeader` are unchanged.
 */
import { isValidElement, useContext } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import { CardPaddingContext } from "../components/layout/card/card-context";
import { CardHeader as PropCardHeader } from "../components/layout/card/card";
import type { CardHeaderProps as PropCardHeaderProps } from "../components/layout/card/card";
import { InfoPopover } from "../components/overlays/info-popover/info-popover";
import { ICON_GAP } from "../icon-scale";
import { flattenChildren } from "./children";
import { cn } from "./cn";

export { Card } from "../components/layout/card/card";
export type { CardPadding, CardProps } from "../components/layout/card/card";

export interface CardTitleProps {
  children?: ReactNode;
  /** What the card means, disclosed by a "?" beside the title. */
  info?: ReactNode;
  /** The subject `info` is about, when `children` is not a plain string. */
  infoLabel?: string;
  /** The heading's outline level: 3 by default, 2 under the page title, 4 in a subsection. */
  level?: 2 | 3 | 4;
  className?: string;
}

const TITLE = `flex min-w-0 items-center ${ICON_GAP.row} text-xs font-medium text-fg-muted`;

export function CardTitle({ children, info, infoLabel, level = 3, className }: CardTitleProps) {
  const Title = level === 2 ? "h2" : level === 4 ? "h4" : "h3";
  const label = infoLabel ?? (typeof children === "string" ? children : undefined);
  return (
    <Title className={className ? cn(TITLE, className) : TITLE}>
      {children}
      {info !== undefined && <InfoPopover label={label}>{info}</InfoPopover>}
    </Title>
  );
}

const DESCRIPTION = "mt-0.5 text-xs text-fg-subtle";

export function CardDescription({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p {...rest} className={className ? cn(DESCRIPTION, className) : DESCRIPTION}>
      {children}
    </p>
  );
}

/** As the prop-based header's actions: never wider than the row, so they wrap rather than overflow. */
const ACTION = "flex max-w-full shrink-0 flex-wrap items-center gap-2";

/** The controls at the end of the header row: a filter, a range switch, an add button. */
export function CardAction({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={className ? cn(ACTION, className) : ACTION}>
      {children}
    </div>
  );
}

export interface ComposedCardHeaderProps {
  title?: undefined;
  /** `CardTitle`, `CardDescription` and `CardAction`, in any order. */
  children?: ReactNode;
  className?: string;
}

export type CardHeaderProps = PropCardHeaderProps | ComposedCardHeaderProps;

/**
 * The card's header. Composed: the `CardAction` children go to the end of the row and the rest
 * stack on the left. In a padded card it is the row above the content; in a flush card, a strip
 * ruled off from the rows below.
 */
export function CardHeader(props: CardHeaderProps) {
  const flush = useContext(CardPaddingContext) === "none";
  if (props.title !== undefined) return <PropCardHeader {...props} />;
  const { children, className = "" } = props as ComposedCardHeaderProps;
  const stack: ReactNode[] = [];
  const actions: ReactNode[] = [];
  for (const child of flattenChildren(children)) {
    (isValidElement(child) && child.type === CardAction ? actions : stack).push(child);
  }
  return (
    <div
      data-slot={flush ? "head" : undefined}
      className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-1 ${
        flush ? "border-b border-line-muted px-3 py-2" : "mb-2"
      } ${className}`}
    >
      <div className="min-w-0">{stack}</div>
      {actions.length === 1 ? (
        actions[0]
      ) : actions.length > 1 ? (
        <CardAction>{actions}</CardAction>
      ) : null}
    </div>
  );
}

/** The card's body; in a flush card (`padding="none"`) it brings back the default padding. */
export function CardContent({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const base = useContext(CardPaddingContext) === "none" ? "p-3" : "";
  return (
    <div {...rest} className={className ? cn(base, className) : base || undefined}>
      {children}
    </div>
  );
}

/** A ruled row at the bottom of the card for its buttons, aligned to the end. */
export function CardFooter({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const flush = useContext(CardPaddingContext) === "none";
  const base = `flex flex-wrap items-center justify-end gap-2 border-t border-line-muted ${
    flush ? "px-3 py-2" : "mt-3 pt-2"
  }`;
  return (
    <div {...rest} className={className ? cn(base, className) : base}>
      {children}
    </div>
  );
}
