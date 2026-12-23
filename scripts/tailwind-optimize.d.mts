import type { Plugin } from "vite";

export interface OptimizeOptions {
  file?: string;
  minify?: boolean;
  map?: string;
}
export function missingPart(a: string, b: string): string;
export function untilTwoAgree<T>(
  pass: () => Promise<T>,
  options?: { equal?: (a: T, b: T) => boolean; onDifference?: (a: T, b: T) => void },
): Promise<T>;
export function optimizeSurely(
  css: string,
  options: OptimizeOptions,
  from: string | URL,
): Promise<{ code: string; map: string | undefined }>;
export function minifySurely(plugins: Plugin[], from: string | URL): Plugin[];
