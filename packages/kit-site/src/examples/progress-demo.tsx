"use client"

import * as React from "react"

import { Progress } from "@prismshadow/penguin-kit"

import { updateDownloadPercent, versions } from "../blocks/demo-data"

export default function ProgressDemo() {
  const [progress, setProgress] = React.useState(0)

  React.useEffect(() => {
    const timer = setTimeout(() => setProgress(updateDownloadPercent), 500)
    return () => clearTimeout(timer)
  }, [])

  return <Progress value={progress} aria-label={`Downloading ${versions.update}`} className="w-full max-w-sm" />
}
