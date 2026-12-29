/**
 * The conversations, drawn with the kit, inside the sidebar that is still penguin-ui's. The kit's
 * rows ask a `SidebarProvider` whether the sidebar is folded (this one never is: folded, the old
 * rail stands in its place), and the list looks for the kit's name on the box it scrolls in. The
 * sidebar on the kit brings both, and this file goes.
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { SidebarProvider, cn } from "@prismshadow/penguin-kit";

export function SidebarListBeside({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = root.current?.closest<HTMLElement>('[data-find-region="sessions"]');
    scroller?.setAttribute("data-slot", "sidebar-content");
    scroller?.setAttribute("data-sidebar", "content");
  }, []);
  return (
    <SidebarProvider
      ref={root}
      open
      keyboardShortcut={false}
      // `--sidebar-row`: a row's height, which the kit's own box to scroll in would name.
      className="style-penguin block min-h-0 min-w-0 flex-1 bg-transparent text-sidebar-foreground [--sidebar-row:--spacing(6.5)] pointer-coarse:[--sidebar-row:--spacing(10)]"
    >
      {children}
    </SidebarProvider>
  );
}

/** Any other part of the sidebar on the kit, in a slot of penguin-ui's column. */
export function SidebarPartBeside({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <SidebarProvider
      open
      keyboardShortcut={false}
      className={cn(
        "style-penguin block min-h-0 min-w-0 flex-1 bg-transparent text-sidebar-foreground",
        "[--sidebar-row:--spacing(6.5)] pointer-coarse:[--sidebar-row:--spacing(10)]",
        className,
      )}
    >
      {children}
    </SidebarProvider>
  );
}
