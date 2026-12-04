/**
 * The card: a bordered box on the surface that holds one thing — a chart, a summary, a list of
 * rows, a table — with an optional header row naming it.
 *
 * Two paddings cover the app's shells. A padded card (`sm`, the common one, or `md` for a roomy
 * intro block) keeps its content inside the padding, and its header is a title row above the
 * content. A flush card (`none`) lets rows and tables run edge to edge and clips them to its
 * radius, so a row's hover fill never squares off the corners; its header is a strip ruled off
 * from the rows below.
 *
 * The card carries the `ui-frame` hook, so a theme can redraw the box — Console squares it off,
 * Frost softens the line — without a call site knowing. A flush card's header strip is the
 * frame's `head` slot, which a theme may rule or unfill; a padded card's title row sits inside
 * the padding, not across the frame, and is no slot. One painted card per region: an item inside a grouped card uses `framed={false}`; a table inside one is a bare `Table` (`framed={false}`). Its panel surface takes
 * the shell's wallpaper tint automatically; a card inside a dialog keeps its normal fill.
 */
import { createContext, isValidElement, useContext } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import { ICON_GAP } from "../../../icon-scale";
import { flattenChildren } from "../../../primitives/children";
import { cn } from "../../../primitives/cn";
import { InfoPopover } from "../../overlays/info-popover/info-popover";

export type CardPadding = "none" | "sm" | "md";

const PADDING: Record<CardPadding, string> = {
  none: "",
  sm: "p-3",
  md: "p-4",
};

/** The enclosing card's padding, so a header knows whether it is a title row or a ruled strip. */
const CardPaddingContext = createContext<CardPadding>("sm");

export interface CardProps extends HTMLAttributes<HTMLElement> {
  /** The element to render: a `section` for a titled panel, an `li` for a card in a list. */
  as?: "div" | "section" | "article" | "li";
  /** `sm` (the default) and `md` pad the content; `none` lets rows run edge to edge. */
  padding?: CardPadding;
  /** False for an item inside a grouped card: its parent owns the surface and border. */
  framed?: boolean;
  /** The body opens a detail view; its border deepens on hover without a second fill. */
  interactive?: boolean;
  children?: ReactNode;
}

export function Card({
  as: Tag = "div",
  padding = "sm",
  interactive = false,
  framed = true,
  className = "",
  children,
  ...rest
}: CardProps) {
  return (
    <CardPaddingContext.Provider value={padding}>
      <Tag
        {...rest}
        className={`${framed ? "ui-frame " : ""}min-w-0 rounded-md ${framed ? "border border-line bg-surface" : ""} ${PADDING[padding]} ${interactive ? `cursor-default transition-colors duration-150 ${framed ? "hover:!border-line-emphasis" : "hover:bg-control-hover"}` : ""} ${className}`}
        data-clip-surface={padding === "none" ? "" : undefined}
        data-wallpaper-surface={framed ? "panel" : undefined}
      >
        {children}
      </Tag>
    </CardPaddingContext.Provider>
  );
}

export interface CardTitleProps {
  children?: ReactNode;
  /** What the card means, disclosed by a "?" beside the title. */
  info?: ReactNode;
  /** Accessible subject for `info` when `children` is not a plain string. */
  infoLabel?: string;
  /** Outline heading level: 3 by default, 2 under a page title, 4 inside a subsection. */
  level?: 2 | 3 | 4;
  className?: string;
}

export function CardTitle({
  children,
  info,
  infoLabel,
  level = 3,
  className = "",
}: CardTitleProps) {
  const Title = level === 2 ? "h2" : level === 4 ? "h4" : "h3";
  const label = infoLabel ?? (typeof children === "string" ? children : undefined);
  const baseClass = `flex min-w-0 items-center ${ICON_GAP.row} text-xs font-medium text-fg-muted`;
  return (
    <Title className={className ? cn(baseClass, className) : baseClass}>
      {children}
      {info !== undefined && <InfoPopover label={label}>{info}</InfoPopover>}
    </Title>
  );
}

export function CardDescription({
  children,
  className = "",
  ...rest
}: HTMLAttributes<HTMLParagraphElement>) {
  const baseClass = "mt-0.5 text-xs text-fg-subtle";
  return (
    <p className={className ? cn(baseClass, className) : baseClass} {...rest}>
      {children}
    </p>
  );
}

export function CardAction({ children, className = "", ...rest }: HTMLAttributes<HTMLDivElement>) {
  const baseClass = "flex shrink-0 flex-wrap items-center gap-2";
  return (
    <div className={className ? cn(baseClass, className) : baseClass} {...rest}>
      {children}
    </div>
  );
}

export function CardContent({ children, className = "", ...rest }: HTMLAttributes<HTMLDivElement>) {
  const flush = useContext(CardPaddingContext) === "none";
  const baseClass = flush ? "p-3" : "";
  return (
    <div className={className ? cn(baseClass, className) : baseClass} {...rest}>
      {children}
    </div>
  );
}

export function CardFooter({ children, className = "", ...rest }: HTMLAttributes<HTMLDivElement>) {
  const flush = useContext(CardPaddingContext) === "none";
  const baseClass = `flex flex-wrap items-center justify-end gap-2 ${
    flush ? "border-t border-line-muted px-3 py-2" : "mt-3 border-t border-line-muted pt-2"
  }`;
  return (
    <div className={className ? cn(baseClass, className) : baseClass} {...rest}>
      {children}
    </div>
  );
}

export interface CardHeaderProps {
  /** What the card holds, in the small muted rung (optional when composing `<CardTitle>`). */
  title?: ReactNode;
  /** One quiet line under the title (optional when composing `<CardDescription>`). */
  description?: ReactNode;
  /** What the card means, disclosed by a "?" beside the title. */
  info?: ReactNode;
  /** Controls at the end of the row (optional when composing `<CardAction>`). */
  actions?: ReactNode;
  /** The title's outline level: 3 under a page's sections (the default), 2 under the page title. */
  level?: 2 | 3 | 4;
  className?: string;
  children?: ReactNode;
}

/**
 * The card's header: supports both compound slots (`<CardTitle>`, `<CardDescription>`,
 * `<CardAction>`) and direct props (`title`, `description`, `info`, `actions`), rendering the
 * identical DOM in both forms.
 */
export function CardHeader({
  title,
  description,
  info,
  actions,
  level = 3,
  className = "",
  children,
}: CardHeaderProps) {
  const flush = useContext(CardPaddingContext) === "none";
  const baseClass = `flex flex-wrap items-center justify-between gap-x-2 gap-y-1 ${
    flush ? "border-b border-line-muted px-3 py-2" : "mb-2"
  }`;
  const headerClass = className ? cn(baseClass, className) : `${baseClass} `;

  if (title === undefined && children !== undefined) {
    const titleStack: ReactNode[] = [];
    const actionNodes: ReactNode[] = [];
    for (const child of flattenChildren(children)) {
      if (isValidElement(child) && child.type === CardAction) {
        actionNodes.push(child);
      } else {
        titleStack.push(child);
      }
    }
    return (
      <div data-slot={flush ? "head" : undefined} className={headerClass}>
        <div className="min-w-0">{titleStack}</div>
        {actions !== undefined ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
        ) : actionNodes.length === 1 ? (
          actionNodes[0]
        ) : actionNodes.length > 1 ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{actionNodes}</div>
        ) : null}
      </div>
    );
  }
  const Title = level === 2 ? "h2" : level === 4 ? "h4" : "h3";
  return (
    <div data-slot={flush ? "head" : undefined} className={headerClass}>
      <div className="min-w-0">
        <Title
          className={`flex min-w-0 items-center ${ICON_GAP.row} text-xs font-medium text-fg-muted`}
        >
          {title}
          {info !== undefined && (
            <InfoPopover label={typeof title === "string" ? title : undefined}>{info}</InfoPopover>
          )}
        </Title>
        {description !== undefined && (
          <p className="mt-0.5 text-xs text-fg-subtle">{description}</p>
        )}
      </div>
      {actions !== undefined && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}
