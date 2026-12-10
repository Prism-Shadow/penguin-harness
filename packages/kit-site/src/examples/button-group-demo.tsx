"use client"

import * as React from "react"
import {
  ArchiveIcon,
  ArrowLeftIcon,
  CopyIcon,
  CpuIcon,
  GitBranchIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PinIcon,
  Trash2Icon,
} from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"
import { ButtonGroup } from "@prismshadow/penguin-kit"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

export default function ButtonGroupDemo() {
  const [machine, setMachine] = React.useState(machines.buildBox.name)

  return (
    <ButtonGroup>
      <ButtonGroup className="hidden sm:flex">
        <Button variant="outline" size="icon" aria-label="Back to sessions">
          <ArrowLeftIcon />
        </Button>
      </ButtonGroup>
      <ButtonGroup>
        <Button variant="outline">Rewind</Button>
        <Button variant="outline">Branch</Button>
      </ButtonGroup>
      <ButtonGroup>
        <Button variant="outline">Share</Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="icon" aria-label="More actions" />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuGroup>
              <DropdownMenuItem>
                <PencilIcon />
                Rename
              </DropdownMenuItem>
              <DropdownMenuItem>
                <PinIcon />
                Pin
              </DropdownMenuItem>
              <DropdownMenuItem>
                <CopyIcon />
                Copy link
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem>
                <GitBranchIcon />
                Branch from here
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <CpuIcon />
                  Move to machine
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuRadioGroup
                    value={machine}
                    onValueChange={setMachine}
                  >
                    <DropdownMenuRadioItem value="local">
                      This Mac
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value={machines.buildBox.name}>
                      {machines.buildBox.name}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value={machines.gpuRunner.name} disabled>
                      {machines.gpuRunner.name}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem>
                <ArchiveIcon />
                Archive
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem variant="destructive">
                <Trash2Icon />
                Delete session
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </ButtonGroup>
    </ButtonGroup>
  )
}
