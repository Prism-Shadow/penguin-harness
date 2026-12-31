/**
 * Windows that share one area of the page, one shown at a time: the App Center's grid and each
 * running app's. One that is not shown stays mounted and laid out, so nothing in it reloads or loses
 * its scroll, but `invisible` and `inert` take it off the screen and out of reach.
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
