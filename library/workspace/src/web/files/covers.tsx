import { Badge } from "@prismshadow/penguin-kit";
import { PaperclipIcon } from "lucide-react";

/**
 * Drop feedback over the panel: a dashed frame inside its edge and a label naming the directory
 * the files will land in. Pure feedback: the hit test stays on the rows underneath, which is how a
 * folder row can be the target.
 */
export function DropOverlay({ title }: { title: string }) {
  return (
    // Drawn last in the panel, so it paints over the panes without a layer of its own.
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 flex items-end justify-center rounded-[inherit] p-3"
    >
      <div className="absolute inset-1 rounded-lg border-2 border-dashed border-ring bg-background/40" />
      <Badge variant="outline" className="relative max-w-full bg-background">
        <PaperclipIcon />
        <span className="truncate">{title}</span>
      </Badge>
    </div>
  );
}
