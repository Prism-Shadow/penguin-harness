"use client"

import * as React from "react"
import { AudioLinesIcon, BracketsIcon, FileIcon, ImageIcon, TypeIcon, VideoIcon } from "lucide-react"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

/** What a model takes in or gives back, in the order the tiles stand in. */
const MODALITIES = ["text", "image", "video", "audio", "file", "embedding"] as const
type Modality = (typeof MODALITIES)[number]

/** Each one's icon and its hue, from the colors for kinds. */
const LOOK: Record<Modality, readonly [React.ComponentType, string]> = {
  text: [TypeIcon, "text-kind-1"],
  image: [ImageIcon, "text-kind-7"],
  video: [VideoIcon, "text-kind-6"],
  audio: [AudioLinesIcon, "text-kind-4"],
  file: [FileIcon, "text-kind-5"],
  embedding: [BracketsIcon, "text-kind-3"],
}

/** The names of these modalities in the kit's language, in the order of their tiles. */
function useModalityNames(kinds: readonly Modality[]): string {
  const t = useKitStrings()
  const name: Record<Modality, string> = {
    text: t.modalityText,
    image: t.modalityImage,
    video: t.modalityVideo,
    audio: t.modalityAudio,
    file: t.modalityFile,
    embedding: t.modalityEmbedding,
  }
  return MODALITIES.filter((kind) => kinds.includes(kind))
    .map((kind) => name[kind])
    .join(t.nameSeparator)
}

/**
 * What a model reads or makes, as small coloured tiles: each modality has its icon and its hue, the
 * same everywhere, and they stand in one order whatever order they are given in. Their names are one
 * tooltip over all of them, and what a screen reader says. `named` is for tiles whose names stand
 * beside them in words (`useModalityNames`): they are then only a picture.
 */
function Modalities({
  kinds,
  named = false,
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  kinds: readonly Modality[]
  named?: boolean
}) {
  const names = useModalityNames(kinds)
  if (kinds.length === 0) return null
  const tiles = MODALITIES.filter((kind) => kinds.includes(kind)).map((kind) => {
    const [Icon, hue] = LOOK[kind]
    return (
      <span key={kind} data-modality={kind} aria-hidden className={cn("pk-modality", hue)}>
        <Icon />
      </span>
    )
  })
  const row = <span data-slot="modalities" className={cn("inline-flex gap-1", className)} {...props} />
  if (named) return React.cloneElement(row, undefined, tiles)
  return (
    <Tooltip>
      <TooltipTrigger render={row}>
        {tiles}
        <span className="sr-only">{names}</span>
      </TooltipTrigger>
      <TooltipContent>{names}</TooltipContent>
    </Tooltip>
  )
}

export { Modalities, useModalityNames, type Modality }
