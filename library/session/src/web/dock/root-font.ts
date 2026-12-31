/** The app's text size: the root's font size in px, read again only once the root has changed. */
let cached: number | null = null;
let watching = false;

export function rootFontPx(): number {
  if (cached !== null) return cached;
  if (typeof document === "undefined") return 16;
  const parsed = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const px = Number.isFinite(parsed) && parsed > 0 ? parsed : 16;
  if (typeof MutationObserver === "undefined") return px;
  if (!watching) {
    watching = true;
    new MutationObserver(() => {
      cached = null;
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style", "class", "data-theme"],
    });
  }
  cached = px;
  return px;
}
