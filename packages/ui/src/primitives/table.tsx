/**
 * The table for `@prismshadow/penguin-ui/primitives`, in shadcn/ui's composition:
 *
 *   <Table>
 *     <TableHeader>
 *       <TableRow>
 *         <TableHead>Name</TableHead>
 *       </TableRow>
 *     </TableHeader>
 *     <TableBody>
 *       <TableRow>
 *         <TableCell>alpha</TableCell>
 *       </TableRow>
 *     </TableBody>
 *   </Table>
 *
 * `TableHead` here is the header cell (shadcn/ui's name), not the root entry's `<thead>` wrapper.
 * A `TableRow` inside `TableHeader` takes the header strip's look, so the markup is the same
 * `<thead><tr><th>` the root entry's `TableHead` + `TableHeaderCell` render. `TableHeader` also
 * accepts header cells directly and wraps them in that row. The root entry's table is unchanged.
 */
import { createContext, isValidElement, useContext } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import {
  TableHeaderCell,
  TableRow as BodyRow,
} from "../components/data/table/table";
import { TableContext } from "../components/data/table/table-context";
import { flattenChildren } from "./children";

export {
  Table,
  TableCell,
  TableHeaderCell,
  TableHeaderCell as TableHead,
} from "../components/data/table/table";
export type {
  TableAlign,
  TableCellProps,
  TableHeaderCellProps,
  TableHeaderCellProps as TableHeadProps,
  TableProps,
  TableSize,
} from "../components/data/table/table";

const SectionContext = createContext<"head" | "body">("body");

function useHeadRowClass(): string {
  const { framed } = useContext(TableContext);
  return `border-b border-line text-xs text-fg-muted ${framed ? "bg-surface-muted" : ""}`;
}

export type TableHeaderProps = HTMLAttributes<HTMLTableSectionElement>;

export function TableHeader({ children, ...rest }: TableHeaderProps) {
  const headRow = useHeadRowClass();
  const cellsOnly = flattenChildren(children).some(
    (child) => isValidElement(child) && (child.type === TableHeaderCell || child.type === "th"),
  );
  return (
    <SectionContext.Provider value="head">
      <thead {...rest}>{cellsOnly ? <tr className={headRow}>{children}</tr> : children}</thead>
    </SectionContext.Provider>
  );
}

export type TableBodyProps = HTMLAttributes<HTMLTableSectionElement>;

export function TableBody({ children, ...rest }: TableBodyProps) {
  return (
    <SectionContext.Provider value="body">
      <tbody {...rest}>{children}</tbody>
    </SectionContext.Provider>
  );
}

export type TableRowProps = HTMLAttributes<HTMLTableRowElement> & { children?: ReactNode };

/** A header row inside `TableHeader`; elsewhere the root entry's body row. */
export function TableRow({ className = "", children, ...rest }: TableRowProps) {
  const section = useContext(SectionContext);
  const headRow = useHeadRowClass();
  if (section === "body") {
    return (
      <BodyRow {...rest} className={className}>
        {children}
      </BodyRow>
    );
  }
  return (
    <tr {...rest} className={className ? `${headRow} ${className}` : headRow}>
      {children}
    </tr>
  );
}
