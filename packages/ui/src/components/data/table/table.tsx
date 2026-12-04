/**
 * The data table: a header row in the small rung, medium weight and muted ink, ruled off from the
 * body; rows ruled off from each other that lighten under the pointer; two densities.
 *
 * A table on its own is framed — a bordered box on the surface that scrolls sideways when the
 * columns outgrow it, with the header on the muted strip — and carries the `ui-frame` hook like a
 * card, so a theme redraws both boxes alike. A table inside a card is bare (`framed={false}`): the
 * card is the box, and the header keeps its rung and its rule without a strip.
 *
 * Supports both compound `shadcn/ui` composition (`<TableHeader><TableRow><TableHead>`) on
 * `@prismshadow/penguin-ui/primitives` and the compact `<TableHeader><TableHeaderCell>` / legacy
 * `<TableHead><TableHeaderCell>` shorthand, producing identical `<thead><tr><th>` markup.
 */
import { createContext, isValidElement, useContext } from "react";
import type {
  HTMLAttributes,
  ReactNode,
  TableHTMLAttributes,
  TdHTMLAttributes,
  ThHTMLAttributes,
} from "react";
import { flattenChildren } from "../../../primitives/children";
import { cn } from "../../../primitives/cn";

export type TableSize = "sm" | "md";

interface TableContextValue {
  size: TableSize;
  framed: boolean;
}

const TableContext = createContext<TableContextValue>({ size: "md", framed: true });
const TableSectionContext = createContext<"head" | "body">("body");

/** A cell's padding per density; the header and the body share it, so columns line up. */
const CELL: Record<TableSize, string> = {
  sm: "px-2 py-1.5",
  md: "px-3 py-2",
};

export interface TableProps extends TableHTMLAttributes<HTMLTableElement> {
  /** `md` on a page (the default), `sm` in a dialog, a card or a dense panel. */
  size?: TableSize;
  /** Its own bordered box (the default); `false` inside a card, which is the box. */
  framed?: boolean;
  /** Read by assistive technology only: what the table lists. */
  caption?: ReactNode;
  /** On the box around the table: its place in the page. */
  className?: string;
  /** On the table: a minimum width for the columns, a fixed layout. */
  tableClassName?: string;
  children?: ReactNode;
}

export function Table({
  size = "md",
  framed = true,
  caption,
  className = "",
  tableClassName = "",
  children,
  ...rest
}: TableProps) {
  return (
    <TableContext.Provider value={{ size, framed }}>
      <div
        className={`${
          framed
            ? "ui-frame overflow-x-auto overflow-y-clip rounded-md border border-line bg-surface"
            : "overflow-x-auto"
        } ${className}`}
        data-wallpaper-surface={framed ? "panel" : undefined}
      >
        <table
          {...rest}
          className={`w-full text-left ${size === "sm" ? "text-xs" : "text-sm"} ${tableClassName}`}
        >
          {caption !== undefined && <caption className="sr-only">{caption}</caption>}
          {children}
        </table>
      </div>
    </TableContext.Provider>
  );
}

export interface TableHeaderProps extends HTMLAttributes<HTMLTableSectionElement> {
  children?: ReactNode;
}

/**
 * The `<thead>` section: renders `<thead>{children}</thead>` for `<TableRow>` or extracted row
 * components (`<HeaderRow />`), and wraps direct `<TableHeaderCell>` / `<th>` children in the
 * ruled header `<tr>` so both forms emit a single valid `<thead><tr>...</tr></thead>`.
 */
export function TableHeader({ children, className, ...rest }: TableHeaderProps) {
  const { framed } = useContext(TableContext);
  const items = flattenChildren(children);
  const hasDirectHeaderCell = items.some(
    (child) => isValidElement(child) && (child.type === TableHeaderCell || child.type === "th"),
  );
  const baseHeadRow = `border-b border-line text-xs text-fg-muted${framed ? " bg-surface-muted" : ""}`;
  return (
    <TableSectionContext.Provider value="head">
      <thead className={className} {...rest}>
        {hasDirectHeaderCell ? <tr className={baseHeadRow}>{children}</tr> : children}
      </thead>
    </TableSectionContext.Provider>
  );
}

/** Legacy root `@prismshadow/penguin-ui` header wrapper (`<thead><tr>...</tr></thead>`). */
export function TableHead({ children, className, ...rest }: TableHeaderProps) {
  const { framed } = useContext(TableContext);
  const items = flattenChildren(children);
  const hasExplicitRow = items.some(
    (child) => isValidElement(child) && (child.type === TableRow || child.type === "tr"),
  );
  const baseHeadRow = `border-b border-line text-xs text-fg-muted${framed ? " bg-surface-muted" : ""}`;
  return (
    <TableSectionContext.Provider value="head">
      <thead className={className} {...rest}>
        {hasExplicitRow ? children : <tr className={baseHeadRow}>{children}</tr>}
      </thead>
    </TableSectionContext.Provider>
  );
}

export type TableAlign = "left" | "center" | "right";

const ALIGN: Record<TableAlign, string> = {
  left: "text-left",
  center: "text-center",
  right: "text-right",
};

export interface TableHeaderCellProps extends ThHTMLAttributes<HTMLTableCellElement> {
  align?: TableAlign;
  children?: ReactNode;
}

/** A column's name (`<th scope="col">`). Headers never wrap; an empty one heads an actions column. */
export function TableHeaderCell({
  align = "left",
  className = "",
  children,
  ...rest
}: TableHeaderCellProps) {
  const { size } = useContext(TableContext);
  const baseClass = `${CELL[size]} whitespace-nowrap font-medium ${ALIGN[align]}`;
  return (
    <th scope="col" {...rest} className={className ? cn(baseClass, className) : baseClass}>
      {children}
    </th>
  );
}

export function TableBody({
  children,
  ...rest
}: HTMLAttributes<HTMLTableSectionElement> & { children?: ReactNode }) {
  return (
    <TableSectionContext.Provider value="body">
      <tbody {...rest}>{children}</tbody>
    </TableSectionContext.Provider>
  );
}

/** A table row: renders the ruled header strip inside `<TableHeader>` and hoverable body rows inside `<TableBody>`. */
export function TableRow({
  className = "",
  children,
  ...rest
}: HTMLAttributes<HTMLTableRowElement> & { children?: ReactNode }) {
  const section = useContext(TableSectionContext);
  const { framed } = useContext(TableContext);
  if (section === "head") {
    const baseHeadRow = `border-b border-line text-xs text-fg-muted${framed ? " bg-surface-muted" : ""}`;
    return (
      <tr {...rest} className={className ? cn(baseHeadRow, className) : baseHeadRow}>
        {children}
      </tr>
    );
  }
  const baseBodyRow = `border-b border-line-muted transition-colors duration-150 last:border-b-0 hover:bg-control-hover${
    rest.onClick !== undefined ? " cursor-default" : ""
  }`;
  return (
    <tr {...rest} className={className ? cn(baseBodyRow, className) : baseBodyRow}>
      {children}
    </tr>
  );
}

export interface TableCellProps extends TdHTMLAttributes<HTMLTableCellElement> {
  align?: TableAlign;
  /** A figure: tabular, and right-aligned unless `align` says otherwise. */
  numeric?: boolean;
  /** Keep the cell on one line. */
  nowrap?: boolean;
  children?: ReactNode;
}

export function TableCell({
  align,
  numeric = false,
  nowrap = false,
  className = "",
  children,
  ...rest
}: TableCellProps) {
  const { size } = useContext(TableContext);
  const side = align ?? (numeric ? "right" : "left");
  const baseClass = [
    CELL[size],
    ALIGN[side],
    numeric ? "tabular-nums" : "",
    nowrap ? "whitespace-nowrap" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <td {...rest} className={className ? cn(baseClass, className) : baseClass}>
      {children}
    </td>
  );
}
