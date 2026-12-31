/** `0`, `640 B`, `12.3 KB`, `1.2 MB`. */
export function diskSpace(bytes: number): string {
  if (bytes < 1_000) return bytes === 0 ? "0" : `${bytes} B`;
  const [value, unit] = bytes < 999_500 ? [bytes / 1_000, "KB"] : [bytes / 1_000_000, "MB"];
  return `${value < 99.95 ? value.toFixed(1).replace(/\.0$/, "") : Math.round(value)} ${unit}`;
}
