import type { ReactNode, ReactPortal } from "react";
import { createPortal } from "react-dom";

/**
 * Shows the box while its page is shown. React attaches no ref below a hidden `<Activity>` and
 * detaches the ones it has, so an overlay that opens after its page was left waits for the page too.
 * `visibility` keeps the overlay's scroll place and doesn't play its entrance once more.
 */
function showWithPage(mark: HTMLElement | null) {
  const box = mark?.parentElement;
  if (!box) return;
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
    <div style={{ display: "contents", visibility: "hidden" }}>
      {/* First, so that the box is shown before the overlay puts the focus into it. */}
      <i hidden ref={showWithPage} />
      {children}
    </div>,
    document.body,
  );
}
