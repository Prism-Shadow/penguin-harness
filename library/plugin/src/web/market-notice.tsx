/**
 * The market's one notice line, under its header: what is waiting, in a single quiet sentence
 * (「1 个可升级 · 1 个无法在当前版本运行」), with Update and Dismiss as text actions. The rows
 * carry the details: an update waiting and a build that cannot run a plugin are words on their
 * meta lines, and the detail says why.
 *
 * A plain line, not a tinted `Notice` box (06 「插件库页」: 「页头下方至多一行浅色提示」), but laid out
 * on the notice family's terms:
 *
 * - One rung. The actions are `TextAction`s, which take the size and the face of the sentence
 *   around them, and the line aligns its parts by baseline, so 「[升级]」 and 「[忽略]」 sit on the
 *   count's own baseline at its own size.
 * - One gap scale: the marker, then the statement, then the actions together — the two presses
 *   closer to each other (`gap-x-3`) than to the sentence (`gap-x-4`), and a wrapped line keeps
 *   the notices' `gap-y-2`.
 * - The left edge is the title's. The update dot hangs outside the text column, in the page's
 *   inset, centred on the first line the way `Notice` centres its mark (`h-[1lh]`), so the
 *   sentence starts on the x the page title starts on.
 * - The top spacing is the header stack's `mt-4`, like every other notice under the title.
 */
import { TextAction, UPDATE_DOT_INLINE } from "@prismshadow/penguin-ui";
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
      className="mt-4 flex flex-wrap items-baseline gap-x-4 gap-y-2 text-sm text-fg-muted"
    >
      <span className="relative min-w-0">
        <span aria-hidden className="absolute top-0 right-full mr-2 flex h-[1lh] items-center">
          <span className={`block shrink-0 ${UPDATE_DOT_INLINE}`} />
        </span>
        {text}
      </span>
      {(upgrade || dismiss) && (
        <span className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
          {upgrade && (
            <TextAction
              disabled={props.busy === true}
              aria-label={`${words.noticeUpgrade} · ${text}`}
              onClick={props.onUpgrade}
            >
              {words.noticeUpgrade}
            </TextAction>
          )}
          {dismiss && (
            <TextAction
              disabled={props.busy === true}
              aria-label={`${S.todo.dismiss} · ${text}`}
              onClick={props.onDismiss}
            >
              {S.todo.dismiss}
            </TextAction>
          )}
        </span>
      )}
    </p>
  );
}
