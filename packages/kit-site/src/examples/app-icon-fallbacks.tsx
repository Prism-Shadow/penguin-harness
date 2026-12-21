import { AppIcon } from "@prismshadow/penguin-kit"
import { CalendarDaysIcon, ReceiptIcon } from "lucide-react"

/** What an app we don't draw wears, in order: its picture, its mark on a tile, the default icon. */
export function AppIconFallbacks() {
  return (
    <div className="flex flex-wrap items-start justify-center gap-6">
      <figure className="flex w-20 flex-col items-center gap-2">
        <AppIcon plugin="@penguinharness/goal" size={48} />
        <figcaption className="text-muted-foreground text-xs">Our plugin</figcaption>
      </figure>
      <figure className="flex w-20 flex-col items-center gap-2">
        <AppIcon app="expense-log" mark={ReceiptIcon} hue="green" size={48} />
        <figcaption className="text-muted-foreground text-xs">A mark</figcaption>
      </figure>
      <figure className="flex w-20 flex-col items-center gap-2">
        <AppIcon app="release-calendar" mark={CalendarDaysIcon} hue="red" size={48} />
        <figcaption className="text-muted-foreground text-xs">A mark</figcaption>
      </figure>
      <figure className="flex w-20 flex-col items-center gap-2">
        <AppIcon app="wb_invoices" size={48} />
        <figcaption className="text-muted-foreground text-xs">No icon</figcaption>
      </figure>
    </div>
  )
}
