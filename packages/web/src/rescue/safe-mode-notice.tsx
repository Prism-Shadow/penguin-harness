/**
 * While safe mode is on, a row of its own says so and offers the way out in one click: under the top
 * row in the shell (web-app/app-layout.tsx), at the window's foot on every page outside it
 * (`SafeModeFrame`). It takes its height from the page, so it lies over nothing. Leaving is
 * immediate, the contributions consumer asks the server again, and needs no reload.
 */
import { useRef } from "react";
import type { ReactNode } from "react";
import { AlertBanner, AlertDescription, Button } from "@prismshadow/penguin-kit";
import { ShieldAlertIcon } from "lucide-react";
import { S } from "../lib/strings";
import { usePresence } from "../lib/swap-fade";
import { setSafeMode, useSafeMode } from "./safe-mode";

export function SafeModeNotice({
  side,
  className,
}: {
  side?: "top" | "bottom";
  className?: string | undefined;
}) {
  const safe = useSafeMode();
  const ref = useRef<HTMLDivElement>(null);
  if (!usePresence(ref, safe)) return null;
  return (
    <div className="style-penguin contents">
      <AlertBanner
        ref={ref}
        variant="warning"
        {...(side ? { side } : {})}
        data-banner
        inert={!safe}
        className={className}
      >
        <ShieldAlertIcon />
        <AlertDescription className="flex flex-wrap items-center gap-x-3">
          {S.rescue.marker}
          <Button variant="outline" size="xs" onClick={() => setSafeMode(false)}>
            {S.rescue.leave}
          </Button>
        </AlertDescription>
      </AlertBanner>
    </div>
  );
}

/** A page outside the shell, over the notice: the page fills what the notice leaves of the window. */
export function SafeModeFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-dvh w-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      <SafeModeNotice side="bottom" />
    </div>
  );
}
