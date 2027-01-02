/**
 * The update count names the same plugins as the App Center badge. Incompatible plugins
 * share the line, but only the updates can be reviewed or dismissed. Keep the actions
 * together and leave room for the dot inside the gutter on small screens.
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
  const updates = props.upgradable > 0 ? S.todo.pluginUpdates(props.upgradable) : null;
  const parts = [
    updates,
    props.unsatisfied > 0 ? words.noticeUnsatisfied(props.unsatisfied) : null,
  ].filter((part): part is string => part !== null);
  if (parts.length === 0) return null;
  const text = parts.join(" · ");
  const upgrade = updates !== null && props.onUpgrade !== undefined;
  const dismiss = updates !== null && props.onDismiss !== undefined;
  return (
    <p
      data-market-notice=""
      role="status"
      className="mt-4 flex flex-wrap items-baseline gap-x-4 gap-y-2 pl-4 text-sm text-fg-muted sm:pl-0"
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
              aria-label={`${words.noticeUpgrade} · ${updates}`}
              onClick={props.onUpgrade}
            >
              {words.noticeUpgrade}
            </TextAction>
          )}
          {dismiss && (
            <TextAction
              disabled={props.busy === true}
              aria-label={`${S.todo.dismiss} · ${updates}`}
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
