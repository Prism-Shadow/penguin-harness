import { AspectRatio, Image } from "@prismshadow/penguin-kit"

/** A picture that keeps its room while it loads. The file lies in the app's `ui/` folder. */
export function Cover() {
  return (
    <AspectRatio ratio={16 / 9} className="w-full max-w-md">
      <Image src="harbour.webp" alt="The harbour at low tide" className="size-full object-cover" />
    </AspectRatio>
  )
}
