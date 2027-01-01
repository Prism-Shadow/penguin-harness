/**
 * The brand logo (the coloured penguin emblem). The assets are the app's — `src` also serves as the
 * favicon — so the caller passes their URLs. `src` is a square on a white tile: in dark mode it
 * reads as an app-icon-style white rounded square, which the penguin's dark body needs. `srcOnLight`
 * is the same drawing without the tile, shown in light mode, where the tile would stand out on a
 * tinted page. `className` controls size and rounded-corner cropping. Purely decorative, hidden from
 * screen readers.
 */
export function PenguinLogo({
  src,
  srcOnLight,
  className = "h-9 w-9 rounded-lg",
}: {
  src: string;
  srcOnLight?: string;
  className?: string;
}) {
  const mark = (url: string, only: string) => (
    <img
      src={url}
      alt=""
      aria-hidden
      draggable={false}
      className={`select-none ${only} ${className}`}
    />
  );
  if (srcOnLight === undefined) return mark(src, "");
  return (
    <>
      {mark(srcOnLight, "site-ui-mark-light")}
      {mark(src, "site-ui-mark-dark")}
    </>
  );
}
