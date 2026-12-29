import type { Plugin } from "vite";

export function untilTwoAgree<T>(pass: () => Promise<T>): Promise<T>;
export function optimizeSurely(
  css: string,
  options: { file?: string; minify?: boolean },
  from: string | URL,
): Promise<{ code: string }>;
export function minifySurely(from: string | URL, sheets?: RegExp): Plugin;
