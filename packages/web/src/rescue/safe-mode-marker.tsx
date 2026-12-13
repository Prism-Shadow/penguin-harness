/**
 * While safe mode is on, a small pill at the bottom centre says so and offers the way out in
 * one click. It sits beside the shell's tree (app.tsx), so it shows over the rescue panel too.
 * Leaving is immediate — the contributions consumer asks the server again — and needs no reload.
 *
 * Kit parts on a floating surface: the warning `Badge` says what is off, a `Button` leaves.
 */
import { Badge, Button } from "@prismshadow/penguin-kit";
import { S } from "../lib/strings";
import { setSafeMode, useSafeMode } from "./safe-mode";

export function SafeModeMarker() {
  const safe = useSafeMode();
  if (!safe) return null;
  return (
    // On the `menu` layer: above the page, below a dialog's overlay.
    <div
      role="status"
      className="fixed bottom-3 left-1/2 z-menu flex max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-2xl bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/10"
    >
      <Badge variant="warning">{S.rescue.marker}</Badge>
      <Button variant="ghost" size="xs" onClick={() => setSafeMode(false)}>
        {S.rescue.leave}
      </Button>
    </div>
  );
}
