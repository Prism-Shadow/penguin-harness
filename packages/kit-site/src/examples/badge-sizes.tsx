"use client"

import * as React from "react"
import { XIcon } from "lucide-react"

import { Badge, Button } from "@prismshadow/penguin-kit"

export function BadgeSizes() {
  const [filters, setFilters] = React.useState(["Failed", "This week"])
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="secondary" size="sm">
        Small
      </Badge>
      <Badge variant="secondary">Default</Badge>
      <Badge variant="secondary" size="lg">
        Large
      </Badge>
      <Badge shape="circle">25</Badge>
      {filters.map((filter) => (
        <Badge key={filter} variant="outline" size="lg">
          {filter}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${filter}`}
            onClick={() => setFilters((all) => all.filter((one) => one !== filter))}
          >
            <XIcon />
          </Button>
        </Badge>
      ))}
    </div>
  )
}
