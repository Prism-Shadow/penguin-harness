import { Loader2Icon } from "lucide-react"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"


function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  const t = useKitStrings()
  return (
    <Loader2Icon data-slot="spinner" role="status" aria-label={t.loading} className={cn("size-4 animate-spin", className)} {...props} />
  )
}

/**
 * Three dots that rise and fall in turn: the "still writing" mark of a chat reply before its first
 * words, or a quiet loading state inline with text. Like Spinner it is `role="status"`, named
 * "Loading" by `KitProvider` (pass `aria-label` to say what), and it follows the text color. The
 * dots are sized in `em`, so they scale with the font size around them. Under reduced motion the
 * dots hold still and the group breathes in opacity, as Spinner does.
 */
function LoadingDots({ className, ...props }: React.ComponentProps<"span">) {
  const t = useKitStrings()
  return (
    <span
      data-slot="loading-dots"
      role="status"
      aria-label={t.loading}
      className={cn("pk-loading-dots inline-flex items-center", className)}
      {...props}
    >
      {[0, 1, 2].map((i) => (
        <span key={i} aria-hidden className="pk-loading-dots-dot" />
      ))}
    </span>
  )
}

export { LoadingDots, Spinner }
