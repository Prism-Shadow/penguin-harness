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

/** What the dead-class scan reads from the bundle: exact tokens, slots and dynamic prefixes. */
export interface ScannedBundleTokens {
  exactTokens: Set<string>;
  exactSlots: Set<string>;
  pkPrefixes: string[];
  classDynPrefixes: string[];
  hasDynamicSlot: boolean;
}
export function scanBundleTokens(input: {
  jsChunks?: string[];
  htmlTexts?: string[];
}): ScannedBundleTokens;
export function buildUsedIndex(
  input: string | ScannedBundleTokens | { jsChunks?: string[]; htmlTexts?: string[] },
): {
  isPkUsed(cls: string): boolean;
  isClassUsed(cls: string): boolean;
  isSlotUsed(slot: string): boolean;
  isUtilityUsed(cls: string): boolean;
  exactTokens: Set<string>;
};

export interface StyleBranch {
  seq: number;
  layer: string;
  atContext: string;
  selector: string;
  body: string;
  spec: [number, number, number] | null;
}
export function parseStyleBranches(css: string): { branches: StyleBranch[]; layers: Set<string> };
