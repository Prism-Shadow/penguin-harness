/** The page's one kind of card: a hairline and small corners, no shadow. */
import type { ReactNode } from "react";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <article
      className={`h-full overflow-hidden rounded-lg border border-(--look-line) bg-(--look-panel) ${className}`}
    >
      {children}
    </article>
  );
}
