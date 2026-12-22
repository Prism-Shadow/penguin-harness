import type { ReactNode, Ref } from "react";
import { PromptInputDock } from "@prismshadow/penguin-kit";

/**
 * The chat page's foot, where the composer stands: the same on the new chat (the home) and in
 * every conversation, so sending the first message leaves the composer exactly where it was.
 * The transcript's box — its side pads and its stable scrollbar gutter, as MessageStream's
 * scroller — so the notices and the composer share the transcript's centred column to the
 * pixel. It sits on the sheet with no rule of its own (the dock's fill is the sheet's own tone,
 * which a wallpaper clears): the raised card is what stands out. What goes above the composer (a
 * notice, the goal bar, the home's waiting row) grows the foot upward; the composer keeps its
 * place at the bottom.
 *
 * It is the kit's `PromptInputDock`: the open composer stands over the end of the page's scroller,
 * which keeps that room free, so its opening and folding lay nothing out but itself. The column
 * that holds both is marked `data-prompt-input-room`.
 */
export function ComposerFooter({
  children,
  ref,
}: {
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <PromptInputDock
      ref={ref}
      data-wallpaper-surface="canvas"
      className="shrink-0 overflow-hidden px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] scrollbar-thin [scrollbar-gutter:stable] md:px-6 md:pb-3"
    >
      <div className="mx-auto max-w-3xl">{children}</div>
    </PromptInputDock>
  );
}
