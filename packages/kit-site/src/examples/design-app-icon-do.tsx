"use client"

import { EntityIcon } from "@prismshadow/penguin-kit"

/** Three apps, each drawn for what it does. */
const apps = [
  { name: "Expense log", icon: "receipt", tone: "green" },
  { name: "Release calendar", icon: "calendar-days", tone: "red" },
  { name: "Citation check", icon: "quote", tone: "violet" },
] as const

export function DesignAppIconDo() {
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
