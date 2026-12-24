/**
 * A setting in one line that opens its choices in place, inside the same card: what it is now, how
 * that looks, and the button that opens the rest under it. The choices stay in the page while they
 * are closed, so a search result or a link to one of them opens the row (settings-anchor.ts), and
 * the browser's own find does too. Left open, it is open again when the reader comes back.
 */
import type { ReactNode } from "react";
import { Fold, FoldContent, FoldTrigger, InsetGroupContent } from "@prismshadow/penguin-kit";
import { useKeptFold } from "./lib/kept-fold";
import { SettingsRow, type RowIcon } from "./settings-kit";

/** Its one short button stays at the row's end in a narrow card too, where a wide control goes below. */
const BUTTON_BESIDE = [
  "@max-md:*:data-[slot=item-content]:basis-28!",
  "@max-md:*:data-[slot=item-actions]:ms-auto! @max-md:*:data-[slot=item-actions]:basis-auto!",
].join(" ");

export function SettingsOpenRow({
  id,
  anchor,
  icon,
  label,
  now,
  status,
  sample,
  open,
  openLabel,
  children,
}: {
  /** Unique among all pages: `<page>-<row>`. */
  id: string;
  anchor?: string;
  icon: RowIcon;
  label: string;
  /** What is chosen now, under the name. */
  now?: ReactNode;
  /** What is wrong with it, or why it is held. */
  status?: ReactNode;
  /** A small picture of what is chosen, which says nothing `now` does not; left out in a narrow card. */
  sample?: ReactNode;
  /** The button's word ("Change"). */
  open: string;
  /** The same for who can't see the row it stands in ("Change fonts"). */
  openLabel: string;
  /** The choices: rows and blocks, as in a card. */
  children: ReactNode;
}) {
  return (
    <Fold {...useKeptFold(id)}>
      <SettingsRow
        anchor={anchor}
        icon={icon}
        label={label}
        description={now}
        status={status}
        className={BUTTON_BESIDE}
      >
        {sample !== undefined && (
          <span aria-hidden className="@max-md:hidden">
            {sample}
          </span>
        )}
        <FoldTrigger aria-label={openLabel}>{open}</FoldTrigger>
      </SettingsRow>
      <FoldContent
        hiddenUntilFound
        keepMounted
        className="relative before:absolute before:inset-x-4 before:top-0 before:h-px before:bg-border"
      >
        {/* The card goes on in it: its rows' measures and the lines between them, no second card. */}
        <InsetGroupContent className="rounded-none bg-transparent shadow-none">
          {children}
        </InsetGroupContent>
      </FoldContent>
    </Fold>
  );
}
