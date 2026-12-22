import type { ReactNode, Ref } from "react";
import { PromptInputDock } from "@prismshadow/penguin-kit";

/**
 * The chat page's foot, where the composer stands: the same on the new chat (the home) and in
 * every conversation, so sending the first message leaves the composer exactly where it was.
 * It is the kit's `PromptInputDock` with the transcript's side pads, so the notices and the
 * composer share the transcript's centred column to the pixel. It sits on the sheet with no fill
 * or rule of its own: the raised box is what stands out. What goes above the composer (a notice,
 * the goal bar, the home's waiting row) grows the foot upward; the composer keeps its place at the
 * bottom.
 *
 * The transcript is read right down to what stands here: the foot's top pad (room for the box's
 * shadow) lies over the transcript's last lines, clear and letting the pointer through, instead
 * of leaving a strip of the page between them.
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
      className="px-4 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:px-6 md:pb-2"
    >
      <div className="mx-auto max-w-3xl">{children}</div>
    </PromptInputDock>
  );
}
