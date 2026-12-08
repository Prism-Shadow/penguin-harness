"use client"

import * as React from "react"

import { Progress } from "@prismshadow/penguin-kit"

export default function ProgressDemo() {
  const [progress, setProgress] = React.useState(13)

  React.useEffect(() => {
    const timer = setTimeout(() => setProgress(66), 500)
    return () => clearTimeout(timer)
  }, [])

  return <Progress value={progress} aria-label="Upload progress" className="w-[60%]" />
}
