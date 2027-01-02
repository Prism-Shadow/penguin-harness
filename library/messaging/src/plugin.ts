import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { MessagingBindings, MessagingConversations } from "./messaging.js";
import { MessagingBindingsRepo } from "./repos/messaging-bindings.js";
import { MessagingConversationsRepo } from "./repos/messaging-conversations.js";
import { MessagingHubModule } from "./runtime-module.js";
import { MessagingSchema } from "./schema.js";

/** Messaging channel bindings and conversation state repositories. */
@Module({
  children: [MessagingBindingsRepo, MessagingConversationsRepo],
  exports: [MessagingBindings, MessagingConversations],
})
export class MessagingStoreModule {}

export default { modules: [MessagingSchema, MessagingStoreModule, MessagingHubModule] } satisfies Plugin;
