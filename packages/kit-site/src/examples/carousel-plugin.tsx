"use client"

import * as React from "react"

import {
  Card,
  CardContent,
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@prismshadow/penguin-kit"

const machines = [
  { name: "build-01", detail: "3 sessions running" },
  { name: "build-02", detail: "Idle" },
  { name: "gpu-west", detail: "1 session running" },
  { name: "laptop", detail: "Offline since 09:12" },
  { name: "staging", detail: "2 approvals waiting" },
]

/** Advances every `delay` ms, pauses while hovered and stops for good once the reader takes over. */
function useAutoplay(api: CarouselApi | undefined, delay = 2000) {
  const [paused, setPaused] = React.useState(false)
  const [stopped, setStopped] = React.useState(false)

  React.useEffect(() => {
    if (!api) return
    const stop = () => setStopped(true)
    api.on("pointerDown", stop)
    return () => {
      api.off("pointerDown", stop)
    }
  }, [api])

  React.useEffect(() => {
    if (!api || paused || stopped) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const interval = setInterval(() => {
      if (api.canScrollNext()) api.scrollNext()
      else api.scrollTo(0)
    }, delay)
    return () => clearInterval(interval)
  }, [api, paused, stopped, delay])

  return {
    onMouseEnter: () => setPaused(true),
    onMouseLeave: () => setPaused(false),
    onFocusCapture: () => setPaused(true),
    onBlurCapture: () => setPaused(false),
  }
}

export default function CarouselPlugin() {
  const [api, setApi] = React.useState<CarouselApi>()
  const handlers = useAutoplay(api)

  return (
    <Carousel
      aria-label="Autoplaying slides"
      setApi={setApi}
      opts={{ loop: true }}
      className="w-full max-w-[10rem] sm:max-w-xs"
      {...handlers}
    >
      <CarouselContent>
        {machines.map((machine) => (
          <CarouselItem key={machine.name}>
            <div className="p-1">
              <Card>
                <CardContent className="flex aspect-square flex-col items-center justify-center gap-1 p-6 text-center">
                  <span className="font-mono text-lg font-semibold sm:text-2xl">
                    {machine.name}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {machine.detail}
                  </span>
                </CardContent>
              </Card>
            </div>
          </CarouselItem>
        ))}
      </CarouselContent>
      <CarouselPrevious />
      <CarouselNext />
    </Carousel>
  )
}
