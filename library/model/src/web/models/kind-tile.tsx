/**
 * The mark before a part's heading where a provider has models for several things: its icon and its
 * color, those of the tiles that say what a model reads (`Modalities`) where both mean the same.
 */
import { IconTile, type KindColor } from "@prismshadow/penguin-kit";
import {
  AudioLinesIcon,
  BracketsIcon,
  GlobeIcon,
  ImageIcon,
  MessageCircleIcon,
  MicIcon,
  ShapesIcon,
  VideoIcon,
  type LucideIcon,
} from "lucide-react";
import type { ModelKind } from "./model-kinds";

const LOOK: Record<ModelKind, readonly [LucideIcon, KindColor?]> = {
  chat: [MessageCircleIcon, "blue"],
  image: [ImageIcon, "green"],
  speech: [AudioLinesIcon, "violet"],
  video: [VideoIcon, "pink"],
  transcription: [MicIcon, "violet"],
  embedding: [BracketsIcon, "teal"],
  web: [GlobeIcon, "teal"],
  other: [ShapesIcon],
};

export function KindTile({ kind }: { kind: ModelKind }) {
  const [Icon, color] = LOOK[kind];
  return (
    <IconTile size={20} color={color}>
      <Icon className="size-3" />
    </IconTile>
  );
}
