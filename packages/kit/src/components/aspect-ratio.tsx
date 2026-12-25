import { cn } from "../lib/utils"

function AspectRatio({
  ratio,
  framed = false,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  ratio: number
  /** A line and a quiet ground around the media, which it clips: for a preview that may be as white as the page. */
  framed?: boolean
}) {
  return (
    <div
      data-slot="aspect-ratio"
      style={
        {
          "--ratio": ratio,
        } as React.CSSProperties
      }
      className={cn("relative aspect-(--ratio)", framed && "overflow-hidden rounded-lg border bg-muted", className)}
      {...props}
    />
  )
}

export { AspectRatio }
