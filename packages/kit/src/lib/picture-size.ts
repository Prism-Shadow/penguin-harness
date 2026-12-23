import type * as React from "react"

/**
 * The size of a picture; null for one that could not be loaded. One that `fills` has only
 * proportions (an SVG with nothing but a `viewBox`), and is as wide as there is room.
 */
export type PictureSize = { width: number; height: number; fills?: boolean } | null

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

/**
 * The size of a loaded picture; undefined when it can't be told while it is not drawn. The browser
 * says of one that has only proportions that it is 300 px wide or 150 px high, and draws it wider
 * where there is room: one that is not in the page is given that room for a moment.
 */
export function sizeOf(picture: HTMLImageElement): PictureSize | undefined {
  const { naturalWidth: width, naturalHeight: height } = picture
  if (width !== 300 && height !== 150) return { width, height }
  let room: HTMLElement | undefined
  if (!picture.isConnected) {
    room = document.body.appendChild(document.createElement("div"))
    room.style.cssText = "position: fixed; visibility: hidden; width: 1000px"
    room.append(picture)
  }
  const drawn = picture.offsetWidth
  room?.remove()
  return drawn === 0 ? undefined : { width, height, fills: drawn > width }
}

/** What gives an `<img>` its place before the picture is there. */
export function placeOf(size: PictureSize | undefined): React.ComponentProps<"img"> {
  if (!size) return {}
  const { width, height, fills } = size
  return fills ? { style: { width: "100%", aspectRatio: `${width} / ${height}` } } : { width, height }
}

export function keepPictureSize(src: string, size: PictureSize | undefined) {
  if (size === undefined) return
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
    const settled = (size: PictureSize | undefined) => {
      keepPictureSize(src, size)
      resolve()
    }
    picture.onload = () => settled(sizeOf(picture))
    picture.onerror = () => settled(null)
    picture.src = src
  })
}
