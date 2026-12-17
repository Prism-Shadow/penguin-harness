"use client"

import * as React from "react"
import { encode } from "uqr"
import { useSwapAnimation } from "../lib/presence"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

/**
 * A QR code for a link or a pairing token. Dark modules on white with a quiet zone, in both colour
 * modes: an inverted code fails on many scanners. Children sit on top: a `QRCodeIcon` in the
 * centre, or a `QRCodeOverlay` that covers the code (expired, loading).
 */
function QRCode({
  className,
  value,
  level,
  children,
  "aria-label": ariaLabel,
  ref,
  ...props
}: React.ComponentProps<"div"> & {
  /** The text to encode, usually a URL. */
  value: string
  /** Error correction: how much of the code can be covered or damaged. `H` when a `QRCodeIcon` covers the centre. */
  level?: "L" | "M" | "Q" | "H"
}) {
  const t = useKitStrings()
  const hasIcon = React.Children.toArray(children).some(
    (child) => React.isValidElement(child) && child.type === QRCodeIcon
  )
  // Which overlay shows, by its place among the children (expired, loading, none).
  const overlayKey = React.Children.toArray(children)
    .filter((child) => React.isValidElement(child) && child.type === QRCodeOverlay)
    .map((child) => (child as React.ReactElement).key)
    .join()
  // An overlay coming, going or giving way to another (expired, refreshing, refreshed) fades the
  // code in its new state.
  const root = React.useRef<HTMLDivElement>(null)
  useSwapAnimation(root, overlayKey)
  const composedRef = useComposedRefs(root, ref)
  const ecc = level ?? (hasIcon ? "H" : "M")
  const path = React.useMemo(() => {
    const { data } = encode(value, { ecc, border: 0 })
    let d = ""
    data.forEach((row, y) => {
      let x = 0
      while (x < row.length) {
        if (!row[x]) {
          x++
          continue
        }
        let end = x
        while (end < row.length && row[end]) end++
        d += `M${x} ${y}h${end - x}v1h${x - end}z`
        x = end
      }
    })
    return { d, size: data.length }
  }, [value, ecc])

  return (
    <div
      ref={composedRef}
      data-slot="qr-code"
      className={cn("pk-qr-code relative inline-grid size-40 shrink-0 place-items-center overflow-hidden", className)}
      {...props}
    >
      <svg
        data-slot="qr-code-svg"
        role="img"
        aria-label={ariaLabel ?? t.qrCode}
        viewBox={`0 0 ${path.size} ${path.size}`}
        shapeRendering="crispEdges"
        className="pk-qr-code-svg col-start-1 row-start-1 size-full"
      >
        <path d={path.d} fill="currentColor" />
      </svg>
      {children}
    </div>
  )
}

/** A logo in the centre of the code. Keep it under a fifth of the code's width. */
function QRCodeIcon({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="qr-code-icon"
      className={cn(
        "pk-qr-code-icon col-start-1 row-start-1 flex items-center justify-center [&_svg:not([class*='size-'])]:size-5",
        className
      )}
      {...props}
    />
  )
}

/** Covers the code with a message and an action: expired, scanned, loading. */
/** Covers the code. With no children it says the code expired (`qrCodeExpired`, en and zh). */
function QRCodeOverlay({ className, children, ...props }: React.ComponentProps<"div">) {
  const t = useKitStrings()
  return (
    <div
      data-slot="qr-code-overlay"
      className={cn(
        "pk-qr-code-overlay absolute inset-0 flex flex-col items-center justify-center text-center",
        className
      )}
      {...props}
    >
      {children ?? <p>{t.qrCodeExpired}</p>}
    </div>
  )
}

export { QRCode, QRCodeIcon, QRCodeOverlay }
