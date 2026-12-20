/**
 * Native external IM incoming message bubble (QQ / Feishu / Telegram / Discord).
 *
 * First-class chat item view styled on Penguin's shared design tokens (light and dark
 * theme safe). The body is rendered as plain text inside a user bubble (never Markdown
 * or host markers), and the footer's copy action copies only the plain body text.
 */
import type { ReactNode } from "react";
import { MessageBubble, MessageRow } from "@prismshadow/penguin-ui";
import type { ExternalMessageMeta, ExternalPlatform } from "@prismshadow/penguin-web/internal";

const PLATFORM_BADGE_CLASS: Readonly<Record<ExternalPlatform, string>> = {
  qq: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  feishu: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  telegram: "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
  discord: "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
};

export function ExternalMessageBubble({
  entry,
  pictures,
  meta,
}: {
  entry: ExternalMessageMeta;
  pictures?: ReactNode;
  meta: ReactNode;
}) {
  const { body, attachments } = entry;
  return (
    <MessageRow>
      <div
        className="mb-1 flex flex-wrap items-center justify-end gap-1.5 text-xs text-fg-muted"
        data-external-platform={entry.platform}
      >
        <span
          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none ${PLATFORM_BADGE_CLASS[entry.platform]}`}
        >
          {entry.platformLabel}
        </span>
        <span className="max-w-full truncate font-medium text-fg-subtle" dir="auto">
          {entry.headerLabel}
        </span>
        {entry.chatKind === "group" && entry.mentioned && (
          <span className="inline-flex items-center rounded-full border border-line bg-surface-subtle px-1.5 py-0.5 text-[10px] text-fg-muted">
            @ 提及
          </span>
        )}
      </div>

      {pictures}

      {attachments.length > 0 && (
        <div className="mb-1.5 flex max-w-[min(36rem,100%)] flex-col items-end gap-1.5">
          {attachments.map((att, index) => {
            if (att.text) {
              return (
                <details
                  key={index}
                  className="w-full max-w-[min(32rem,100%)] rounded-xl border border-line bg-surface-subtle/80 px-3 py-2 text-xs text-fg"
                >
                  <summary className="cursor-pointer select-none font-medium text-fg-subtle hover:text-fg">
                    {att.label}
                  </summary>
                  <div
                    className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap break-words border-t border-line/70 pt-2 text-xs leading-relaxed text-fg"
                    dir="auto"
                  >
                    {att.text}
                  </div>
                </details>
              );
            }
            if (att.kind === "image" && !att.unavailable && pictures) return null;
            return (
              <span
                key={index}
                className="inline-flex items-center rounded-lg border border-line bg-surface-subtle px-2.5 py-1 text-xs text-fg-muted"
              >
                {att.label}
              </span>
            );
          })}
        </div>
      )}

      {body !== "" && (
        <MessageBubble variant="user">
          <bdi dir="auto">{body}</bdi>
        </MessageBubble>
      )}

      {meta}
    </MessageRow>
  );
}
