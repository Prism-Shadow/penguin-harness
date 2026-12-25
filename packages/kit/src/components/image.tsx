"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { cva, type VariantProps } from "class-variance-authority"
import { ImageOffIcon, XIcon } from "lucide-react"
import { popupOfPage, portalOfPage, staysWithPage } from "../lib/page-overlays"
import { useReturnFocus } from "../lib/return-focus"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { Button } from "./button"
import { useKitStrings } from "./kit-provider"

type LoadState = "loading" | "loaded" | "error"

const imageVariants = cva("pk-image relative overflow-hidden", {
  variants: {
    variant: {
      default: "pk-image-variant-default",
      outline: "pk-image-variant-outline",
      ghost: "pk-image-variant-ghost",
    },
  },
  defaultVariants: { variant: "default" },
})

/**
 * A picture in a frame that holds its place while it loads (a quiet pulse) and says so when it
 * fails, instead of a broken-image icon. Size the frame with `className` (`aspect-video w-full`,
 * `size-24`); the picture covers it, or with `fit="contain"` shows whole inside it. `alt` is required:
 * pass `alt=""` for a picture that only decorates.
 */
function Image({
  className,
  variant = "default",
  fit = "cover",
  src,
  alt,
  onLoad,
  onError,
  style,
  ...props
}: Omit<React.ComponentProps<"img">, "alt"> &
  VariantProps<typeof imageVariants> & {
    alt: string
    /** `cover` fills the frame and cuts the edges; `contain` shows the whole picture. */
    fit?: "cover" | "contain"
  }) {
  const t = useKitStrings()
  const [state, setState] = React.useState<LoadState>("loading")
  const ref = React.useRef<HTMLImageElement>(null)
  React.useLayoutEffect(() => {
    const img = ref.current
    // A cached image may finish before React attaches onLoad.
    if (img?.complete) setState(img.naturalWidth > 0 ? "loaded" : src ? "error" : "loading")
    else setState("loading")
  }, [src])
  return (
    <div
      data-slot="image"
      data-state={state}
      data-variant={variant}
      className={cn(imageVariants({ variant }), className)}
      style={style}
    >
      {state === "error" ? (
        <div data-slot="image-error" role="img" aria-label={alt || t.imageError} className="pk-image-error absolute inset-0 flex flex-col items-center justify-center">
          <ImageOffIcon aria-hidden="true" />
          <span className="pk-image-error-text">{t.imageError}</span>
        </div>
      ) : (
        <img
          ref={ref}
          src={src}
          alt={alt}
          decoding="async"
          onLoad={(event) => {
            setState("loaded")
            onLoad?.(event)
          }}
          onError={(event) => {
            setState("error")
            onError?.(event)
          }}
          className={cn("pk-image-img size-full", fit === "contain" && "object-contain")}
          {...props}
        />
      )}
    </div>
  )
}

/**
 * Pictures in a grid that adapts to how many there are: one fills it, two sit side by side, three
 * put the first beside the other two, four make a square, and more run in rows of three.
 */
function ImageGrid({ className, children, ...props }: React.ComponentProps<"div">) {
  const count = React.Children.toArray(children).filter(React.isValidElement).length
  return (
    <div
      data-slot="image-grid"
      data-count={count > 4 ? "many" : count}
      className={cn("pk-image-grid grid", className)}
      {...props}
    >
      {children}
    </div>
  )
}

const LightboxRoot = staysWithPage(DialogPrimitive.Root)
const LightboxPopup = popupOfPage(DialogPrimitive.Popup)
const PagePortal = portalOfPage(DialogPrimitive.Portal)

/** Opens a picture larger, over the page. A Base UI Dialog: it accepts `open` / `onOpenChange`. */
function ImageLightbox(props: DialogPrimitive.Root.Props) {
  return <LightboxRoot data-slot="image-lightbox" {...props} />
}

/**
 * What opens the lightbox: usually the thumbnail, as `render={<button />}` around an `Image`.
 * Without its own name it is called "View image".
 */
function ImageLightboxTrigger({ className, ...props }: DialogPrimitive.Trigger.Props) {
  const t = useKitStrings()
  return (
    <DialogPrimitive.Trigger
      data-slot="image-lightbox-trigger"
      aria-label={props["aria-label"] ?? (props["aria-labelledby"] ? undefined : t.viewImage)}
      className={cn("pk-image-lightbox-trigger", className)}
      {...props}
    />
  )
}

/**
 * The picture at full size on a dark scrim, fitted to the window. Click the picture to see it at
 * its natural size (it then scrolls), and again to fit it. Escape, the close button or a click on
 * the scrim closes it.
 */
function ImageLightboxContent({
  src,
  alt,
  className,
  children,
  ref,
  ...props
}: Omit<DialogPrimitive.Popup.Props, "children"> & {
  src: string
  alt: string
  /** A caption under the picture. */
  children?: React.ReactNode
}) {
  const t = useKitStrings()
  const [actual, setActual] = React.useState(false)
  const close = React.useRef<HTMLButtonElement>(null)
  const popupRef = React.useRef<HTMLDivElement>(null)
  // Enter on a picture just opened closes it again; the picture itself is one Tab away.
  const { initialFocus = close } = props
  const focus = useReturnFocus(popupRef, initialFocus)
  return (
    <PagePortal>
      {/* Asked for by name: opened from a dialog or a sheet, Base UI would leave it out. */}
      <DialogPrimitive.Backdrop
        forceRender
        data-slot="image-lightbox-overlay"
        className="pk-image-lightbox-overlay fixed inset-0 z-50"
      />
      <LightboxPopup
        data-slot="image-lightbox-content"
        aria-label={alt || t.viewImage}
        data-zoom={actual ? "actual" : "fit"}
        ref={useComposedRefs(ref, popupRef)}
        className={cn("pk-image-lightbox-content fixed inset-0 z-50 flex flex-col items-center justify-center outline-none", className)}
        {...focus}
        {...props}
        initialFocus={initialFocus}
      >
        {/* The scrim around the picture closes it: a layer under everything else in the popup. */}
        <DialogPrimitive.Close
          render={<div />}
          nativeButton={false}
          tabIndex={-1}
          aria-hidden="true"
          className="absolute inset-0"
        />
        <div className="pk-image-lightbox-stage relative flex min-h-0 w-full flex-1 overflow-auto">
          <img
            src={src}
            alt={alt}
            role="button"
            tabIndex={0}
            aria-label={alt ? `${alt}, ${t.actualSize}` : t.actualSize}
            aria-pressed={actual}
            onClick={() => setActual((v) => !v)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== " ") return
              event.preventDefault()
              setActual((v) => !v)
            }}
            className="pk-image-lightbox-img pointer-events-auto relative m-auto"
          />
        </div>
        {children ? <div data-slot="image-lightbox-caption" className="pk-image-lightbox-caption relative">{children}</div> : null}
        <DialogPrimitive.Close
          ref={close}
          data-slot="image-lightbox-close"
          render={<Button variant="secondary" size="icon-sm" className="pk-image-lightbox-close absolute" />}
        >
          <XIcon />
          <span className="sr-only">{t.close}</span>
        </DialogPrimitive.Close>
      </LightboxPopup>
    </PagePortal>
  )
}

export { Image, ImageGrid, ImageLightbox, ImageLightboxTrigger, ImageLightboxContent, imageVariants }
