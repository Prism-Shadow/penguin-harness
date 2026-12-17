/**
 * Windows that share one area of the page, shown one at a time: the App Center's grid and each
 * running app's window, siblings in a `WindowStack`.
 *
 * A window is its own stacking context (`isolate`), so the layers inside it order only among
 * themselves and never paint over the window beside it. A window that is not shown stays mounted
 * and laid out at the area's size, so nothing in it reflows, reloads or loses its scroll, but it is
 * neither painted nor reachable: `invisible` takes it off the screen and out of hit testing, and
 * `inert` takes it out of the focus order and the accessibility tree. What it holds learns that it
 * is off screen through `useWindowShown`, for what a hidden ancestor does not stop on its own (a
 * picker an iframe asks for while its window is behind another).
 */
import { createContext, useContext, type ComponentProps } from "react";
import { cn } from "@prismshadow/penguin-kit";

const WindowShownContext = createContext(true);

/** Whether the window this renders in is on screen; true outside any window. */
export function useWindowShown(): boolean {
  return useContext(WindowShownContext);
}

/** The area the windows share: each window covers it whole. */
export function WindowStack({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cn("relative min-h-0 flex-1", className)} />;
}

export function AppWindow({
  shown,
  className,
  children,
  ...props
}: ComponentProps<"div"> & {
  /** On screen; a window that is not stays mounted, unpainted and inert. */
  shown: boolean;
}) {
  return (
    <WindowShownContext.Provider value={shown}>
      <div
        {...props}
        data-window=""
        data-shown={shown}
        inert={!shown}
        className={cn("absolute inset-0 isolate flex flex-col", !shown && "invisible", className)}
      >
        {children}
      </div>
    </WindowShownContext.Provider>
  );
}
