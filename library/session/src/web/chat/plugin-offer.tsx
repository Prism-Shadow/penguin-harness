/**
 * The line above the composer that offers a plugin to an Agent made before it (PRFC-0051):
 * `ChatModule.pluginOffers`' words in the shared notice, with Add and Not now.
 *
 * - It shows when the Project got the plugin after the Agent was made, the Agent lacks it, its
 *   server module is listed for the Project and running, and this account has not closed the offer
 *   for this Agent (lib/plugin-offers.ts). Whatever cannot be told is not offered.
 * - Nothing is written to the Agent before the click. Add is the ordinary plugin installation,
 *   for this Agent only.
 * - A new user's guide has the first word (`WebAppModule.firstRunGuides`): nothing is offered until
 *   it is finished or closed.
 * - It is one notice: of several plugins the first to be offered shows, and the composer draws it
 *   only while nothing else stands above the text box.
 */
import { useEffect } from "react";
import type { ReactElement } from "react";
import { createStore } from "zustand/vanilla";
import { useStore } from "zustand/react";
import type { AgentPluginsInstallResponse } from "@prismshadow/penguin-library-plugin/types";
import { ICONS, Notice } from "@prismshadow/penguin-ui";
import {
  S,
  closePluginOffer,
  contributionShown,
  getAgentPlugins,
  installWithModules,
  pluginOfferNoticeId,
  pluginOffers,
  toastApiError,
  toastInstall,
  useFirstRunGuideStatus,
  useMachines,
  useModuleGates,
  useNoticeDismissed,
} from "@prismshadow/penguin-web/internal";
import type { InstallTarget, OfferedPlugin } from "@prismshadow/penguin-web/internal";
import { machineRestartNeeded } from "./machine-away";

/** Whether the Agent whose plugins these are is one to offer `offer` to. */
export function lacksNewerPlugin(
  lists: AgentPluginsInstallResponse,
  offer: Pick<OfferedPlugin, "plugin" | "skill">,
): boolean {
  const module = lists.modules?.find((m) => m.plugin === offer.plugin);
  return (
    lists.newerPlugins?.includes(offer.plugin) === true &&
    !lists.skills.some((skill) => skill.name === offer.skill) &&
    module?.state === "running" &&
    module.listed
  );
}

/** Per notice id: the Agent is to be offered the plugin, is not, or is being given it. */
type Answer = "offer" | "none" | "adding";
const answers = createStore<Record<string, Answer>>(() => ({}));
const setAnswer = (id: string, answer: Answer) => answers.setState({ [id]: answer });

export function PluginOfferNotice(props: {
  target: InstallTarget;
  agentName: string;
  /** The conversation has begun: the plugin works from the next one. */
  begun: boolean;
}): ReactElement | null {
  useModuleGates();
  const machines = useMachines();
  const guide = useFirstRunGuideStatus();
  if (guide !== "idle") return null;
  const { machineId } = props.target;
  if (machineId !== null && machineRestartNeeded(machines.state, machineId) !== null) return null;
  const offers = pluginOffers().filter((offer) => contributionShown(offer.from));
  return <FirstOffer key={JSON.stringify(props.target)} {...props} offers={offers} />;
}

/** The first of `offers` that stands; each one that does not hands over to the next. */
function FirstOffer({
  offers,
  ...props
}: Parameters<typeof PluginOfferNotice>[0] & {
  offers: readonly OfferedPlugin[];
}): ReactElement | null {
  const [offer, ...rest] = offers;
  if (offer === undefined) return null;
  return <Offer key={offer.plugin} {...props} offer={offer} rest={rest} />;
}

function Offer({
  target,
  agentName,
  begun,
  offer,
  rest,
}: Parameters<typeof PluginOfferNotice>[0] & {
  offer: OfferedPlugin;
  rest: readonly OfferedPlugin[];
}): ReactElement | null {
  const { projectId, agentId, machineId } = target;
  const id = pluginOfferNoticeId(target, offer.plugin);
  const closed = useNoticeDismissed(id, []);
  const answer = useStore(answers, (all) => all[id]);

  useEffect(() => {
    // Settled in this tab: an Agent that has it and then has it no more had it removed.
    const known = answers.getState()[id];
    if (closed !== false || known === "none" || known === "adding") return;
    let stale = false;
    getAgentPlugins(projectId, agentId, machineId).then(
      (lists) => {
        if (stale || answers.getState()[id] === "adding") return;
        setAnswer(id, lacksNewerPlugin(lists, offer) ? "offer" : "none");
      },
      // Unreadable: nothing is offered, and the next time the chat opens asks again.
      () => undefined,
    );
    return () => {
      stale = true;
    };
  }, [id, closed, projectId, agentId, machineId, offer]);

  if (closed === true || answer === "none") {
    return <FirstOffer target={target} agentName={agentName} begun={begun} offers={rest} />;
  }
  if (closed === null || answer === undefined) return null;

  const words = S.chat.pluginOffer;
  const title = offer.words.title();
  const add = async () => {
    setAnswer(id, "adding");
    try {
      const { modules } = await installWithModules(target, [offer.plugin]);
      toastInstall(words.added(title, agentName, begun), offer.plugin, modules);
      setAnswer(id, "none");
      closePluginOffer(target, { plugin: offer.plugin });
    } catch (err) {
      toastApiError(err);
      setAnswer(id, "offer");
    }
  };
  return (
    <Notice
      tone="neutral"
      glyph={ICONS.puzzle}
      role="status"
      className="anim-fade mb-1"
      dismiss={{
        label: words.notNow,
        disabled: answer === "adding",
        onClick: () => closePluginOffer(target, { plugin: offer.plugin }),
      }}
      action={{ label: words.add, busy: answer === "adding", onClick: () => void add() }}
    >
      {words.line(offer.words.promise(), title, begun)}
    </Notice>
  );
}
