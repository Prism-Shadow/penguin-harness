/**
 * The App info dialog's folds (the earlier release notes, the licences, one licence's text): the
 * WAI-ARIA disclosure, a real button with `aria-expanded` and `aria-controls` whose chevron turns
 * as it opens. Its panel is the caller's, mounted (and `hidden`) while folded so `aria-controls`
 * always resolves.
 */
import type { ReactNode } from "react";
import { Button } from "@prismshadow/penguin-kit";
import { ChevronRightIcon } from "lucide-react";

export function FoldToggle({
  expanded,
  onToggle,
  panelId,
  size = "sm",
  className,
  children,
}: {
  expanded: boolean;
  onToggle: () => void;
  panelId: string;
  size?: "sm" | "xs";
  className?: string;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size={size}
      aria-expanded={expanded}
      aria-controls={panelId}
      onClick={onToggle}
      className={`-ms-2 text-muted-foreground hover:text-foreground ${className ?? ""}`}
    >
      <ChevronRightIcon
        aria-hidden
        className={`transition-transform duration-150 ${expanded ? "rotate-90" : ""}`}
      />
      {children}
    </Button>
  );
}
