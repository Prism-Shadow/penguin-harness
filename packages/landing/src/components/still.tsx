/**
 * A picture that is a section's main thing: a film's first frame, a photograph. Until it is there
 * its place, already of the right size, is a calm pane that breathes slowly (look.css); its
 * alternative text is read aloud but not painted over the page.
 */
import { useCallback, useState } from "react";
import type { ComponentProps } from "react";

export function Still({ src, ...rest }: ComponentProps<"img">) {
  const [ready, setReady] = useState<string>();
  // One from the cache may be there before React listens.
  const look = useCallback(
    (img: HTMLImageElement | null) => {
      if (img?.complete && img.naturalWidth > 0) setReady(src);
    },
    [src],
  );
  return (
    <img
      ref={look}
      {...rest}
      src={src}
      data-still={src && ready === src ? "ready" : "waiting"}
      onLoad={() => setReady(src)}
      // One that never comes says in words what it would have shown.
      onError={() => setReady(src)}
    />
  );
}
