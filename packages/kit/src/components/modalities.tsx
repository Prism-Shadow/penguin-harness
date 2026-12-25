"use client"

import * as React from "react"
import { AudioLinesIcon, FileIcon, ImageIcon, TypeIcon, VideoIcon } from "lucide-react"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

/** What a model takes in or gives back, in the order the tiles stand in. */
const MODALITIES = ["text", "image", "video", "audio", "file"] as const
type Modality = (typeof MODALITIES)[number]

const ICON: Record<Modality, React.ComponentType> = {
  text: TypeIcon,
  image: ImageIcon,
  video: VideoIcon,
  audio: AudioLinesIcon,
  file: FileIcon,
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
  /** The names stand beside the tiles in words. */
  named?: boolean
}) {
  const names = useModalityNames(kinds)
  if (kinds.length === 0) return null
  const tiles = MODALITIES.filter((kind) => kinds.includes(kind)).map((kind) => {
    const Icon = ICON[kind]
    return (
      <span key={kind} data-modality={kind} aria-hidden className="pk-modality">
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
