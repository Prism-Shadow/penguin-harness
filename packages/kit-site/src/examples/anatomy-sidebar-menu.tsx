import { Card, CardContent, Item } from "@prismshadow/penguin-kit"

export function AnatomySidebarMenu() {
  return (
    <Card size="sm" className="w-full max-w-md">
      <CardContent className="flex flex-col gap-2 font-mono text-xs">
        <code className="px-1">SidebarMenu</code>
        {[0, 1, 2].map((row) => (
          <Item key={row} variant="outline" size="xs" className="flex-col items-stretch">
            {row === 0 && <code className="text-muted-foreground px-1">SidebarMenuItem</code>}
            <div className="flex flex-wrap items-center gap-1.5">
              <Item variant="muted" size="xs" className="min-h-9 min-w-0 flex-1">
                {row === 0 && <code className="min-w-0 truncate">SidebarMenuButton</code>}
              </Item>
              <Item variant="outline" size="xs" className="min-h-9 w-auto shrink-0">
                {row === 0 ? <code>SidebarMenuAction</code> : <span className="w-4" />}
              </Item>
            </div>
          </Item>
        ))}
      </CardContent>
    </Card>
  )
}
