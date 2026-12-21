"use client"

import { AppIcon } from "@prismshadow/penguin-kit"
import { BoxIcon, NotebookIcon, SparklesIcon } from "lucide-react"

/** The same three apps, drawn for their names or for “an app”. */
const apps = [
  { name: "Expense log", icon: NotebookIcon, hue: "green" },
  { name: "Release calendar", icon: SparklesIcon, hue: "red" },
  { name: "Citation check", icon: BoxIcon, hue: "purple" },
] as const

export function DesignAppIconDont() {
  return (
    <div className="flex flex-wrap items-start justify-center gap-4">
      {apps.map((app) => (
        <div key={app.name} className="flex w-20 flex-col items-center gap-1.5 text-center">
          <AppIcon mark={app.icon} hue={app.hue} size={48} />
          <span className="text-xs leading-snug">{app.name}</span>
        </div>
      ))}
    </div>
  )
}
