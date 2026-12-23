/**
 * The mark of something that waits for the person: an approval is pending in it. One drawing and
 * one set of words wherever that is said, a conversation's row in the sidebar, a subagent in the
 * Agents panel, that panel's tab and the buttons that lead to it.
 */
import { HourglassIcon } from "kubai-icons-react/line";
import { cn } from "@prismshadow/penguin-kit";
import { LineIcon, S } from "@prismshadow/penguin-web/internal";

/** What the mark says, for its tooltip and a screen reader. */
export function waitingWords(count: number): string {
  return S.chat.pendingApprovals(count);
}

/** The drawing alone, for a place that says the words itself. */
export function WaitingMark({ size = 14, className }: { size?: number; className?: string }) {
  // The warning tone mixed halfway to the ink (the kit's warning badge mixes its text so): a
  // pack's warning is a fill-grade tone, under 3:1 on a light sidebar alone; half holds
  // 3.1:1 on the selected fill in every pack.
  return (
    <LineIcon
      icon={HourglassIcon}
      box={size}
      className={cn("text-[color-mix(in_oklab,var(--warning)_50%,var(--foreground))]", className)}
    />
  );
}
