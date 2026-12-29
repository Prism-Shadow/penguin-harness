/**
 * The ground of an app that fills the window, outside the app's shell: the theme's canvas. It shows
 * through a page that paints no background of its own. A window of its own (`isolate`): its layers
 * order only among themselves, under the palette and every other overlay in the portal root.
 */
import type { ReactNode } from "react";
import { cn } from "@prismshadow/penguin-kit";

export function FullPage({
  className,
  children,
}: {
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "style-penguin relative isolate h-full w-full bg-background pt-(--window-band-height,0px)",
        className,
      )}
    >
      {children}
    </div>
  );
}
