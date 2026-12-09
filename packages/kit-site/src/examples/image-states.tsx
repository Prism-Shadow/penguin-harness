import { Image } from "@prismshadow/penguin-kit"

export function ImageStates() {
  return (
    <div className="grid w-full max-w-md grid-cols-3 gap-3">
      <Image src={`${import.meta.env.BASE_URL}images/ice-shelf.svg`} alt="Ice shelf" className="aspect-square" />
      <Image src={`${import.meta.env.BASE_URL}images/missing.png`} alt="Screenshot of the settings page" className="aspect-square" />
      <Image src={`${import.meta.env.BASE_URL}images/ice-shelf.svg`} alt="Ice shelf" variant="outline" className="aspect-square [&_img]:object-contain" />
    </div>
  )
}
