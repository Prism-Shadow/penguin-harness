import { Image } from "@prismshadow/penguin-kit"

export function ImageDemo() {
  return (
    <Image
      src={`${import.meta.env.BASE_URL}images/ice-shelf.svg`}
      alt="An ice shelf under a low sun, with two penguins at the water's edge"
      className="aspect-video w-full max-w-md"
    />
  )
}
