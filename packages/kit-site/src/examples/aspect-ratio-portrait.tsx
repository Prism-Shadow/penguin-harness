
import { AspectRatio } from "@prismshadow/penguin-kit"

export function AspectRatioPortrait() {
  return (
    <AspectRatio
      ratio={9 / 16}
      className="w-full max-w-[10rem] rounded-lg bg-muted"
    >
      <img
        src={`${import.meta.env.BASE_URL}images/ice-shelf.svg`}
        alt="An ice shelf at dusk"
        className="absolute inset-0 size-full rounded-lg object-cover dark:brightness-75"
      />
    </AspectRatio>
  )
}
