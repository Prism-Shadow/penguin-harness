/**
 * Pictures read before the menu that shows them opens, one in each idle moment: the press that
 * first opens it pays for none, and no row of it stands there without its icon.
 */
import { useEffect } from "react";

/** The pictures read so far, by their address, held so that the browser keeps them read. */
const read = new Map<string, HTMLImageElement>();

export function useImagesRead(urls: readonly string[]): void {
  const wanted = urls.join("\n");
  useEffect(() => {
    if (wanted === "" || typeof requestIdleCallback !== "function") return;
    const left = wanted.split("\n").filter((url) => !read.has(url));
    const next = () => {
      const url = left.shift();
      if (url === undefined) return;
      const image = new Image();
      image.src = url;
      read.set(url, image);
      void image.decode().catch(() => undefined); // The menu's own image reports it.
      idle = requestIdleCallback(next);
    };
    let idle = requestIdleCallback(next);
    return () => cancelIdleCallback(idle);
  }, [wanted]);
}
