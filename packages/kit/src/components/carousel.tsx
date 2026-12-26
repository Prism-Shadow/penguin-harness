"use client"

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import * as React from "react"
import { timingOf } from "../lib/presence"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"
import useEmblaCarousel, {
  type UseEmblaCarouselType,
} from "embla-carousel-react"

import { Button } from "./button"

type CarouselApi = UseEmblaCarouselType[1]
type UseCarouselParameters = Parameters<typeof useEmblaCarousel>
type CarouselOptions = UseCarouselParameters[0]
type CarouselPlugin = UseCarouselParameters[1]

type CarouselProps = {
  opts?: CarouselOptions
  plugins?: CarouselPlugin
  orientation?: "horizontal" | "vertical"
  setApi?: (api: CarouselApi) => void
}

type CarouselContextProps = {
  carouselRef: ReturnType<typeof useEmblaCarousel>[0]
  api: ReturnType<typeof useEmblaCarousel>[1]
  scrollPrev: () => void
  scrollNext: () => void
  canScrollPrev: boolean
  canScrollNext: boolean
  /** The slide elements, in order, as Embla sees them; names each slide "N of M". */
  slides: HTMLElement[]
} & CarouselProps

const CarouselContext = React.createContext<CarouselContextProps | null>(null)

function useCarousel() {
  const context = React.useContext(CarouselContext)

  if (!context) {
    throw new Error("useCarousel must be used within a <Carousel />")
  }

  return context
}

function Carousel({
  orientation = "horizontal",
  opts,
  setApi,
  plugins,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & CarouselProps) {
  const t = useKitStrings()
  const [carouselRef, api] = useEmblaCarousel(
    {
      ...opts,
      axis: orientation === "horizontal" ? "x" : "y",
    },
    plugins
  )
  const [canScrollPrev, setCanScrollPrev] = React.useState(false)
  const [canScrollNext, setCanScrollNext] = React.useState(false)
  const [slides, setSlides] = React.useState<HTMLElement[]>([])

  const onSelect = React.useCallback((api: CarouselApi) => {
    if (!api) return
    setCanScrollPrev(api.canScrollPrev())
    setCanScrollNext(api.canScrollNext())
  }, [])

  // The buttons and arrow keys move a slide on spatial.default (DESIGN.md §Motion): Embla jumps
  // to the new slide and the track glides from where it was with a transform. Embla's own tween
  // takes over a second to settle; a drag still hands its speed to Embla.
  const glide = React.useCallback(
    (move: (jump: boolean) => void) => {
      if (!api) return
      const track = api.containerNode()
      const offset = () => {
        const m = new DOMMatrixReadOnly(getComputedStyle(track).transform)
        return orientation === "horizontal" ? m.m41 : m.m42
      }
      // A glide still running counts from where the track is drawn now.
      const drawn = getComputedStyle(track).translate.split(" ").map((v) => parseFloat(v) || 0)
      const from = offset() + ((orientation === "horizontal" ? drawn[0] : drawn[1]) ?? 0)
      for (const a of track.getAnimations()) a.cancel()
      move(true)
      const delta = from - offset()
      if (!delta || typeof track.animate !== "function") return
      if (track.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches) return
      const timing = timingOf(track, "spatial-default")
      if (!timing.duration) return
      const start = orientation === "horizontal" ? `${delta}px 0` : `0 ${delta}px`
      track.animate({ translate: [start, "0 0"] }, timing)
    },
    [api, orientation]
  )

  const scrollPrev = React.useCallback(() => {
    glide((jump) => api?.scrollPrev(jump))
  }, [api, glide])

  const scrollNext = React.useCallback(() => {
    glide((jump) => api?.scrollNext(jump))
  }, [api, glide])

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault()
        scrollPrev()
      } else if (event.key === "ArrowRight") {
        event.preventDefault()
        scrollNext()
      }
    },
    [scrollPrev, scrollNext]
  )

  // The api handed to `setApi` glides the same way, so a caller's own `scrollNext()` (an
  // autoplay, a row of dots) moves on the token too instead of Embla's second-long tween. A
  // jump (`scrollTo(i, true)`) stays a jump.
  React.useLayoutEffect(() => {
    if (!api) return
    const own = { scrollNext: api.scrollNext, scrollPrev: api.scrollPrev, scrollTo: api.scrollTo }
    api.scrollNext = (jump) => (jump ? own.scrollNext(true) : glide(() => own.scrollNext(true)))
    api.scrollPrev = (jump) => (jump ? own.scrollPrev(true) : glide(() => own.scrollPrev(true)))
    api.scrollTo = (i, jump) => (jump ? own.scrollTo(i, true) : glide(() => own.scrollTo(i, true)))
    return () => void Object.assign(api, own)
  }, [api, glide])

  React.useEffect(() => {
    if (!api || !setApi) return
    setApi(api)
  }, [api, setApi])

  React.useEffect(() => {
    if (!api) return
    const onSlides = (api: CarouselApi) => {
      if (api) setSlides(api.slideNodes())
    }
    onSelect(api)
    onSlides(api)
    api.on("reInit", onSelect)
    api.on("reInit", onSlides)
    api.on("select", onSelect)

    return () => {
      api?.off("select", onSelect)
      api?.off("reInit", onSelect)
      api?.off("reInit", onSlides)
    }
  }, [api, onSelect])

  return (
    <CarouselContext.Provider
      value={{
        carouselRef,
        api: api,
        opts,
        orientation:
          orientation || (opts?.axis === "y" ? "vertical" : "horizontal"),
        scrollPrev,
        scrollNext,
        canScrollPrev,
        canScrollNext,
        slides,
      }}
    >
      <div
        onKeyDownCapture={handleKeyDown}
        className={cn("relative", className)}
        role="region"
        aria-roledescription={t.carousel}
        // No default name: the generic word is already the roledescription, so a default name
        // would be read as "carousel, carousel" and two carousels would share it. Pass aria-label
        // (or aria-labelledby) to say what the carousel shows.
        data-slot="carousel"
        {...props}
      >
        {children}
      </div>
    </CarouselContext.Provider>
  )
}

function CarouselContent({ className, ...props }: React.ComponentProps<"div">) {
  const { carouselRef, orientation } = useCarousel()

  return (
    <div
      ref={carouselRef}
      className="overflow-hidden"
      data-slot="carousel-content"
    >
      <div
        className={cn(
          "flex",
          orientation === "horizontal" ? "-ml-4" : "-mt-4 flex-col",
          className
        )}
        {...props}
      />
    </div>
  )
}

function CarouselItem({ className, ref, ...props }: React.ComponentProps<"div">) {
  const { orientation, slides } = useCarousel()
  const t = useKitStrings()
  const [node, setNode] = React.useState<HTMLDivElement | null>(null)
  const setRef = React.useCallback(
    (el: HTMLDivElement | null) => {
      setNode(el)
      if (typeof ref === "function") ref(el)
      else if (ref) ref.current = el
    },
    [ref]
  )
  // Each slide is named by its position ("2 of 5"), as the APG carousel pattern asks; a caller's
  // aria-label or aria-labelledby wins.
  const index = node ? slides.indexOf(node) : -1
  const label =
    index >= 0 && !props["aria-labelledby"]
      ? t.slideLabel.replace("{index}", String(index + 1)).replace("{count}", String(slides.length))
      : undefined

  return (
    <div
      ref={setRef}
      role="group"
      aria-roledescription={t.slide}
      aria-label={label}
      data-slot="carousel-item"
      className={cn(
        "min-w-0 shrink-0 grow-0 basis-full",
        orientation === "horizontal" ? "pl-4" : "pt-4",
        className
      )}
      {...props}
    />
  )
}

function CarouselPrevious({
  className,
  variant = "outline",
  size = "icon-sm",
  ...props
}: React.ComponentProps<typeof Button>) {
  const { orientation, scrollPrev, canScrollPrev } = useCarousel()
  const t = useKitStrings()

  return (
    <Button
      data-slot="carousel-previous"
      variant={variant}
      size={size}
      className={cn(
        "pk-carousel-previous absolute touch-manipulation",
        orientation === "horizontal"
          ? "inset-y-0 -left-12 my-auto"
          : "-top-12 left-1/2 -translate-x-1/2 rotate-90",
        className
      )}
      disabled={!canScrollPrev}
      onClick={scrollPrev}
      {...props}
    >
      <ChevronLeftIcon className="pk-rtl-flip" />
      <span className="sr-only">{t.previousSlide}</span>
    </Button>
  )
}

function CarouselNext({
  className,
  variant = "outline",
  size = "icon-sm",
  ...props
}: React.ComponentProps<typeof Button>) {
  const { orientation, scrollNext, canScrollNext } = useCarousel()
  const t = useKitStrings()

  return (
    <Button
      data-slot="carousel-next"
      variant={variant}
      size={size}
      className={cn(
        "pk-carousel-next absolute touch-manipulation",
        orientation === "horizontal"
          ? "inset-y-0 -right-12 my-auto"
          : "-bottom-12 left-1/2 -translate-x-1/2 rotate-90",
        className
      )}
      disabled={!canScrollNext}
      onClick={scrollNext}
      {...props}
    >
      <ChevronRightIcon className="pk-rtl-flip" />
      <span className="sr-only">{t.nextSlide}</span>
    </Button>
  )
}

export {
  type CarouselApi,
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselPrevious,
  CarouselNext,
  useCarousel,
}
