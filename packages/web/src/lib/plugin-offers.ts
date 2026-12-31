/**
 * The plugins the chat offers to Agents without them (`ChatModule.pluginOffers`), as the chat
 * module recorded them at boot, and what closes an offer for good.
 *
 * An offer is closed for one Agent and one account, in the record every closed notice is kept in
 * (notice-dismissals.ts), so it holds in every browser of that account. Three things close it: the
 * user turns it down, accepts it, or removes the plugin from the Agent in the Web App. An uninstall
 * leaves nothing on the Agent that says it ever had the plugin, so the removal is noted here.
 */
import type { PluginOffer, PluginOfferData } from "@prismshadow/penguin-web-plugin";
import { dismissNotice } from "./notice-dismissals";
import type { InstallTarget } from "./agent-plugin-install";

export interface OfferedPlugin extends PluginOfferData {
  words: PluginOffer;
  /** The contributing web module. */
  from: string;
}

let builtIn: readonly OfferedPlugin[] = [];
let atRunTime: readonly OfferedPlugin[] = [];

/** The chat module's side: the offers of the web modules this build carries. */
export function setPluginOffers(next: readonly OfferedPlugin[]): void {
  builtIn = next;
}

/** The offers of the plugins loaded at run time. */
export function setRuntimePluginOffers(next: readonly OfferedPlugin[]): void {
  atRunTime = next;
}

/** All of them, in order. */
export function pluginOffers(): readonly OfferedPlugin[] {
  return [...builtIn, ...atRunTime].sort((a, b) => a.order - b.order);
}

/** The id of the notice that offers `plugin` to the Agent. */
export function pluginOfferNoticeId(target: InstallTarget, plugin: string): string {
  return ["plugin-offer", plugin, target.machineId ?? "", target.projectId, target.agentId].join(
    ":",
  );
}

/** Never offers it to the Agent again, for this account; nothing for a plugin nobody offers. */
export function closePluginOffer(
  target: InstallTarget,
  which: { plugin: string } | { skill: string },
): void {
  for (const offer of pluginOffers()) {
    const same = "plugin" in which ? offer.plugin === which.plugin : offer.skill === which.skill;
    if (same) dismissNotice(pluginOfferNoticeId(target, offer.plugin), []);
  }
}
