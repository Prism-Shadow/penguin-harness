import {
  Image,
  ImageLightbox,
  ImageLightboxContent,
  ImageLightboxTrigger,
} from "@prismshadow/penguin-kit"

const src = `${import.meta.env.BASE_URL}images/ice-shelf.svg`
const alt = "An ice shelf under a low sun, with two penguins at the water's edge"

export function ImageLightboxDemo() {
  return (
    <ImageLightbox>
      <ImageLightboxTrigger render={<button type="button" />}>
        <Image src={src} alt={alt} className="aspect-video w-64" />
      </ImageLightboxTrigger>
      <ImageLightboxContent src={src} alt={alt}>
        The ice shelf, as the agent drew it.
      </ImageLightboxContent>
    </ImageLightbox>
  )
}
