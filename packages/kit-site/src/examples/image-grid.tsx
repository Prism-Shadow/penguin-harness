import { Image, ImageGrid } from "@prismshadow/penguin-kit"

const photo = (id: string) => `https://images.unsplash.com/photo-${id}?w=600&auto=format&fit=crop&q=80`
const photos = [
  { src: photo("1497366754035-f200968a6e72"), alt: "An open-plan office" },
  { src: photo("1497215728101-856f4ea42174"), alt: "Desks by a window" },
  { src: photo("1497366811353-6870744d04b2"), alt: "A meeting room" },
  { src: `${import.meta.env.BASE_URL}images/ice-shelf.svg`, alt: "Ice shelf" },
]

export function ImageGridDemo() {
  return (
    <div className="grid w-full max-w-lg grid-cols-2 gap-8">
      {[3, 4].map((count) => (
        <figure key={count} className="flex flex-col gap-2">
          <ImageGrid className="aspect-square">
            {photos.slice(0, count).map((p) => (
              <Image key={p.src} src={p.src} alt={p.alt} />
            ))}
          </ImageGrid>
          <figcaption className="text-muted-foreground text-center text-xs">{`${count} images`}</figcaption>
        </figure>
      ))}
    </div>
  )
}
