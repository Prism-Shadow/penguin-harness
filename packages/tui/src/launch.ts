/**
 * Serialized turn-launch and external-run controller for `runTui`.
 *
 * Ensures lazy Session creation, initial resume subscription, messages, `/goal`, `/compact`,
 * `/switch-model`, and Session/Agent switches never race each other, clears `"connecting"`
 * activity overrides as soon as the server reports busy, shares start/settle bookkeeping across
 * all turn types, and detaches stale/leaving sessions so delayed creates never leak SSE streams.
 */
import type { TaskCreateResponse } from "@prismshadow/penguin-server/api";
import { ApiError, type Messages } from "@prismshadow/penguin-server/cli";
import { abortSessionTurn } from "@prismshadow/penguin-cli-runtime/interactive/approval";
import type { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import type { BusySendMode, TurnOutcome } from "@prismshadow/penguin-cli-runtime/interactive/types";
import {
  formatModelLabel,
  type ModelTarget,
} from "@prismshadow/penguin-cli-runtime/switch-model-command";
import type { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { activeModelTarget } from "./chrome.js";
import type { TuiCopy } from "./copy.js";
import type { NoticeTone, ScreenActivity } from "./screen/types.js";

interface Deferred<T = void> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

function createDeferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

export interface LaunchControllerDeps {
  readonly t: Messages;
  readonly copy: TuiCopy;
  readonly closing: Promise<void>;
  readonly getSession: () => InteractiveSession;
  readonly getTranscript: () => Transcript;
  readonly getGeneration: () => number;
  readonly isLeaving: () => boolean;
  readonly isApprovalActive: () => boolean;
  readonly addNotice: (text: string, tone?: NoticeTone) => void;
  readonly addErrorNotice: (err: unknown) => void;
  readonly restoreDraftIfEmpty: (text: string) => boolean;
  readonly syncScreen: () => void;
}

export interface LaunchController {
  enqueue(task: () => Promise<void>): Promise<void>;
  isBusy(): boolean;
  getActivityOverride(): ScreenActivity | null;
  onBusy(controller: InteractiveSession): void;
  onTranscriptIdle(): void;
  resetState(): void;
  followExternalRun(gen: number): void;
  startMessageTurn(text: string, busyMode: BusySendMode, gen: number): Promise<void>;
  startGoalTurn(
    objective: string,
    budget: number,
    rawCommandText: string,
    gen: number,
  ): Promise<void>;
  runCompactTurn(gen: number): Promise<void>;
  runSwitchModel(target: ModelTarget, gen: number): Promise<void>;
  requestInterrupt(): void;
}

/** Coordinates turn execution, launch serialization, external run following, and single-shot abort. */
export function createLaunchController(deps: LaunchControllerDeps): LaunchController {
  let launchTail: Promise<void> = Promise.resolve();
  let ownTurnActive = false;
  let followingExternal = false;
  let abortSentForRun = false;
  let activityOverride: ScreenActivity | null = null;
  let startSignal: Deferred<void> | null = null;

  const isBusy = (): boolean =>
    deps.getSession().busy ||
    ownTurnActive ||
    activityOverride !== null ||
    deps.getTranscript().status !== "idle";

  const enqueue = (task: () => Promise<void>): Promise<void> => {
    const run = async (): Promise<void> => {
      if (deps.isLeaving()) return;
      await task();
    };
    const next = launchTail.then(run, run);
    launchTail = next.catch(() => undefined);
    return next;
  };

  const resetState = (): void => {
    ownTurnActive = false;
    followingExternal = false;
    abortSentForRun = false;
    activityOverride = null;
    startSignal?.resolve();
    startSignal = null;
  };

  const reportPostResult = (text: string, res: TaskCreateResponse): void => {
    const transcript = deps.getTranscript();
    if (res.steered === true && transcript.pendingSteering.length === 0) {
      deps.addNotice(deps.t.steerQueued(text), "muted");
    } else if (res.queued === true && transcript.pendingFollowUps.length === 0) {
      deps.addNotice(deps.t.messageQueued(text), "muted");
    }
  };

  const handleTurnOutcome = (
    turnSession: InteractiveSession,
    outcome: TurnOutcome,
    rawText: string,
  ): void => {
    if (outcome.status === "completed") return;
    const kept = turnSession.consumeKeptMessage();
    if (outcome.status === "session_create_failed") {
      deps.addNotice(
        deps.t.error(
          outcome.error instanceof Error ? outcome.error.message : String(outcome.error),
        ),
        "error",
      );
      const restored = deps.restoreDraftIfEmpty(kept ?? rawText);
      deps.addNotice(
        restored
          ? deps.copy.notices.messageKeptInDraft
          : deps.copy.notices.messageKeptPreservedDraft,
        "warning",
      );
      return;
    }
    // Stream failures leave the old SessionView dead: detach so the next message re-joins cleanly.
    if (!(outcome.error instanceof ApiError)) {
      turnSession.detach();
    }
    if (outcome.messageKept && turnSession.session === null) {
      deps.getTranscript().reset();
    }
    deps.addErrorNotice(outcome.error);
    if (outcome.messageKept) {
      const restored = deps.restoreDraftIfEmpty(kept ?? rawText);
      deps.addNotice(
        restored
          ? deps.copy.notices.messageKeptInDraft
          : deps.copy.notices.messageKeptPreservedDraft,
        "warning",
      );
    }
  };

  const followExternalRun = (gen: number): void => {
    const turnSession = deps.getSession();
    if (followingExternal || deps.isLeaving() || gen !== deps.getGeneration()) return;
    if (!turnSession.view || !turnSession.busy) return;
    followingExternal = true;
    abortSentForRun = false;
    void turnSession
      .followCurrentRun(deps.closing)
      .catch((err: unknown) => {
        if (gen !== deps.getGeneration() || deps.isLeaving()) return;
        turnSession.detach();
        deps.addErrorNotice(err);
      })
      .finally(() => {
        if (deps.isLeaving() || turnSession !== deps.getSession()) {
          turnSession.detach();
        }
        if (gen === deps.getGeneration()) {
          followingExternal = false;
          abortSentForRun = false;
          if (!deps.isLeaving()) {
            deps.syncScreen();
          }
        }
      });
  };

  const onBusy = (controller: InteractiveSession): void => {
    if (deps.isLeaving() || controller !== deps.getSession()) {
      controller.detach();
      return;
    }
    if (activityOverride?.status === "connecting") {
      activityOverride = null;
    }
    startSignal?.resolve();
    startSignal = null;
    if (!ownTurnActive) {
      followExternalRun(deps.getGeneration());
    }
    deps.syncScreen();
  };

  const launchManagedTurn = async (opts: {
    readonly gen: number;
    readonly initialActivity: ScreenActivity;
    readonly execute: (turnSession: InteractiveSession, markStarted: () => void) => Promise<void>;
    readonly onError?: (err: unknown, turnSession: InteractiveSession) => void;
  }): Promise<void> => {
    const { gen, initialActivity, execute, onError } = opts;
    const turnSession = deps.getSession();
    const started = createDeferred<void>();
    startSignal = started;
    ownTurnActive = true;
    abortSentForRun = false;
    activityOverride = initialActivity;
    deps.syncScreen();

    const turnPromise = execute(turnSession, () => started.resolve())
      .catch((err: unknown) => {
        if (gen !== deps.getGeneration() || deps.isLeaving()) return;
        if (onError) {
          onError(err, turnSession);
        } else {
          turnSession.detach();
          deps.addErrorNotice(err);
        }
      })
      .finally(() => {
        if (deps.isLeaving() || turnSession !== deps.getSession()) {
          turnSession.detach();
        }
        if (gen === deps.getGeneration()) {
          ownTurnActive = false;
          abortSentForRun = false;
          activityOverride = null;
        }
        if (startSignal === started) startSignal = null;
        started.resolve();
        if (gen === deps.getGeneration() && !deps.isLeaving()) {
          deps.syncScreen();
          if (deps.getSession().busy) followExternalRun(gen);
        }
      });

    // Hold the launch lock only until the Session exists and the turn starts (or fails),
    // so mid-run steering, follow-ups, and Esc abort remain immediately responsive.
    await Promise.race([started.promise, turnPromise]);
  };

  const sendBusyMessage = async (
    text: string,
    busyMode: BusySendMode,
    gen: number,
  ): Promise<void> => {
    const turnSession = deps.getSession();
    try {
      const response = await turnSession.postMessage(text, {
        promptHooks: [...turnSession.composerModes],
        busyMode,
      });
      if (gen !== deps.getGeneration() || deps.isLeaving()) return;
      reportPostResult(text, response);
      deps.syncScreen();
    } catch (err) {
      if (gen !== deps.getGeneration() || deps.isLeaving()) return;
      deps.addErrorNotice(err);
      deps.restoreDraftIfEmpty(text);
    }
  };

  const startMessageTurn = async (
    text: string,
    busyMode: BusySendMode,
    gen: number,
  ): Promise<void> => {
    if (gen !== deps.getGeneration() || deps.isLeaving()) return;
    const session = deps.getSession();
    if (session.session !== null && (session.busy || ownTurnActive)) {
      await sendBusyMessage(text, busyMode, gen);
      return;
    }

    await launchManagedTurn({
      gen,
      initialActivity: {
        status: "connecting",
        label: deps.copy.notices.connectingSession,
        interruptible: false,
      },
      execute: async (turnSession, markStarted) => {
        const outcome = await turnSession.executeMessageTurn(text, deps.closing, {
          busyMode,
          onPostResult: (res) => {
            if (gen !== deps.getGeneration() || deps.isLeaving()) return;
            if (activityOverride?.status === "connecting") {
              activityOverride = null;
            }
            reportPostResult(text, res);
            markStarted();
            deps.syncScreen();
          },
        });
        if (gen !== deps.getGeneration() || deps.isLeaving()) return;
        handleTurnOutcome(turnSession, outcome, text);
      },
    });
  };

  const startGoalTurn = async (
    objective: string,
    budget: number,
    rawCommandText: string,
    gen: number,
  ): Promise<void> => {
    if (gen !== deps.getGeneration() || deps.isLeaving()) return;
    if (isBusy()) {
      deps.addNotice(deps.copy.notices.busyCannotRun("/goal"), "warning");
      deps.restoreDraftIfEmpty(rawCommandText);
      return;
    }

    await launchManagedTurn({
      gen,
      initialActivity: {
        status: "connecting",
        label: deps.copy.notices.connectingSession,
        interruptible: false,
      },
      execute: async (turnSession) => {
        const outcome = await turnSession.executeGoalTurn(
          objective,
          budget,
          rawCommandText,
          deps.closing,
        );
        if (gen !== deps.getGeneration() || deps.isLeaving()) return;
        handleTurnOutcome(turnSession, outcome, rawCommandText);
      },
    });
  };

  const runCompactTurn = async (gen: number): Promise<void> => {
    if (gen !== deps.getGeneration() || deps.isLeaving()) return;
    if (isBusy()) {
      deps.addNotice(deps.copy.notices.busyCannotRun("/compact"), "warning");
      return;
    }
    if (deps.getSession().session === null) {
      deps.addNotice(deps.t.chatNoConversation(), "muted");
      return;
    }

    await launchManagedTurn({
      gen,
      initialActivity: { status: "compacting", interruptible: true },
      execute: async (turnSession) => {
        const outcome = await turnSession.compact(deps.closing);
        if (gen !== deps.getGeneration() || deps.isLeaving()) return;
        if (outcome.kind === "nothing") {
          deps.addNotice(deps.t.compactNothing(), "muted");
        }
      },
      onError: (err, turnSession) => {
        if (!(err instanceof ApiError)) turnSession.detach();
        deps.addErrorNotice(err);
      },
    });
  };

  const runSwitchModel = async (target: ModelTarget, gen: number): Promise<void> => {
    if (gen !== deps.getGeneration() || deps.isLeaving()) return;
    const session = deps.getSession();
    if (session.session === null) {
      const outcome = session.prepareSwitchModelCommand({ ok: true, target });
      if (outcome.kind === "held") {
        deps.addNotice(deps.t.switchModelHeld(outcome.label), "info");
        if (outcome.readinessNotice !== null) {
          deps.addNotice(outcome.readinessNotice, "warning");
        }
        deps.syncScreen();
      }
      return;
    }
    if (isBusy()) {
      deps.addNotice(deps.t.switchModelBusy(), "warning");
      return;
    }
    const current = activeModelTarget(session);
    if (current && current.provider === target.provider && current.modelId === target.modelId) {
      deps.addNotice(
        deps.copy.notices.modelAlreadyCurrent(formatModelLabel(target.provider, target.modelId)),
        "muted",
      );
      return;
    }

    await launchManagedTurn({
      gen,
      initialActivity: {
        status: "compacting",
        label: deps.copy.notices.switchingModel,
        interruptible: true,
      },
      execute: async (turnSession) => {
        const outcome = await turnSession.switchModel(target, deps.closing);
        if (gen !== deps.getGeneration() || deps.isLeaving()) return;
        if (outcome.kind === "refused") {
          deps.addNotice(outcome.message, "warning");
        } else if (outcome.changed) {
          deps.addNotice(
            deps.t.switchModelDone(outcome.previousLabel, outcome.currentLabel),
            "success",
          );
        }
      },
      onError: (err, turnSession) => {
        if (!(err instanceof ApiError)) turnSession.detach();
        deps.addErrorNotice(err);
      },
    });
  };

  const requestInterrupt = (): void => {
    if (deps.isLeaving() || deps.isApprovalActive() || abortSentForRun) return;
    const session = deps.getSession();
    if (session.abortActiveTurn()) {
      abortSentForRun = true;
      deps.addNotice(deps.t.taskInterrupted(), "warning");
      return;
    }
    if (session.session !== null && (session.busy || deps.getTranscript().status !== "idle")) {
      abortSentForRun = true;
      void abortSessionTurn(session.client, session.session.sessionId);
      deps.addNotice(deps.t.taskInterrupted(), "warning");
    }
  };

  return {
    enqueue,
    isBusy,
    getActivityOverride: () => activityOverride,
    onBusy,
    onTranscriptIdle: () => {
      abortSentForRun = false;
    },
    resetState,
    followExternalRun,
    startMessageTurn,
    startGoalTurn,
    runCompactTurn,
    runSwitchModel,
    requestInterrupt,
  };
}
