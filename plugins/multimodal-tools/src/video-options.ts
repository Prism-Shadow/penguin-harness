import type { AspectRatio, VideoConfig, VideoResolution } from "@prismshadow/mmsp";
import { badInput } from "./errors.js";
import type { OperationInput, OperationModel } from "./operations.js";

/** The MMSP vocabulary is wider than the choices any one video model may accept. */
export const ASPECT_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "21:9"] as const;
const VIDEO_RESOLUTIONS = ["360p", "720p", "1080p", "4K"] as const;

export interface VideoOptions {
  aspectRatios: readonly AspectRatio[];
  resolutions: readonly VideoResolution[];
  durationSeconds?: { min: number; max: number };
}

// Google Interactions (https://aistudio.google.com/docs/omni) and MMSP's DashScope video client.
// MMSP spells the highest resolution "4K" and converts it to Google's "4k" on the wire.
const OMNI: VideoOptions = {
  aspectRatios: ["9:16", "16:9"],
  resolutions: VIDEO_RESOLUTIONS,
  durationSeconds: { min: 3, max: 15 },
};
const DASHSCOPE: VideoOptions = {
  aspectRatios: ["1:1", "3:4", "4:3", "9:16", "16:9", "21:9"],
  resolutions: ["360p", "720p", "1080p"],
};

/** Only advertise limits known for this route. A relay can serve more than one model family. */
export function videoOptionsFor({ modelId, client }: OperationModel): VideoOptions | undefined {
  if (client === "dashscope-video") return DASHSCOPE;
  if (
    (client === "google-official" || client === "mmsp") &&
    /(?:^|\/)gemini-omni-1\.[12]-flash$/.test(modelId)
  ) {
    return OMNI;
  }
}

/** Report all invalid options together. Never infer the video's shape from a reference image. */
export function videoConfig(
  input: OperationInput,
  model?: OperationModel,
): VideoConfig | undefined {
  const { aspectRatio, resolution, duration } = input;
  if (aspectRatio === undefined && resolution === undefined && duration === undefined) return;
  const options = model && videoOptionsFor(model);
  const problems: string[] = [];
  const config: VideoConfig = {};
  if (aspectRatio !== undefined) {
    const ratios = options?.aspectRatios ?? ASPECT_RATIOS;
    const ratio = ratios.find((r) => r === aspectRatio);
    if (ratio === undefined) {
      const choices = ratios.map((value) =>
        value === "9:16" ? "9:16 (portrait)" : value === "16:9" ? "16:9 (landscape)" : value,
      );
      problems.push(
        `Unsupported --aspect-ratio ${JSON.stringify(aspectRatio.slice(0, 32))}. Choose from ${choices.join(", ")}.`,
      );
    } else config.aspect_ratio = ratio;
  }
  if (resolution !== undefined) {
    const sizes = options?.resolutions ?? VIDEO_RESOLUTIONS;
    const size = sizes.find((r) => r === resolution);
    if (size === undefined) {
      problems.push(
        `Unsupported --resolution ${JSON.stringify(resolution.slice(0, 32))}. Choose from ${sizes.join(", ")}.`,
      );
    } else config.resolution = size;
  }
  if (duration !== undefined) {
    const { min, max } = options?.durationSeconds ?? { min: 1, max: 120 };
    if (!Number.isInteger(duration) || duration < min || duration > max) {
      problems.push(
        `--duration '${duration}' must be a whole number from ${min} to ${max} seconds.`,
      );
    } else config.duration = duration;
  }
  if (problems.length > 0) {
    throw badInput(
      `Invalid video options for ${model?.modelId ?? "the selected model"}. ${problems.join(" ")}`,
    );
  }
  return config;
}
