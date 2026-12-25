import type { DeckDoc } from "./types.js";

/** The deck as a .pptx; throws `unsupportedPowerPoint` where a slide holds what it can't. */
export function exportPowerPoint(doc: DeckDoc): Promise<Blob>;
