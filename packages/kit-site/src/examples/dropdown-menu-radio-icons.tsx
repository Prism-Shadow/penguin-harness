"use client"

import * as React from "react"
import { FilePenIcon, ShieldOffIcon, ShieldQuestionIcon } from "lucide-react"

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@prismshadow/penguin-kit"

export function DropdownMenuRadioIcons() {
  const [mode, setMode] = React.useState("ask")

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        Permission mode
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Before a tool changes something</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={mode}
            onValueChange={setMode}
          >
            <DropdownMenuRadioItem value="ask">
              <ShieldQuestionIcon />
              Always ask
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="edits">
              <FilePenIcon />
              Allow edits
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="all">
              <ShieldOffIcon />
              Allow all
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
