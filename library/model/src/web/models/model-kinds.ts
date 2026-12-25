/**
 * What a model is for, read from what it gives back: the parts a provider's table is divided into,
 * and the tiles that say what it takes in and gives back.
 *
 * A model says it itself where MMSP's registry lists it (`modalities`, by the connection it is used
 * on). The catalog's mark on a tool model (`chatEligible` false) keeps an unlisted one out of the
 * chat models, and what it is paid for tells its part. What a chat model reads follows the row, not the registry, for images and audio: the
 * first is the person's own setting, the second the connection's.
 */
import type { Modality } from "@prismshadow/penguin-kit";
import type { RowState } from "./models-page";

/** The parts in the order they stand in. */
export const MODEL_KINDS = [
  "chat",
  "image",
  "speech",
  "video",
  "transcription",
  "embedding",
  "web",
  "other",
] as const;
export type ModelKind = (typeof MODEL_KINDS)[number];

type KindRow = Pick<RowState, "chatEligible" | "modalities" | "vision" | "audioInput"> &
  Partial<Pick<RowState, "modalityPrices">>;

const NAME: Record<string, Modality> = {
  Text: "text",
  Image: "image",
  Video: "video",
  Audio: "audio",
  File: "file",
  Embed: "embedding",
  // Pages and search results are read as text.
  Web: "text",
};

const toModalities = (names: readonly string[]): Modality[] =>
  names.flatMap((name) => NAME[name] ?? []);

export function modelKind(row: KindRow): ModelKind {
  const out = row.modalities?.output;
  if (out !== undefined && !out.includes("Text")) {
    if (out.includes("Image")) return "image";
    if (out.includes("Video")) return "video";
    if (out.includes("Audio")) return "speech";
    if (out.includes("Embed")) return "embedding";
    if (out.includes("Web")) return "web";
    return "other";
  }
  if (row.chatEligible !== false) return "chat";
  if (row.modalities?.input.includes("Audio")) return "transcription";
  const paid = row.modalityPrices;
  if (paid?.image?.output) return "image";
  if (paid?.video?.output) return "video";
  if (paid?.audio?.output) return "speech";
  if (paid?.audio?.cacheWrite) return "transcription";
  return paid?.tool?.output ? "web" : "other";
}

/** What goes into it, text included. */
export function modelReads(row: KindRow): Modality[] {
  const listed = toModalities(row.modalities?.input ?? ["Text"]);
  if (row.modalities === undefined && modelKind(row) === "transcription") return ["audio"];
  if (row.chatEligible === false) return listed;
  return [
    ...listed.filter((kind) => kind !== "image" && kind !== "audio"),
    ...(row.vision ? (["image"] as const) : []),
    ...(row.audioInput === true ? (["audio"] as const) : []),
  ];
}

/** What comes out of it. */
export function modelMakes(row: KindRow): Modality[] {
  if (row.modalities) return toModalities(row.modalities.output);
  const kind = modelKind(row);
  if (kind === "speech") return ["audio"];
  return [kind === "image" || kind === "video" ? kind : "text"];
}

/** Rows in their parts, each in the order it came in; a part without rows is left out. */
export function byKind<T extends KindRow>(rows: readonly T[]): { kind: ModelKind; rows: T[] }[] {
  const parts = new Map<ModelKind, T[]>();
  for (const row of rows) {
    const kind = modelKind(row);
    const part = parts.get(kind);
    if (part) part.push(row);
    else parts.set(kind, [row]);
  }
  return MODEL_KINDS.flatMap((kind) => {
    const part = parts.get(kind);
    return part ? [{ kind, rows: part }] : [];
  });
}

/** A name without "(Preview)", and whether it said so. */
export function previewName(name: string): { name: string; preview: boolean } {
  const plain = name.replace(/\s*[(（](preview|预览)[)）]\s*$/i, "");
  return plain === "" ? { name, preview: false } : { name: plain, preview: plain !== name };
}
