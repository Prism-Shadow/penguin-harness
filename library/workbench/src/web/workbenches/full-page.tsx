/**
 * The ground of an app that fills the window, outside the app's shell: the theme's canvas, with
 * the reader's wallpaper on it as the shell draws it. It shows through a page that paints no
 * background of its own. A window of its own (`isolate`): its layers order only among themselves,
 * under the palette and every other overlay in the portal root.
 */
import type { ReactNode } from "react";
import { cn } from "@prismshadow/penguin-kit";
import { useWallpaper } from "@prismshadow/penguin-web/internal";

export function FullPage({
  className,
  children,
}: {
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const wallpaper = useWallpaper();
  return (
    <div
      data-wallpaper-surface="canvas"
      className={cn(
        "relative isolate h-full w-full bg-background pt-(--window-band-height,0px)",
        className,
      )}
    >
      {wallpaper !== null && (
        <div
          aria-hidden="true"
          data-wallpaper-layer
          className="pointer-events-none absolute inset-0 z-(--layer-behind)"
          style={wallpaper}
        />
      )}
      {children}
    </div>
  );
}
