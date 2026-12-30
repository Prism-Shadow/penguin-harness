/**
 * The plugins the chat offers to Agents made before them (`ChatModule.pluginOffers`), as the chat
 * module recorded them at boot, and what closes an offer for good.
 *
 * An offer is closed for one Agent and one account, in the record every closed notice is kept in
 * (notice-dismissals.ts), so it holds in every browser of that account. Three things close it: the
 * user turns it down, accepts it, or removes the plugin from the Agent in the Web App. An uninstall
 * leaves nothing on the Agent that says it ever had the plugin, so the removal is noted here.
 */
import type { PluginOffer } from "@prismshadow/penguin-web-plugin";
import { dismissNotice } from "./notice-dismissals";
import type { InstallTarget } from "./agent-plugin-install";

export interface OfferedPlugin {
  /** The library plugin's name. */
  plugin: string;
  /** The Skill whose presence says that an Agent has it. */
  skill: string;
  words: PluginOffer;
  /** The contributing web module. */
  from: string;
}

let offered: readonly OfferedPlugin[] = [];

/** The chat module's side: the contributed offers, in order. */
export function setPluginOffers(next: readonly OfferedPlugin[]): void {
  offered = next;
}

export function pluginOffers(): readonly OfferedPlugin[] {
  return offered;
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
  for (const offer of offered) {
    const same = "plugin" in which ? offer.plugin === which.plugin : offer.skill === which.skill;
    if (same) dismissNotice(pluginOfferNoticeId(target, offer.plugin), []);
  }
}
