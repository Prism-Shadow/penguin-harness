"use client"

import { GitBranchIcon, RotateCcwIcon } from "lucide-react"
import { toast } from "@prismshadow/penguin-kit"

import { Marker, MarkerContent, MarkerIcon } from "@prismshadow/penguin-kit"

export function MarkerLinkButtonDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Marker render={<a href="#links-and-buttons" />}>
        <MarkerIcon>
          <GitBranchIcon />
        </MarkerIcon>
        <MarkerContent>View the pull request</MarkerContent>
      </Marker>
      <Marker
        render={
          <button
            type="button"
            className="transition-colors hover:text-foreground"
            onClick={() => toast("Change reverted", { action: { label: "Undo", onClick: () => toast("Change restored") } })}
          />
        }
      >
        <MarkerIcon>
          <RotateCcwIcon />
        </MarkerIcon>
        <MarkerContent>Revert this change</MarkerContent>
      </Marker>
    </div>
  )
}
