import { userChannelKey } from "@prismshadow/penguin-library-http/user-channel";
import type { UserDraftsStore } from "@prismshadow/penguin-library-auth";
import { accountDrafts } from "@prismshadow/penguin-library-workspace/account-drafts";
import type { ServerEvent } from "../api/types.js";
import type { Channels } from "../hmr/capabilities.js";

/** The accounts' drafts, whose changes a user's open pages are told of. */
export const draftsOf = (store: UserDraftsStore, channels: Channels) =>
  accountDrafts(store, (userId, drafts) => {
    const event: ServerEvent = { type: "drafts_changed", drafts };
    channels.get(userChannelKey(userId)).publish(event, "server_event");
  });
