/**
 * A list row's secondary actions, gathered behind one "…" button at the row's end (the kit's
 * DropdownMenu), as the Vault, Memory and Schedules lists use it. The button is icon-only, so its
 * accessible name says whose actions they are and its tooltip repeats it.
 */
import type { ReactNode } from "react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@prismshadow/penguin-kit";
import { EllipsisIcon } from "lucide-react";
import { Tip } from "./kit-parts";

export function RowMenu({
  label,
  disabled = false,
  children,
}: {
  /** The trigger's accessible name and tooltip: "More actions for <row>". */
  label: string;
  disabled?: boolean;
  /** The menu's DropdownMenuItem children. */
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <Tip label={label}>
        <DropdownMenuTrigger
          disabled={disabled}
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={label}
              className="text-muted-foreground hover:text-foreground"
            />
          }
        >
          <EllipsisIcon aria-hidden />
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="min-w-36">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
