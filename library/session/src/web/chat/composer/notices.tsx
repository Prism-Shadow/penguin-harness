/**
 * What stands over the message box: notices about the context and a goal's missing plugin, what will
 * happen to a file this model can't take, and the messages on their way into the run.
 */
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { TriangleAlertIcon } from "lucide-react";
import type { ModelRefDto, PendingSteeringInfo } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Button,
  Item,
  ItemContent,
  ItemDescription,
  MotionItem,
  Spinner,
  cn,
} from "@prismshadow/penguin-kit";
import { S, humanizeTokens, type WaitingFollowUp } from "@prismshadow/penguin-web/internal";

import { composerNotice } from "../composer-notice";
import type { GoalPluginStatus } from "../goal-plugin-gate";
import { GoalIcon } from "../goal-use";
import { Presence } from "../presence";
import {
  QueuedList,
  QueuedMessageLine,
  QueuedMessages,
  QueuedSteering,
  queuedWords,
} from "../queued-steering";
import { RefusedHandoffDetails, RefusedHandoffNotice } from "../refused-handoff-notice";
import type { ChatInputProps } from "./props";

/** The notices put down in this tab: a fault that is still there after a reload is said again. */
const dismissed = new Set<string>();

type Attention = ReturnType<typeof composerNotice>;

/** The notice about the context that stands over the box now, and what puts it down. */
export function useAttention(
  facts: Omit<Parameters<typeof composerNotice>[0], "dismissed"> & { model: ModelRefDto | null },
  running: boolean,
): { attention: Attention; dismiss: (key: string) => void } {
  const [, setDismissals] = useState(0);
  const raised = composerNotice({ ...facts, dismissed });
  // When the model's window is learned only after the conversation has been drawn, a notice about it
  // would push the text the reader has begun: it waits for the next visit or the next run.
  const isKnown = facts.contextWindow !== undefined && facts.compactionLimit !== undefined;
  const isKnownRef = useRef(isKnown);
  isKnownRef.current = isKnown;
  const [learnedLate, setLearnedLate] = useState(false);
  useLayoutEffect(() => {
    // Each time the conversation comes on screen, its page kept alive or not.
    setLearnedLate(!isKnownRef.current);
    return () => setLearnedLate(false);
  }, []);
  const [wasRunning, setWasRunning] = useState(running);
  if (running !== wasRunning) {
    setWasRunning(running);
    if (running) setLearnedLate(false);
  }
  return {
    attention: raised?.kind === "window" && learnedLate ? null : raised,
    dismiss: (key) => {
      dismissed.add(key);
      setDismissals((n) => n + 1);
    },
  };
}

/** A quiet line over the box, a row like the queued messages'. */
function BoxHint({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <Presence show={show} className="flow-root">
      <Item size="xs" variant="outline" className="mb-2">
        <ItemContent>
          <ItemDescription>{children}</ItemDescription>
        </ItemContent>
      </Item>
    </Presence>
  );
}

export interface NoticeActions extends Pick<
  ChatInputProps,
  "onChangeCompactionLimit" | "onOpenAgentSettings" | "onShowRefusal"
> {
  installGoal: () => void;
  dismiss: (key: string) => void;
  backToText: () => void;
  recallSteering?: ((id: string) => void) | undefined;
  interruptSteering?: ((id: string) => void) | undefined;
  recallFollowUp?: ((id: string) => void) | undefined;
  interruptFollowUp?: ((id: string) => void) | undefined;
}

function AttentionNotice({
  attention,
  actions,
}: {
  attention: NonNullable<Attention>;
  actions: NoticeActions;
}) {
  const isRefused = attention.kind === "refused";
  return (
    <Alert variant="warning" className="mb-2">
      <TriangleAlertIcon />
      <AlertTitle>
        {isRefused ? S.chat.contextRefusedHandoff.title : S.chat.contextWindowUnderThresholdTitle}
      </AlertTitle>
      <AlertDescription className="break-keep">
        {isRefused ? (
          <RefusedHandoffNotice />
        ) : (
          S.chat.contextWindowUnderThreshold(
            humanizeTokens(attention.window),
            humanizeTokens(attention.threshold),
            humanizeTokens(attention.startsAt),
          )
        )}
      </AlertDescription>
      <AlertAction>
        {!isRefused && (
          <Button
            size="sm"
            variant="outline"
            // A failure says so itself, and the notice stays. Someone who went on elsewhere before
            // the answer keeps the keyboard there.
            onClick={({ currentTarget }) =>
              actions.onChangeCompactionLimit?.(attention.startsAt).then(
                () => {
                  const at = document.activeElement;
                  if (at === currentTarget || at === document.body) actions.backToText();
                },
                () => {},
              )
            }
          >
            {S.chat.contextWindowUnderThresholdFix(humanizeTokens(attention.startsAt))}
          </Button>
        )}
        {isRefused && actions.onOpenAgentSettings && (
          <Button size="sm" variant="outline" onClick={actions.onOpenAgentSettings}>
            {S.chat.contextWindowUnderThresholdAction}
          </Button>
        )}
        {isRefused && <RefusedHandoffDetails onDetails={actions.onShowRefusal} />}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            actions.dismiss(attention.key);
            actions.backToText();
          }}
        >
          {S.chat.contextWindowUnderThresholdDismiss}
        </Button>
      </AlertAction>
    </Alert>
  );
}

export const ComposerNotices = memo(function ComposerNotices({
  attention,
  goalGate,
  picturesAsFiles,
  soundAsFile,
  switchBlocked,
  pendingSteering,
  pendingFollowUps,
  queuedFollowUps,
  steerPending,
  queueHeld,
  actions,
}: {
  attention: Attention;
  /** The state of a goal's plugin while goal mode is on, else null. */
  goalGate: GoalPluginStatus | null;
  picturesAsFiles: boolean;
  soundAsFile: boolean;
  /** A staged model waits for the run to end. */
  switchBlocked: boolean;
  pendingSteering: readonly PendingSteeringInfo[];
  pendingFollowUps: readonly WaitingFollowUp[];
  queuedFollowUps: number;
  /** A subagent has not shown the last message sent into its run yet. */
  steerPending: boolean;
  /** A queued message is being taken back, or one is on its way out of the box: the rows wait. */
  queueHeld: boolean;
  actions: NoticeActions;
}) {
  const queued = [...pendingSteering, ...pendingFollowUps];
  return (
    <>
      <Presence show={attention !== null} className="flow-root">
        {attention !== null && <AttentionNotice attention={attention} actions={actions} />}
      </Presence>
      <Presence show={goalGate === "missing" || goalGate === "installing"} className="flow-root">
        <Alert variant="warning" role="status" className="mb-2">
          <GoalIcon />
          <AlertDescription>{S.chat.goalPluginMissing}</AlertDescription>
          <AlertAction>
            <Button
              size="sm"
              variant="outline"
              disabled={goalGate === "installing"}
              onClick={actions.installGoal}
            >
              {goalGate === "installing" && <Spinner />}
              {S.chat.goalPluginInstall}
            </Button>
          </AlertAction>
        </Alert>
      </Presence>
      <BoxHint show={picturesAsFiles}>{S.chat.imagesAsPathHint}</BoxHint>
      <BoxHint show={soundAsFile}>{S.chat.audioAsFileHint}</BoxHint>
      <BoxHint show={switchBlocked}>{S.chat.modelSwitchBusyHint}</BoxHint>
      <Presence show={queued.length > 0} className="flow-root">
        <QueuedMessages ids={queued.map((p) => p.id)}>
          <QueuedSteering
            items={pendingSteering}
            disabled={queueHeld}
            {...(actions.recallSteering && { onRecall: actions.recallSteering })}
            {...(actions.interruptSteering && { onInterrupt: actions.interruptSteering })}
          />
          <QueuedList
            className={cn(pendingSteering.length > 0 && pendingFollowUps.length > 0 && "mt-1")}
          >
            {pendingFollowUps.map((p) => (
              <MotionItem key={p.id} render={<li />}>
                <QueuedMessageLine
                  status={p.interrupt ? S.chat.interruptQueuedStatus : S.chat.followUpQueuedStatus}
                  {...queuedWords(p)}
                  disabled={queueHeld || p.starting === true}
                  {...(actions.recallFollowUp && {
                    onRecall: () => actions.recallFollowUp!(p.id),
                  })}
                  {...(actions.interruptFollowUp &&
                    !p.interrupt && { onInterrupt: () => actions.interruptFollowUp!(p.id) })}
                />
              </MotionItem>
            ))}
          </QueuedList>
        </QueuedMessages>
      </Presence>
      <BoxHint show={steerPending}>{S.chat.steerQueuedIndicator}</BoxHint>
      <BoxHint show={pendingFollowUps.length === 0 && queuedFollowUps > 0}>
        {S.chat.followUpQueuedChip(queuedFollowUps)}
      </BoxHint>
    </>
  );
});
