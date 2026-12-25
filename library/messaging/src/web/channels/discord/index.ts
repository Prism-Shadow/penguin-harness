/** The Discord bot channel, as the binding editor shows it. */
import type {
  DiscordBindingInfo,
  DiscordBindingPutRequest,
  DiscordTestRequest,
} from "@prismshadow/penguin-library-messaging/vocabulary";
import * as api from "@prismshadow/penguin-web/internal";
import { S } from "@prismshadow/penguin-web/internal";
import type { MessagingChannelForm } from "../channel-form";
import { DiscordFields } from "./fields";
import {
  discordDirty,
  discordTestable,
  discordToPut,
  discordToTest,
  emptyDiscordFields,
  loadDiscordFields,
  type DiscordFormFields,
} from "./form";
import { discordTestNotices } from "./test-notices";

export const discordForm: MessagingChannelForm<
  DiscordFormFields,
  DiscordBindingInfo,
  DiscordBindingPutRequest,
  DiscordTestRequest
> = {
  empty: emptyDiscordFields,
  load: loadDiscordFields,
  toPut: discordToPut,
  toTest: discordToTest,
  dirty: discordDirty,
  testable: discordTestable,
  accountId: (info) => info.botId,
  secretMasked: (info) => info.botTokenMasked,
  put: (sessionId, body) => api.putDiscordBinding(sessionId, body),
  test: async (sessionId, body) => {
    const res = await api.testDiscordBinding(sessionId, body);
    return { notices: discordTestNotices(res), error: res.error };
  },
  enableFocus: "credential",
  credentialFields: (fields) => [["bot-token", fields.botToken]],
  Fields: DiscordFields,
  copy: () => S.discord,
  renderMarkdownHelp: () => S.messaging.renderMarkdownHelpDiscord,
  troubles: () => [S.messaging.troubleDiscordMention, S.messaging.troubleDiscordDm],
  // The portal's own walkthrough: creating an application, adding the bot user, and the page
  // its token is reset and copied on — which is the setup fold's steps, one level deeper.
  tutorial: "https://discord.com/developers/docs/quick-start/getting-started",
};
