/**
 * The settings-side numbers for the composer's automatic image compression: the defaults the
 * settings repo answers when a row is absent, and the clamp a stored threshold is read through.
 *
 * The policy is the server's, delivered on `/api/me`: what a large inline image costs is paid on
 * the server's disk and in every future resume of the Session, so it is the operator who has the
 * standing to decide it, not each tab. The encode itself happens in the browser, before the image
 * becomes a data URL (web's lib/image-compress.ts) — a server-side pass would spend all of that
 * first and only then make the picture smaller.
 *
 * The numbers here are the same ones the server's services/image-compression.ts carries for its
 * API surface (the MIN/MAX the settings form advertises, the byte conversion); the two copies are
 * one definition split across the library/server boundary by the merge, kept in step by being the
 * same commit's text. Folding them back into one lives with the rest of the settings unification.
 */

/** Compression is on unless an operator turns it off. */
export const DEFAULT_IMAGE_COMPRESSION = true;

/**
 * Default threshold. 4MB sits just under the ~5MB a provider commonly accepts for one image and
 * core's `read_image` cap, so the images it catches are the ones that were unlikely to survive
 * the model side at full size anyway — and comfortably above a screenshot, which is the picture
 * whose pixels a user is most likely to care about.
 */
export const DEFAULT_IMAGE_COMPRESSION_OVER_MB = 4;

/** Floor for the threshold: below 1MB nearly every picture is re-encoded, screenshots included. */
export const MIN_IMAGE_COMPRESSION_OVER_MB = 1;

/**
 * Ceiling for the threshold. Above 64MB the setting stops distinguishing anything: an inline
 * image that large is already the Session-wide cost this feature exists to avoid, so a threshold
 * that never fires below it would be a way of spelling "off" that does not say so.
 */
export const MAX_IMAGE_COMPRESSION_OVER_MB = 64;

/** The policy as it travels over the API, and as the settings form edits it. */
export interface ImageCompressionSettings {
  /** Whether the composer re-encodes images above the threshold. */
  imageCompression: boolean;
  /** Images larger than this many MB are re-encoded; smaller ones are uploaded untouched. */
  imageCompressionOverMb: number;
}

/**
 * Clamp a stored threshold back into range. Rows are written only through the validated PUT, so
 * this matters for a value that predates a change to the bounds, or a hand-edited database —
 * cases where the nearest legal number is a better answer than refusing to serve the settings.
 */
export function clampImageCompressionOverMb(value: number, fallback: number): number {
  if (!Number.isFinite(value) || !Number.isInteger(value)) return fallback;
  return Math.min(MAX_IMAGE_COMPRESSION_OVER_MB, Math.max(MIN_IMAGE_COMPRESSION_OVER_MB, value));
}
