/**
 * The table's density and framing, in a module of its own so the compound header in
 * `@prismshadow/penguin-ui/primitives` reads the same value as the cells without the root entry
 * exporting it.
 */
import { createContext } from "react";

export type TableSize = "sm" | "md";

export interface TableContextValue {
  size: TableSize;
  framed: boolean;
}

export const TableContext = createContext<TableContextValue>({ size: "md", framed: true });
