/** Floe offered in the chat to Agents made before it (`ChatModule.pluginOffers`). */
import type { PluginOffer } from "@prismshadow/penguin-web-plugin";
import { S } from "./strings";

export const floeOffer: PluginOffer = {
  title: () => S.offer.title,
  promise: () => S.offer.promise,
};
