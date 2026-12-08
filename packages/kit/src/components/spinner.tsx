import { Loader2Icon } from "lucide-react"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"


function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  const t = useKitStrings()
  return (
    <Loader2Icon data-slot="spinner" role="status" aria-label={t.loading} className={cn("size-4 animate-spin", className)} {...props} />
  )
}

export { Spinner }
