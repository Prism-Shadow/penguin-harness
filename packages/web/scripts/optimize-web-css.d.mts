export interface OptimizeWebCssStats {
  originalBytes: number;
  finalBytes: number;
  kitExtraBytes: number;
  kitExtraRules: number;
  kitExtraKeyframes: number;
  kitExtraProperties: number;
  rewrittenBlinkRules: number;
  unwrappedSupports: number;
  strippedStylePenguin: number;
  flattenedIs: number;
  debucketedUniversal: number;
  prunedSelectors: number;
  prunedRules: number;
  droppedEmptyBlocks: number;
  coalescedAtBlocks: number;
  mergedRules: number;
  mergedBodies: number;
}

export interface OptimizeWebCssOptions {
  jsChunks?: string[];
  htmlTexts?: string[];
  emitKitExtra?: boolean;
}

export interface KitExtraCascadeReport {
  ok: true;
  checkedExtraRules: number;
  checkedExtraBranches: number;
  checkedMainBranches: number;
  layers: string[];
}

export interface VerifyKitExtraCascadeOptions {
  jsChunks?: string[];
  htmlTexts?: string[];
  unprunedCss?: string;
}

export function optimizeWebCss(
  css: string,
  bundleText?: string,
  options?: OptimizeWebCssOptions,
): { code: string; kitExtraCss: string; stats: OptimizeWebCssStats };

export function verifyKitExtraCascade(
  mainCss: string,
  kitExtraCss: string,
  options?: VerifyKitExtraCascadeOptions,
): KitExtraCascadeReport;

export function flattenNestedIsAncestors(selector: string): string[];
export function flattenAncestorIs(selector: string): string[];
export function debucketUniversalSelector(selector: string, layer: string): string[];
export function hasVendorPseudo(selector: string): boolean;
export function isMergeSafeSelector(selector: string): boolean;
export function selectorSpecificity(selector: string): [number, number, number] | null;
export function unescapeCssIdent(ident: string): string;
