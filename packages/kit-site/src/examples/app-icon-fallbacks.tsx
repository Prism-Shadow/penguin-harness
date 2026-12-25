import { AppIcon } from "@prismshadow/penguin-kit"
import { CalendarDaysIcon, ReceiptIcon } from "lucide-react"

/** What an app we don't draw wears, in order: its picture, its mark on a tile, the default icon. */
const icons = [
  { caption: "Our plugin", icon: <AppIcon plugin="@penguinharness/goal" size={48} /> },
  { caption: "A mark", icon: <AppIcon app="expense-log" mark={ReceiptIcon} hue="green" size={48} /> },
  { caption: "A mark", icon: <AppIcon app="release-calendar" mark={CalendarDaysIcon} hue="red" size={48} /> },
  { caption: "No icon", icon: <AppIcon app="wb_invoices" size={48} /> },
]

export function AppIconFallbacks() {
  return (
    <div className="flex flex-wrap items-start justify-center gap-6">
      {icons.map(({ caption, icon }, i) => (
        <figure key={i} className="flex w-20 flex-col items-center gap-2">
          {icon}
          <figcaption className="text-muted-foreground text-xs">{caption}</figcaption>
        </figure>
      ))}
    </div>
  )
}
