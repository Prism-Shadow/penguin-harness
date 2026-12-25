/** What a Discord credential test reports, as the notices the editor shows for it. */
import type { DiscordTestResponse } from "@prismshadow/penguin-library-messaging/vocabulary";
import { S } from "@prismshadow/penguin-web/internal";
import type { MessagingTestNotice } from "../channel-form";

/**
 * The notices one Discord credential-test response turns into: the Telegram shape minus the
 * privacy line — Discord has no account-wide setting that silently mutes a bot in a server;
 * what it has instead (a message must @-mention the bot) is stated on the form itself.
 */
export function discordTestNotices(res: DiscordTestResponse): MessagingTestNotice[] {
  if (!res.ok) {
    return [{ tone: "error", text: S.messaging.testFail(res.error ?? S.common.unknownError) }];
  }
  const ms = res.latencyMs ?? 0;
  return [
    // The success line names the bot: the one detail a user can check against the portal.
    {
      tone: "success",
      text:
        res.botUsername !== undefined
          ? S.messaging.testOkAs(res.botUsername, ms)
          : S.messaging.testOk(ms),
    },
  ];
}
