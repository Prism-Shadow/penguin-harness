import * as React from "react"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, useReorder } from "@prismshadow/penguin-kit"

/** Drag a conversation: the others make room, and letting go puts it there. */
export function SortableListRows() {
  const [chats, setChats] = React.useState([
    "Fix the login redirect",
    "Weekly cost report",
    "Rename the plugin folder",
    "Draft the release notes",
  ])
  const reorder = useReorder({
    itemAt: (target) => target.closest("li"),
    pictureOf: (item) => item.querySelector("button"),
    among: (item) => item.parentElement!.querySelectorAll<HTMLElement>("li"),
    onReorder: ({ item, beside, after }) => {
      const [moved, next] = [item.textContent!, beside.textContent!]
      setChats((now) => {
        const others = now.filter((chat) => chat !== moved)
        others.splice(others.indexOf(next) + (after ? 1 : 0), 0, moved)
        return others
      })
    },
  })
  return (
    <SidebarProvider className="min-h-0 w-full max-w-xs">
      <SidebarMenu aria-label="Chats" {...reorder.props}>
        {chats.map((chat) => (
          <SidebarMenuItem key={chat}>
            <SidebarMenuButton>
              <span>{chat}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarProvider>
  )
}
