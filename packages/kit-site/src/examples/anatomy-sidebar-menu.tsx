export function AnatomySidebarMenu() {
  return (
    <div className="flex w-full max-w-80 flex-col gap-2 rounded-xl border bg-background p-2 text-[11px] sm:text-xs">
      <code className="self-start px-1 font-mono text-foreground">SidebarMenu</code>
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex flex-col gap-1.5 rounded-lg border border-dashed p-1.5">
          {row === 0 && <code className="self-start px-1 font-mono text-muted-foreground">SidebarMenuItem</code>}
          <div className="flex items-center gap-1.5">
            <div className="flex h-8 min-w-0 flex-1 items-center rounded-md bg-muted/60 px-2">
              {row === 0 && <code className="truncate font-mono text-foreground">SidebarMenuButton</code>}
            </div>
            <div className="flex h-8 shrink-0 items-center rounded-md border bg-background px-2">
              {row === 0 ? <code className="font-mono text-foreground">SidebarMenuAction</code> : <span className="w-4" />}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
