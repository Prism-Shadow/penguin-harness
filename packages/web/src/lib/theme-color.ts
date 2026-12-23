/**
 * The page's theme colour: the canvas the current theme and mode actually paint, written into
 * every `<meta name="theme-color">`.
 *
 * A host draws its own chrome in this colour — a phone browser's toolbar. The static tags in
 * index.html can only follow the system's light/dark preference, and the app's own mode setting
 * may differ from it.
 */
function syncThemeColor(doc: Document): void {
  const canvas = doc.defaultView?.getComputedStyle(doc.body).backgroundColor ?? "";
  // A body with no fill (a host page without the theme's sheet) has no colour to report.
  if (canvas === "" || canvas === "transparent" || canvas === "rgba(0, 0, 0, 0)") return;
  for (const meta of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = canvas;
  }
}

const waiting = new WeakSet<Document>();

/**
 * Reads the canvas once the change now being written has been painted. The page is styled by then:
 * a read any earlier makes the browser style the whole document for the colour alone, and again
 * for the frame.
 */
export function syncThemeColorAfterPaint(doc: Document): void {
  const view = doc.defaultView;
  if (view === null || waiting.has(doc)) return;
  waiting.add(doc);
  view.requestAnimationFrame(() =>
    view.setTimeout(() => {
      waiting.delete(doc);
      syncThemeColor(doc);
    }),
  );
}
