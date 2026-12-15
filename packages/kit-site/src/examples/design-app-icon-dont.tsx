"use client"

import { EntityIcon } from "@prismshadow/penguin-kit"

/** The same three apps, drawn for their names or for “an app”. */
const apps = [
  { name: "Expense log", icon: "notebook", tone: "green" },
  { name: "Release calendar", icon: "sparkles", tone: "red" },
  { name: "Citation check", icon: "box", tone: "violet" },
] as const

export function DesignAppIconDont() {
  return (
    <div className="flex flex-wrap items-start justify-center gap-4">
      {apps.map((app) => (
        <div key={app.name} className="flex w-20 flex-col items-center gap-1.5 text-center">
          <EntityIcon icon={app.icon} tone={app.tone} className="size-12" />
          <span className="text-xs leading-snug">{app.name}</span>
        </div>
      ))}
    </div>
  )
}
