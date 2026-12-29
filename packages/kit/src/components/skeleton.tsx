import { cn } from "../lib/utils"

/**
 * Holds the place of what is loading. With children it is as large as they are, at any width and text
 * size, and shows none of them: put the part that comes in it, filled with a sample.
 */
function Skeleton({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("pk-skeleton animate-pulse", className)}
      {...props}
    >
      {children != null && (
        <div inert aria-hidden className="invisible">
          {children}
        </div>
      )}
    </div>
  )
}

export { Skeleton }
