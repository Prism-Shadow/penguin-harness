import type { ReactNode, ReactPortal } from "react";
import { createPortal } from "react-dom";

/**
 * React detaches the refs below an `<Activity>` as it hides, and attaches them as it shows again.
 * `visibility` keeps the overlay's scroll place and doesn't play its entrance once more.
 */
function hideWithPage(box: HTMLElement | null) {
  if (box === null) return;
  box.style.visibility = "";
  return () => {
    box.style.visibility = "hidden";
  };
}

/**
 * Draws an overlay in the document's body, where no ancestor clips it, and lets it go with its page.
 * The workspace keeps left pages in memory under a hidden `<Activity>`, which hides what a page drew
 * in its own box and leaves what it drew in the body: a dialog stood over the next page. An overlay
 * a page opens is drawn with this, and is there again, as it was, when its page comes back.
 */
export function bodyPortal(children: ReactNode): ReactPortal {
  return createPortal(
    <div ref={hideWithPage} style={{ display: "contents" }}>
      {children}
    </div>,
    document.body,
  );
}
