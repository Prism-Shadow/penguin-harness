/** What each step says, and where its button lands. */
import {
  currentDockScope,
  navigate,
  openChat,
  openModelSetup,
  openPanel,
  webLocale,
} from "@prismshadow/penguin-web-plugin";
import type { GuidePanelStep } from "@prismshadow/penguin-ui";
import type { GuideStep, GuideTarget } from "../types";
import { S } from "./strings";

/** The messaging panel's kind in the docks. */
const MESSAGING_PANEL = "messaging";
/** How long the conversation is waited for before its panel is given up on, ms. */
const PANEL_WAIT_MS = 5000;

const localized = (text: string, textZh: string | undefined): string =>
  webLocale() === "zh" ? (textZh ?? text) : text;

/** Opens a conversation with the step's message written; it is the reader who sends it. */
function openPrompt(target: GuideTarget | undefined): void {
  if (target?.prompt === undefined) {
    navigate("/chat/new");
    return;
  }
  openChat({
    text: localized(target.prompt.text, target.prompt.textZh),
    ...(target.agentId !== undefined ? { agentId: target.agentId } : {}),
    ...(target.skills !== undefined ? { skills: target.skills } : {}),
    ...(target.composerModes !== undefined ? { composerModes: target.composerModes } : {}),
  });
}

/** Opens a conversation, and its messaging panel once the docks are that conversation's. */
function openMessaging(sessionId: string): void {
  navigate(`/chat/${sessionId}`);
  const until = Date.now() + PANEL_WAIT_MS;
  const open = () => {
    if (currentDockScope() === sessionId) openPanel(MESSAGING_PANEL);
    else if (Date.now() < until) setTimeout(open, 50);
  };
  open();
}

const openMarket = (plugin: string | undefined) =>
  navigate(plugin === undefined ? "/plugins" : `/plugins?plugin=${encodeURIComponent(plugin)}`);

function copyOf(step: GuideStep): { description: string; action: string; run: () => void } {
  const { target } = step;
  switch (step.id) {
    case "model":
      return { ...S.steps.model, run: openModelSetup };
    case "message":
      return { ...S.steps.message, run: () => openPrompt(target) };
    case "evolve":
      if (step.state === "running" && target?.sessionId !== undefined) {
        const { sessionId } = target;
        return { ...S.steps.evolveRunning, run: () => navigate(`/chat/${sessionId}`) };
      }
      return target?.plugin !== undefined
        ? { ...S.steps.evolveInstall, run: () => openMarket(target.plugin) }
        : { ...S.steps.evolve, run: () => openPrompt(target) };
    case "app":
      return { ...S.steps.app, run: () => openMarket(target?.plugin) };
    case "customise": {
      const app = target?.app;
      return {
        description:
          app === undefined
            ? S.steps.customise.make
            : S.steps.customise.change(localized(app.title, app.titleZh)),
        action: S.steps.customise.action,
        run: () => openPrompt(target),
      };
    }
    case "messaging": {
      const sessionId = target?.sessionId;
      return sessionId === undefined
        ? { ...S.steps.messagingFirst, run: () => navigate("/chat/new") }
        : { ...S.steps.messaging, run: () => openMessaging(sessionId) };
    }
  }
}

/** What a step says after its name: that it is running, or how the self-evolution really ended. */
export const noteOf = (step: GuideStep): string | undefined =>
  step.state === "running"
    ? S.states.running
    : step.state === "done" && step.outcome != null
      ? S.outcomes[step.outcome]
      : undefined;

/** The step as the panel draws it. `leave` runs before its button takes the reader away. */
export function panelStep(
  step: GuideStep,
  on: { leave: () => void; skip: () => void },
): GuidePanelStep {
  const { description, action, run } = copyOf(step);
  const note = noteOf(step);
  return {
    id: step.id,
    title: S.titles[step.id],
    state: step.state,
    stateLabel: S.states[step.state],
    ...(note !== undefined ? { note } : {}),
    description,
    action: {
      label: action,
      onClick: () => {
        on.leave();
        run();
      },
    },
    ...(step.state === "todo" ? { onSkip: on.skip } : {}),
  };
}
