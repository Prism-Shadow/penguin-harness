"use client"

import {
  ArchiveIcon,
  BellOffIcon,
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  PinIcon,
  ShareIcon,
  TrashIcon,
} from "lucide-react"

import {
  Button,
  ButtonGroup,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@prismshadow/penguin-kit"

export default function ButtonGroupDropdown() {
  return (
    <ButtonGroup>
      <Button variant="outline">Open PR</Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="outline" className="pl-2!" aria-label="More options" />
          }
        >
          <ChevronDownIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuGroup>
            <DropdownMenuItem>
              <CopyIcon />
              Copy the diff
            </DropdownMenuItem>
            <DropdownMenuItem>
              <DownloadIcon />
              Download a patch
            </DropdownMenuItem>
            <DropdownMenuItem>
              <ShareIcon />
              Share chat
            </DropdownMenuItem>
            <DropdownMenuItem>
              <PinIcon />
              Pin chat
            </DropdownMenuItem>
            <DropdownMenuItem>
              <BellOffIcon />
              Mute notifications
            </DropdownMenuItem>
            <DropdownMenuItem>
              <ArchiveIcon />
              Archive chat
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem variant="destructive">
              <TrashIcon />
              Delete chat
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  )
}
