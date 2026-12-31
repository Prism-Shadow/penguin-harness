/**
 * The line above the composer that offers a plugin to an Agent without it:
 * `ChatModule.pluginOffers`' words in the shared notice, with one button and Not now.
 *
 * - It shows when the plugin's server module is listed for the Project and running, the Agent
 *   lacks its Skill, and either the Project got the plugin after the Agent was made or the Agent
 *   has the Skill the plugin replaces; and this account has not closed the offer for this Agent
 *   (lib/plugin-offers.ts). Whatever cannot be told is not offered.
 * - Nothing is written to the Agent before the click. The click is the ordinary plugin
 *   installation, for this Agent only. The server takes the replaced Skill away in the same
 *   request, once the installation has succeeded, and answers where its zip is, which the toast
 *   says.
 * - It is one notice: of several plugins the first to be offered shows, and the composer draws it
 *   only while nothing else stands above the text box.
 */
import { useEffect } from "react";
import type { ReactElement } from "react";
import { createStore } from "zustand/vanilla";
import { useStore } from "zustand/react";
import { ICONS, Notice } from "@prismshadow/penguin-ui";
import {
  S,
  closePluginOffer,
  contributionShown,
  getAgentPlugins,
  getAgentSkillDigest,
  installWithModules,
  pluginOfferNoticeId,
  pluginOffers,
  toastApiError,
  toastInstall,
  useLocale,
  useMachines,
  useModuleGates,
  useNoticeDismissed,
} from "@prismshadow/penguin-web/internal";
import type { InstallTarget, OfferedPlugin } from "@prismshadow/penguin-web/internal";
import { machineRestartNeeded } from "./machine-away";

/** What the offer would do to the Agent: add the plugin, or put it in the place of a Skill. */
type Change = { replaces: null } | { replaces: string; edited: boolean };

/** The change `offer` makes to the Agent whose plugins these are; null when it is not to be made. */
async function changeOf(
  { projectId, agentId, machineId }: InstallTarget,
  offer: OfferedPlugin,
): Promise<Change | null> {
  const lists = await getAgentPlugins(projectId, agentId, machineId);
  const has = (name: string) => lists.skills.some((skill) => skill.name === name);
  const module = lists.modules?.find((m) => m.plugin === offer.plugin);
  if (has(offer.skill) || module?.state !== "running" || !module.listed) return null;
  const old = offer.words.replaces;
  if (old !== undefined && has(old.skill)) {
    const { digest } = await getAgentSkillDigest(projectId, agentId, old.skill, machineId);
    return { replaces: old.skill, edited: !old.released.includes(digest) };
  }
  return lists.newerPlugins?.includes(offer.plugin) === true ? { replaces: null } : null;
}

/** Per notice id: what is offered to the Agent, null for nothing, and whether it is being done. */
type Answer = { change: Change | null; adding: boolean };
const answers = createStore<Record<string, Answer>>(() => ({}));
const setAnswer = (id: string, change: Change | null, adding = false) =>
  answers.setState({ [id]: { change, adding } });

export function PluginOfferNotice(props: {
  target: InstallTarget;
  agentName: string;
  /** The conversation has begun: the plugin works from the next one. */
  begun: boolean;
}): ReactElement | null {
  useModuleGates();
  const machines = useMachines();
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
  const id = pluginOfferNoticeId(target, offer.plugin);
  const closed = useNoticeDismissed(id, []);
  const answer = useStore(answers, (all) => all[id]);
  const { locale } = useLocale();

  useEffect(() => {
    // Settled in this tab: an Agent that has it and then has it no more had it removed.
    const known = answers.getState()[id];
    if (closed !== false || known?.change === null || known?.adding === true) return;
    let stale = false;
    changeOf(target, offer).then(
      (change) => {
        if (stale || answers.getState()[id]?.adding === true) return;
        setAnswer(id, change);
      },
      // Unreadable: nothing is offered, and the next time the chat opens asks again.
      () => undefined,
    );
    return () => {
      stale = true;
    };
    // `id` names the target and the plugin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, closed]);

  if (closed === true || answer?.change === null) {
    return <FirstOffer target={target} agentName={agentName} begun={begun} offers={rest} />;
  }
  if (closed === null || answer === undefined) return null;

  const { change, adding } = answer;
  const words = S.chat.pluginOffer;
  const title = offer.words.title(locale);
  const add = async () => {
    setAnswer(id, change, true);
    try {
      const { lists, modules } = await installWithModules(
        target,
        [offer.plugin],
        change.replaces ?? undefined,
      );
      const said = words.added(title, agentName, begun);
      const saved = lists.replaced;
      toastInstall(
        saved === undefined ? said : words.withCopy(said, saved.skill, saved.savedAs),
        offer.plugin,
        modules,
      );
      setAnswer(id, null);
      closePluginOffer(target, { plugin: offer.plugin });
    } catch (err) {
      toastApiError(err);
      setAnswer(id, change);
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
        disabled: adding,
        onClick: () => closePluginOffer(target, { plugin: offer.plugin }),
      }}
      action={{
        label: change.replaces === null ? words.add : words.replace,
        busy: adding,
        onClick: () => void add(),
      }}
    >
      {offer.words.promise(locale)}
      {change.replaces === null
        ? words.adds(title, begun)
        : words.replaces(title, change.replaces, begun, change.edited)}
    </Notice>
  );
}
