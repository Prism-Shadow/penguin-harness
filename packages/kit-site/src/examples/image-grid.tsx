import { Image, ImageGrid } from "@prismshadow/penguin-kit"

const src = (name: string) => `${import.meta.env.BASE_URL}${name}`

export function ImageGridDemo() {
  return (
    <div className="grid w-full max-w-lg grid-cols-2 gap-6">
      <ImageGrid className="aspect-square">
        <Image src={src("images/ice-shelf.svg")} alt="Ice shelf" />
        <Image src={src("avatars/02.png")} alt="Avatar" />
        <Image src={src("avatars/03.png")} alt="Avatar" />
      </ImageGrid>
      <ImageGrid className="aspect-square">
        <Image src={src("images/ice-shelf.svg")} alt="Ice shelf" />
        <Image src={src("avatars/02.png")} alt="Avatar" />
        <Image src={src("avatars/03.png")} alt="Avatar" />
        <Image src={src("avatars/10.png")} alt="Avatar" />
      </ImageGrid>
    </div>
  )
}
