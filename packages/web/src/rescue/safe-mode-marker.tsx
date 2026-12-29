/**
 * While safe mode is on, a small pill at the bottom centre says so and offers the way out in
 * one click. It sits beside the shell's tree (app.tsx), so it shows over the rescue panel too.
 * Leaving is immediate — the contributions consumer asks the server again — and needs no reload.
 *
 * Kit parts on a floating `Card`: the warning `Badge` says what is off, a `Button` leaves.
 */
import { Badge, Button, Card } from "@prismshadow/penguin-kit";
import { S } from "../lib/strings";
import { setSafeMode, useSafeMode } from "./safe-mode";

export function SafeModeMarker() {
  const safe = useSafeMode();
  if (!safe) return null;
  return (
    <div className="style-penguin contents">
      {/* On the `menu` layer: above the page, below a dialog's overlay. */}
      <Card
        variant="floating"
        flush
        role="status"
        className="fixed bottom-3 left-1/2 z-menu -translate-x-1/2"
      >
        <div className="flex flex-wrap items-center justify-center gap-2 p-1">
          <Badge variant="warning">{S.rescue.marker}</Badge>
          <Button variant="ghost" size="xs" onClick={() => setSafeMode(false)}>
            {S.rescue.leave}
          </Button>
        </div>
      </Card>
    </div>
  );
}
