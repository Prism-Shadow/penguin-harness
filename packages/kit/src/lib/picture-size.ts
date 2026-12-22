/** The size of a picture; null for one that could not be loaded. */
export type PictureSize = { width: number; height: number } | null

const PICTURES_KEPT = 512
/** By address, for as long as the page is open: a picture drawn again takes its place at once. */
const pictures = new Map<string, PictureSize>()

function addressOf(src: string): string {
  try {
    return new URL(src, document.baseURI).href
  } catch {
    return src
  }
}

/** The size this picture had when it was last loaded; undefined while nobody knows. */
export function pictureSize(src: string | undefined): PictureSize | undefined {
  return src === undefined ? undefined : pictures.get(addressOf(src))
}

export function keepPictureSize(src: string, size: PictureSize) {
  const address = addressOf(src)
  pictures.delete(address)
  pictures.set(address, size)
  if (pictures.size > PICTURES_KEPT) pictures.delete(pictures.keys().next().value!)
}

/** How to learn a picture's size ahead of its place in the page; null when it is known. */
export function pictureAhead(src: string): (() => Promise<void>) | null {
  if (pictureSize(src) !== undefined) return null
  return () => new Promise((resolve) => {
    const picture = new Image()
    const settled = (size: PictureSize) => {
      keepPictureSize(src, size)
      resolve()
    }
    picture.onload = () => settled({ width: picture.naturalWidth, height: picture.naturalHeight })
    picture.onerror = () => settled(null)
    picture.src = src
  })
}
