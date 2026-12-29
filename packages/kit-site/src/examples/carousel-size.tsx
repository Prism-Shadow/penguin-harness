import * as React from "react"

import {
  Card,
  CardContent,
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@prismshadow/penguin-kit"

export default function CarouselSize() {
  return (
    <div className="w-full max-w-lg px-12">
      <Carousel
        aria-label="Slides a third wide"
        opts={{
          align: "start",
        }}
        className="w-full"
      >
        <CarouselContent>
          {Array.from({ length: 5 }).map((_, index) => (
            <CarouselItem key={index} className="basis-1/2 p-1 pl-5 lg:basis-1/3">
              <Card>
                <CardContent className="flex aspect-square items-center justify-center text-3xl font-semibold">
                  {index + 1}
                </CardContent>
              </Card>
            </CarouselItem>
          ))}
        </CarouselContent>
        <CarouselPrevious />
        <CarouselNext />
      </Carousel>
    </div>
  )
}
