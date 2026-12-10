"use client"

import { Button } from "@prismshadow/penguin-kit"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@prismshadow/penguin-kit"

import { projects } from "../blocks/demo-data"

export function DropdownMenuBasic() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        Project
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuGroup>
          <DropdownMenuLabel>{projects[0]}</DropdownMenuLabel>
          <DropdownMenuItem>Sessions</DropdownMenuItem>
          <DropdownMenuItem>Machines</DropdownMenuItem>
          <DropdownMenuItem>Settings</DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem>Docs</DropdownMenuItem>
        <DropdownMenuItem>Support</DropdownMenuItem>
        <DropdownMenuItem disabled>API keys</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
