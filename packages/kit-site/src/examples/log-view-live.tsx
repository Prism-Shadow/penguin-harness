"use client"

import * as React from "react"
import { Badge, LogView, LogViewContent, LogViewHeader, LogViewTitle, Spinner } from "@prismshadow/penguin-kit"

import { deployPreview } from "../blocks/demo-data"

const steps = [
  "Resolving packages",
  `Fetching ${deployPreview.packages} packages`,
  "Linking dependencies",
  "Building @prismshadow/penguin-kit",
  "Building @prismshadow/penguin-kit-site",
  "Writing dist/index.html",
  `Uploading ${deployPreview.files} files`,
  `Done in ${deployPreview.seconds}s`,
]

export function LogViewLive() {
  const [count, setCount] = React.useState(1)
  React.useEffect(() => {
    const timer = setInterval(() => setCount((c) => (c >= steps.length ? 1 : c + 1)), 900)
    return () => clearInterval(timer)
  }, [])
  const running = count < steps.length
  return (
    <LogView className="w-full max-w-md">
      <LogViewHeader>
        <LogViewTitle>Deploy preview</LogViewTitle>
        <Badge variant={running ? "secondary" : "success"} className="ms-auto">
          {running && <Spinner />}
          {running ? "Running" : "Done"}
        </Badge>
      </LogViewHeader>
      <LogViewContent lines={steps.slice(0, count)} highlightLast={running} className="h-40" />
    </LogView>
  )
}
