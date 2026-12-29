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
  cn,
} from "@prismshadow/penguin-kit"

import { machines as demoMachines } from "../blocks/demo-data"

// The three machines from the shared demo data; host names take the code face, This machine does not.
const machines = [
  { name: "This machine", host: false, detail: "Online · 2 chats" },
  { name: demoMachines.buildBox.name, host: true, detail: "Online · 2 chats" },
  { name: demoMachines.gpuRunner.name, host: true, detail: "Offline · last seen 2 days ago" },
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
    <div className="w-full max-w-md px-12">
      <Carousel
        aria-label="Autoplaying slides"
        setApi={setApi}
        opts={{ loop: true }}
        className="w-full"
        {...handlers}
      >
        <CarouselContent>
          {machines.map((machine) => (
            <CarouselItem key={machine.name}>
              <div className="p-1">
                <Card>
                  <CardContent className="flex aspect-square flex-col items-center justify-center gap-1 p-6 text-center">
                    <span className={cn("text-base font-semibold whitespace-nowrap sm:text-2xl", machine.host && "font-mono")}>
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
    </div>
  )
}
