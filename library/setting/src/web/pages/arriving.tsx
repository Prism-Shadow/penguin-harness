/**
 * What stands below something whose height only an answer gives: it takes its place at once and
 * shows once the answer is there, so nothing moves away from a pointer. A link to one of its rows
 * waits for that too (`data-arriving`, settings-anchor.ts).
 */
import type { ReactNode } from "react";
import { cn } from "@prismshadow/penguin-kit";

export function Arriving({ waits, children }: { waits: boolean; children: ReactNode }) {
  return (
    <div data-arriving={waits || undefined} className={cn("contents", waits && "invisible")}>
      {children}
    </div>
  );
}
