export function optimizeBlinkSelectors(css: string): { code: string; rewrittenRules: number };
export function selectorSpecificity(selector: string): [number, number, number] | null;
export function equalSpecificity(
  a: [number, number, number] | null,
  b: [number, number, number] | null,
): boolean;
export function withSpecificity(selector: string, want: [number, number, number] | null): string | null;
