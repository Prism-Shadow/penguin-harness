import { cn } from "../lib/utils"
import { part } from "../lib/part"

const Kbd = part("kbd", "pk-kbd", "pointer-events-none inline-flex items-center justify-center select-none")

function KbdGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <kbd
      data-slot="kbd-group"
      className={cn("pk-kbd-group inline-flex items-center", className)}
      {...props}
    />
  )
}

export { Kbd, KbdGroup }
