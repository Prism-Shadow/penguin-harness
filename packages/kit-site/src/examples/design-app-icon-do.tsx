"use client"

import { AppIcon } from "@prismshadow/penguin-kit"
import { CalendarDaysIcon, QuoteIcon, ReceiptIcon } from "lucide-react"

/** Three apps, each drawn for what it does. */
const apps = [
  { name: "Expense log", icon: ReceiptIcon, hue: "green" },
  { name: "Release calendar", icon: CalendarDaysIcon, hue: "red" },
  { name: "Citation check", icon: QuoteIcon, hue: "purple" },
] as const

export function DesignAppIconDo() {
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
