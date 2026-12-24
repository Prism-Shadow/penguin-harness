/**
 * A setting in one line that opens its choices in place, inside the same card: what it is now, how
 * that looks, and the button that opens the rest under it. The choices stay in the page while they
 * are closed, so a search result or a link to one of them opens the row (settings-anchor.ts), and
 * the browser's own find does too.
 */
import type { ReactNode } from "react";
import { Fold, FoldContent, FoldTrigger } from "@prismshadow/penguin-kit";
import { SettingsRow, type RowIcon } from "./settings-kit";

export function SettingsOpenRow({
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
  anchor?: string;
  icon: RowIcon;
  label: string;
  /** What is chosen now, under the name. */
  now?: ReactNode;
  /** What is wrong with it, or why it is held. */
  status?: ReactNode;
  /** A small picture of what is chosen, which says nothing `now` does not; left out on a phone. */
  sample?: ReactNode;
  /** The button's word ("Change"). */
  open: string;
  /** The same for who can't see the row it stands in ("Change fonts"). */
  openLabel: string;
  /** The choices: rows and blocks, as in a card. */
  children: ReactNode;
}) {
  return (
    <Fold>
      <SettingsRow anchor={anchor} icon={icon} label={label} description={now} status={status}>
        {sample !== undefined && (
          <span aria-hidden className="max-sm:hidden">
            {sample}
          </span>
        )}
        <FoldTrigger aria-label={openLabel}>{open}</FoldTrigger>
      </SettingsRow>
      <FoldContent hiddenUntilFound keepMounted>
        {children}
      </FoldContent>
    </Fold>
  );
}
