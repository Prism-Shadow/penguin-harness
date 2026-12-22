import type { ReactNode, Ref } from "react";

/**
 * The chat page's foot, where the composer stands: the same on the new chat (the home) and in
 * every conversation, so sending the first message leaves the composer exactly where it was.
 * The transcript's box — its side pads and its stable scrollbar gutter, as MessageStream's
 * scroller — so the notices and the composer share the transcript's centred column to the
 * pixel. It sits on the sheet with no fill or rule of its own: the raised card on its tray is
 * what stands out. What goes above the composer (a notice, the goal bar, the home's waiting row)
 * grows the foot upward; the composer keeps its place at the bottom.
 *
 * The transcript is read right down to what stands here: the foot's top pad (room for the card's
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
    <div
      ref={ref}
      data-slot="composer-footer"
      className="pointer-events-none relative -mt-3 shrink-0 overflow-hidden px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] scrollbar-thin [scrollbar-gutter:stable] md:px-6 md:pb-3"
    >
      <div className="pointer-events-auto mx-auto max-w-3xl">{children}</div>
    </div>
  );
}
