/**
 * The market's one notice line, under its header: what is waiting, in a single quiet sentence
 * (「1 个可升级 · 1 个无法在当前版本运行」), with Update and Dismiss as text actions. The rows
 * carry the details: an update waiting and a build that cannot run a plugin are words on their
 * meta lines, and the detail says why.
 */
import { Button } from "@prismshadow/penguin-ui";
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
  return (
    <p
      data-market-notice=""
      role="status"
      className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-muted"
    >
      <span className="flex min-w-0 items-center gap-2">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-mark-new" />
        <span className="min-w-0">{text}</span>
      </span>
      {offersUpgrade && props.onUpgrade !== undefined && (
        <Button
          size="sm"
          variant="link"
          disabled={props.busy === true}
          aria-label={`${words.noticeUpgrade} · ${text}`}
          onClick={props.onUpgrade}
        >
          {words.noticeUpgrade}
        </Button>
      )}
      {offersUpgrade && props.onDismiss !== undefined && (
        <Button
          size="sm"
          variant="link"
          disabled={props.busy === true}
          aria-label={`${S.todo.dismiss} · ${text}`}
          onClick={props.onDismiss}
        >
          {S.todo.dismiss}
        </Button>
      )}
    </p>
  );
}
