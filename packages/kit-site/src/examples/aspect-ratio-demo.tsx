
import { AspectRatio } from "@prismshadow/penguin-kit"

export default function AspectRatioDemo() {
  return (
    <AspectRatio ratio={16 / 9} className="w-full max-w-sm rounded-lg bg-muted">
      <img
        src={`${import.meta.env.BASE_URL}images/ice-shelf.svg`}
        alt="An ice shelf at dusk"
        className="absolute inset-0 size-full rounded-lg object-cover dark:brightness-75"
      />
    </AspectRatio>
  )
}
