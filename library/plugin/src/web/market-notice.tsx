/**
 * The market's one notice line, under its header: what is waiting, in a single quiet sentence
 * (「1 个可升级 · 1 个无法在当前版本运行」), with Update and Dismiss as text actions. The rows
 * carry the details: an update waiting and a build that cannot run a plugin are words on their
 * meta lines, and the detail says why.
 *
 * A plain line, not a tinted box (06 「插件库页」: 「页头下方至多一行浅色提示」), in the kit's parts:
 *
 * - One rung. The actions are kit link `Button`s that set no type size of their own, so 「升级」
 *   and 「忽略」 sit on the sentence's baseline at its size (`data-text-action` marks them).
 * - One gap scale: the mark, then the statement, then the actions together — the two presses
 *   closer to each other (`gap-x-3`) than to the sentence (`gap-x-4`).
 * - The update mark is the arrow-up glyph, in the line's muted ink, before the sentence.
 *
 * The Plugins page says these in its own notices (plugins-page.tsx); this line stays for a surface
 * that wants the market's waiting work in one sentence.
 */
import { Button } from "@prismshadow/penguin-kit";
import { CircleArrowUpIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

export interface MarketNoticeProps {
  /** Plugins with an update waiting that the reader has not dismissed; 0 says nothing of them. */
  upgradable: number;
  /** Installed plugins this build cannot fully run. */
  unsatisfied: number;
  /** Disables the actions while the confirmed batch runs. */
  busy?: boolean;
  /** Opens the page's confirmation for updating everything counted. */
  onUpgrade?: () => void;
  /** Clears the upgradable count until something new is waiting. */
  onDismiss?: () => void;
}

export function MarketNotice(props: MarketNoticeProps) {
  const words = S.plugins.market;
  const parts = [
    props.upgradable > 0 ? words.noticeUpgradable(props.upgradable) : null,
    props.unsatisfied > 0 ? words.noticeUnsatisfied(props.unsatisfied) : null,
  ].filter((part): part is string => part !== null);
  if (parts.length === 0) return null;
  const text = parts.join(" · ");
  const offersUpgrade = props.upgradable > 0;
  const upgrade = offersUpgrade && props.onUpgrade !== undefined;
  const dismiss = offersUpgrade && props.onDismiss !== undefined;
  return (
    <p
      data-market-notice=""
      role="status"
      className="flex flex-wrap items-baseline gap-x-4 gap-y-2 text-sm text-muted-foreground"
    >
      <span className="inline-flex min-w-0 items-baseline gap-2">
        {offersUpgrade && (
          <CircleArrowUpIcon aria-hidden className="size-3.5 shrink-0 self-center" />
        )}
        <span className="min-w-0">{text}</span>
      </span>
      {(upgrade || dismiss) && (
        <span className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
          {upgrade && (
            <Button
              variant="link"
              className="h-auto p-0"
              data-text-action=""
              disabled={props.busy === true}
              aria-label={`${words.noticeUpgrade} · ${text}`}
              onClick={props.onUpgrade}
            >
              {words.noticeUpgrade}
            </Button>
          )}
          {dismiss && (
            <Button
              variant="link"
              className="h-auto p-0"
              data-text-action=""
              disabled={props.busy === true}
              aria-label={`${S.todo.dismiss} · ${text}`}
              onClick={props.onDismiss}
            >
              {S.todo.dismiss}
            </Button>
          )}
        </span>
      )}
    </p>
  );
}
