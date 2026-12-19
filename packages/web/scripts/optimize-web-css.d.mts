export interface OptimizeWebCssStats {
  originalBytes: number;
  finalBytes: number;
  rewrittenBlinkRules: number;
  unwrappedSupports: number;
  strippedStylePenguin: number;
  prunedSelectors: number;
  prunedRules: number;
  droppedEmptyBlocks: number;
  mergedRules: number;
}

export function optimizeWebCss(
  css: string,
  bundleText: string,
): { code: string; stats: OptimizeWebCssStats };

export function flattenNestedIsAncestors(selector: string): string;
