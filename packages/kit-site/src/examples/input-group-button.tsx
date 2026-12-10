"use client"

import * as React from "react"
import { CheckIcon, CopyIcon, InfoIcon, StarIcon } from "lucide-react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

import { agentHostPort, machines, sessions, shareUrl } from "../blocks/demo-data"

const shareLink = shareUrl(sessions.uploadTest)

export default function InputGroupButtonExample() {
  const [copied, setCopied] = React.useState(false)
  const [pinned, setPinned] = React.useState(false)

  React.useEffect(() => {
    if (!copied) return
    const timeout = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timeout)
  }, [copied])

  return (
    <div className="grid w-full max-w-sm gap-6">
      <InputGroup>
        <InputGroupInput
          aria-label="Session link"
          defaultValue={shareLink}
          readOnly
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            aria-label={copied ? "Copied" : "Copy link"}
            title="Copy link"
            size="icon-xs"
            onClick={() => {
              void navigator.clipboard?.writeText(shareLink)
              setCopied(true)
            }}
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupAddon>
          <Popover>
            <PopoverTrigger
              render={
                <InputGroupButton
                  variant="secondary"
                  size="icon-xs"
                  aria-label="About this machine address"
                />
              }
            >
              <InfoIcon />
            </PopoverTrigger>
            <PopoverContent align="start" className="flex flex-col gap-1 text-sm">
              <p className="font-medium">This connection is not encrypted.</p>
              <p>Use an SSH tunnel before sending secrets to this machine.</p>
            </PopoverContent>
          </Popover>
        </InputGroupAddon>
        <InputGroupAddon className="pl-1.5 text-muted-foreground">
          http://
        </InputGroupAddon>
        <InputGroupInput
          id="input-machine-address"
          aria-label="Machine address"
          defaultValue={`${machines.buildBox.address}:${agentHostPort}`}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            onClick={() => setPinned(!pinned)}
            size="icon-xs"
            aria-label="Pin machine"
            aria-pressed={pinned}
          >
            <StarIcon
              data-pinned={pinned}
              className="data-[pinned=true]:fill-current"
            />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupInput
          aria-label="Search sessions"
          placeholder="Search sessions…"
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton variant="secondary">Search</InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}
