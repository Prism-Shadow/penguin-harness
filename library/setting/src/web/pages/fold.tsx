/**
 * A page's fold: more of the same (`S.settingsPage.more`) or what is for experts
 * (`S.settingsPage.advanced`), its toggle saying what is inside. Its rows stay in the page while it
 * is folded, so a search result or a link to one of them opens it (settings-anchor.ts), and the
 * browser's own find does too. Left open, it is open again when the reader comes back to the page.
 */
import { useState, type ReactNode } from "react";
import { Fold, FoldContent, FoldTrigger } from "@prismshadow/penguin-kit";

/** The folds left open in this visit, by id. */
const opened = new Set<string>();

export function SettingsFold({
  id,
  title,
  holds,
  children,
}: {
  /** Unique among all pages: `<page>-<fold>`. */
  id: string;
  title: string;
  /** What is inside, in a few words: "Terminal colors, theme packs". */
  holds?: string;
  /** Cards, as on the page. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => opened.has(id));
  const change = (next: boolean) => {
    setOpen(next);
    if (next) opened.add(id);
    else opened.delete(id);
  };
  return (
    <Fold open={open} onOpenChange={change} className="flex flex-col gap-2">
      {/* The chevron stands under the first letter of the cards' headings. */}
      <FoldTrigger className="ms-2.5 h-auto min-h-7 max-w-full self-start whitespace-normal">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span>{title}</span>
          {holds !== undefined && (
            <span className="text-xs font-normal text-muted-foreground">{holds}</span>
          )}
        </span>
      </FoldTrigger>
      <FoldContent hiddenUntilFound keepMounted className="flex flex-col gap-6">
        {children}
      </FoldContent>
    </Fold>
  );
}
