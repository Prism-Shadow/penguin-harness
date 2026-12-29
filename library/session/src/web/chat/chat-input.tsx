/**
 * The message box and the quiet row under it. The box is one line while its text fits one and
 * nothing is staged; more text, a file or a chip gives the text the whole width and the controls a
 * row under it. The row says where the message goes and what answers it (composer/details-row.tsx).
 *
 * This file holds the box's state and puts its parts together (composer/): sending
 * (use-send.ts), messages that come back (use-take-back.ts), slash commands (use-commands.ts), goal
 * mode (goal-budget.tsx), what outlives the page (use-box-memory.ts), and what is drawn over, in and
 * under the text. Where the box stands on its page is the page's business.
 *
 * `/agent` and `/model` in a conversation are staged as a chip: the send then opens a new chat for
 * that Agent, or goes on from this conversation on that model. One of the two at a time, and
 * neither together with goal mode.
 */
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { flushSync } from "react-dom";
import {
  PromptInput,
  PromptInputBody,
  PromptInputCover,
  PromptInputExpand,
  PromptInputHeader,
  PromptInputTextarea,
  useKitStrings,
} from "@prismshadow/penguin-kit";
import {
  COARSE_POINTER_QUERY,
  S,
  TEXT_ONLY_BOX,
  currentPlatform,
  isSendShortcut,
  onCommand,
  useAgentAvatarSrc,
  useKeepCornerClear,
  usePageSession,
  useSendShortcut,
  useSteerMode,
  type Chord,
  type ComposerReference,
} from "@prismshadow/penguin-web/internal";
import { ModelPickerModal, sameModelRef } from "@prismshadow/penguin-web/internal-hub";

import { stagedSendRoute } from "./agent-handoff";
import { isAudioFileName } from "./audio-clips";
import { useComposerAutoFocus } from "./composer-autofocus";
import { isStopAction, midRunAction } from "./composer-send";
import { AgentMenuList, SlashList } from "./composer/command-lists";
import { DetailsRow, type DetailsActions } from "./composer/details-row";
import { useGoalBudget } from "./composer/goal-budget";
import { ComposerNotices, useAttention, type NoticeActions } from "./composer/notices";
import { SkillPicker, ToolbarTip } from "./composer/plus-menu";
import type { ChatInputProps, HandedOver } from "./composer/props";
import { hintsFor, sendLabel } from "./composer/send-words";
import { StagedRow } from "./composer/staged-row";
import { ComposerToolbar } from "./composer/toolbar";
import {
  useBoxMemory,
  useBoxTray,
  useRememberBox,
  useSavedCaret,
  type BoxContent,
} from "./composer/use-box-memory";
import { useCommands } from "./composer/use-commands";
import { useFill } from "./composer/use-fill";
import { useIntake } from "./composer/use-intake";
import { usePickedSkills } from "./composer/use-picked-skills";
import { useBusy, useSend } from "./composer/use-send";
import { useStable } from "./composer/use-stable";
import { useSwitchTarget } from "./composer/use-switch-target";
import { useTakeBack } from "./composer/use-take-back";
import { useGoalPluginGate } from "./goal-plugin-gate";
import {
  caretOnFirstLine,
  caretOnLastLine,
  historyStepBack,
  historyStepForward,
  type HistoryStep,
} from "./input-history";
import { toggled } from "./prompt-modes";
import { mergeRestoredSkills } from "./recall-draft";
import type { RestoredMessage } from "./stopped-turn-content";
import { useTypeAhead } from "./type-ahead";
import { useDraftHeight } from "./use-draft-height";
import { useClipRecording } from "./voice/clip-recording";
import { joinSpoken, useDictation } from "./voice/dictation";
import { useImagesRead } from "../images-read";

export type { ComposerControl, HandedOver, ListRead } from "./composer/props";

const ESCAPE: Chord = { code: "Escape", mod: false, ctrl: false, alt: false, shift: false };
const NONE: readonly never[] = [];

/** Where the caret stands once new words are in the box. */
interface CaretAt {
  at: "start" | "end" | number;
  focus?: boolean;
}

export function ChatInput(props: ChatInputProps) {
  const {
    variant = "session",
    status,
    models,
    modelRef,
    agents,
    skills,
    switches,
    machineId,
    sessionId,
    agentsMachineId = null,
    audio = false,
    sendWaiting = false,
    sendChecking = false,
    resizableDraft = false,
    draftUploads,
    pendingSteering = NONE,
    pendingFollowUps = NONE,
    steeringDeliveredCount,
    onTextChange,
  } = props;
  const isSubagent = variant === "subagent";
  const running = status === "running";
  const compacting = status === "compacting";
  const isDraft = props.onChangeModel !== undefined;
  const avatarSrc = useAgentAvatarSrc();
  const kitStrings = useKitStrings();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const isRecording = useRef((): boolean => false);
  useKeepCornerClear(rootRef);

  // —— What is in the box ——
  const memory = useBoxMemory(sessionId, !isSubagent);
  const { saved } = memory;
  const [text, setText] = useState(() => saved?.text ?? props.initialText ?? "");
  const textRef = useRef(text);
  textRef.current = text;
  /** Where the caret is, for the word a slash begins; 0 without one, so that typing draws less. */
  const [caret, setCaret] = useState(0);
  const boxTray = useBoxTray(
    memory,
    draftUploads,
    isSubagent ? undefined : sessionId,
    props.onLeaveTray,
    isRecording,
  );
  const { tray } = boxTray;
  const staged = useSyncExternalStore(tray.subscribe, tray.getSnapshot);
  const { images, audio: clips, files } = staged;
  const [references, setReferences] = useState<ComposerReference[]>(() => [
    ...(saved?.references ?? draftUploads?.references ?? []),
  ]);
  useEffect(() => {
    if (draftUploads) draftUploads.references = references;
  }, [draftUploads, references]);
  const goal = useGoalBudget(
    {
      on: saved?.goalOn ?? props.initialGoal !== undefined,
      text:
        saved?.goalBudgetText ??
        (typeof props.initialGoal === "object" ? props.initialGoal.budget : ""),
    },
    props.onGoalChange,
    textareaRef,
  );
  const pick = useSwitchTarget(props, goal.on);
  const picked = usePickedSkills(props);
  const { selectedSkills, steeringSkills } = picked;

  const content = useRef<BoxContent>(null!);
  content.current = {
    text,
    references,
    selectedSkills,
    goalOn: goal.on,
    goalBudgetText: goal.text,
  };
  useRememberBox(memory, content, textareaRef);

  /** Puts `next` into the box and its stored draft, and the caret where `then` says. */
  const write = useCallback(
    (next: string, then?: CaretAt) => {
      setText(next);
      onTextChange?.(next);
      if (then === undefined) return;
      const caret = then.at === "end" ? next.length : then.at === "start" ? 0 : then.at;
      setCaret(caret);
      // The words are in the box only once React has drawn them.
      requestAnimationFrame(() => {
        const box = textareaRef.current;
        if (box === null) return;
        if (then.focus) box.focus();
        const at = then.at === "end" ? box.value.length : caret;
        box.setSelectionRange(at, at);
        if (then.at === "end") box.scrollTop = box.scrollHeight;
        else if (then.at === "start") box.scrollTop = 0;
      });
    },
    [onTextChange],
  );
  const focusBody = useCallback(() => textareaRef.current?.focus(), []);
  /**
   * After a press on a button that takes itself away: the keyboard goes on in the text. A tap
   * leaves the on-screen keyboard down.
   */
  const backToText = useCallback(() => {
    if (!window.matchMedia?.(COARSE_POINTER_QUERY).matches) focusBody();
  }, [focusBody]);

  const toggleGoal = (on: boolean) => {
    goal.toggle(on);
    if (!on) return;
    pick.drop();
    // A goal takes pictures and no files: the server refuses them.
    tray.removeFiles();
  };
  // —— What a press of Send does now ——
  const { busy, setBusy, isSlow } = useBusy();
  /** A message is about to leave the box: nothing is put in front of it, or sent, until it has. */
  const leaving = busy || sendWaiting;
  const hasText = text.trim().length > 0;
  const hasFiles = files.length > 0 || clips.length > 0;
  const hasContent =
    hasText ||
    images.length > 0 ||
    hasFiles ||
    references.length > 0 ||
    pick.isStaged ||
    selectedSkills.length > 0;
  const goalGate = useGoalPluginGate(props.goalPlugin ?? null, goal.on);
  const stagedRoute = stagedSendRoute({
    handoffTarget: pick.agent !== null,
    pendingModel: pick.model !== null,
    canSwitchModel: props.onSwitchModel !== undefined,
    sessionBusy: running || compacting,
  });
  const canSend =
    status === "idle" &&
    !leaving &&
    (!isDraft || props.modelsPending || models?.some((m) => sameModelRef(m, modelRef)) === true) &&
    // A goal needs an objective in words, and a budget that can be read; its editor may be open.
    (goal.on
      ? hasText && files.length === 0 && goal.value !== null && !goal.invalid && !goalGate.holdsSend
      : hasContent);
  const steerMode = useSteerMode();
  const followUpMode = steerMode === "followup" && props.onQueueFollowUp !== undefined;
  const interruptMode = steerMode === "interrupt" && props.onInterruptSend !== undefined;
  const midRun = midRunAction({
    sending: leaving,
    goalOn: goal.on,
    canSteerChannel: props.onSteer !== undefined,
    canQueueChannel: props.onQueueFollowUp !== undefined,
    canInterruptChannel: props.onInterruptSend !== undefined,
    followUpMode,
    interruptMode,
    stagedRoute,
    hasHandoffTarget: pick.agent !== null,
    hasPendingModel: pick.model !== null,
    hasText: hasText || steeringSkills.some((name) => selectedSkills.includes(name)),
    hasImages: images.length > 0,
    hasFiles,
    hasContent,
  });
  const stops = isStopAction(status, midRun);

  // A subagent's box says that a message is queued until the child's stream shows one more.
  const [steerPending, setSteerPending] = useState(false);
  const steerBaseline = useRef(0);
  useEffect(() => {
    if (steerPending && (!running || (steeringDeliveredCount ?? 0) > steerBaseline.current))
      setSteerPending(false);
  }, [steerPending, running, steeringDeliveredCount]);

  // —— Its lists and pickers ——
  const [modelsOpen, setModelsOpen] = useState(false);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const plusRef = useRef<HTMLButtonElement>(null);
  const commands = useCommands({
    text,
    textRef,
    caret,
    write,
    isOff:
      (running && props.onSteer === undefined) || busy || compacting || modelsOpen || agentsOpen,
    running,
    isSubagent,
    goalOn: goal.on,
    toggleGoal,
    onCompact: props.onCompact,
    models,
    modelsRead: props.modelsRead,
    openModels: props.onSwitchModel && (() => setModelsOpen(true)),
    agents,
    agentsRead: props.agentsRead,
    openAgents: props.onHandoff && (() => setAgentsOpen(true)),
    skills,
    toggleSkill: (name) => picked.toggle(name, running),
    switches,
  });
  const slashOpen = commands.matches.length > 0;
  // —— Sending, and what comes back ——
  const [expanded, setExpanded] = useState(false);
  const { send, sentBefore, clearSent, editedAt } = useSend({
    props,
    textareaRef,
    editorRef,
    content,
    memory,
    boxTray,
    goal: { ...goal, toggle: toggleGoal },
    setText,
    setReferences,
    setSelectedSkills: picked.setSelected,
    steeringSkills,
    setSteeringSkills: picked.setSteering,
    pick,
    collapse: () => setExpanded(false),
    leaving,
    setBusy,
    canSend,
    stagedRoute,
    midRun,
    commands,
    onSteered: () => {
      if (steeringDeliveredCount === undefined) return;
      steerBaseline.current = steeringDeliveredCount;
      setSteerPending(true);
    },
  });
  const { busyId, putBack, recall, interrupt } = useTakeBack({
    textareaRef,
    tray,
    text,
    goalOn: goal.on,
    dropGoal: () => toggleGoal(false),
    write: (text) => write(text, { at: "end", focus: true }),
    persistUi: memory.ui,
    onTextChange,
    leaving,
    returned: props.returned,
    returnedSteering: props.returnedSteering,
  });
  useComposerAutoFocus(textareaRef, props.autoFocus === true);
  const pageSession = usePageSession();
  const typedAhead = useRef({ isEmpty: true, send: async () => {} });
  typedAhead.current = { isEmpty: !hasContent, send };
  useTypeAhead(
    textareaRef,
    rootRef,
    sessionId ?? (props.autoFocus ? pageSession : null),
    (typed) => {
      if (typed === textRef.current) return;
      write(typed);
      setCaret(typed.length);
    },
    typedAhead,
  );
  useSavedCaret(memory, textareaRef, setCaret);

  const { fillPrompt, dialog: fillDialog } = useFill(textRef, skills, (text, names) => {
    picked.replace(names);
    // The first line of a long prompt is its beginning: the box shows that one.
    write(text, { at: "start", focus: true });
  });
  const control = useStable({
    fillPrompt,
    focus: focusBody,
    addReference: (reference: ComposerReference) => {
      setReferences((prev) => [...prev, reference]);
      requestAnimationFrame(focusBody);
    },
    restoreMessage: (message: RestoredMessage) => {
      if (leaving) return false;
      putBack(message);
      const installed = skills.map((s) => s.name);
      picked.add(
        mergeRestoredSkills({ selected: selectedSkills, restored: message.skills, installed }),
      );
      return true;
    },
    sentBefore,
    clearSent: (sent: Parameters<typeof clearSent>[0]) => clearSent(sent),
    handOver: (): HandedOver => {
      const isEmpty = tray.isEmpty && !isRecording.current();
      const given = {
        text: textRef.current,
        references,
        skills: selectedSkills,
        tray: isEmpty ? null : boxTray.give(),
      };
      picked.replace([], true);
      setReferences([]);
      // The box may go in the very commit that empties it, and leaves what stands here.
      content.current = { ...content.current, text: "", references: [] };
      write("");
      return given;
    },
  });
  useImperativeHandle(props.controlRef, () => control, [control]);

  const intake = useIntake({ tray, machineId, audio, goalOn: goal.on, isSubagent });

  // —— Voice ——
  const clipRecording = useClipRecording({
    onClip: () => (file) => tray.addAudio(file, "audio/wav"),
    onEnd: backToText,
  });
  isRecording.current = clipRecording.running;
  const dictation = useDictation({
    disabled: busy || clipRecording.active,
    insert: (spoken) => {
      const box = textareaRef.current;
      const current = box?.value ?? text;
      const start = box?.selectionStart ?? current.length;
      const { text: next, caret } = joinSpoken(current, start, box?.selectionEnd ?? start, spoken);
      write(next, { at: caret, focus: true });
    },
  });
  /** The microphone is on, or what it heard is on its way into the message: Send waits. */
  const capturing = dictation.active || clipRecording.active;

  // —— Keys ——
  const { tall, onResizeKey } = useDraftHeight(textareaRef, text, resizableDraft);
  const sendShortcut = useSendShortcut();
  const sends = (e: KeyboardEvent<HTMLTextAreaElement>) =>
    isSendShortcut(e.nativeEvent, sendShortcut, currentPlatform());
  /** Where the arrow keys are among the earlier messages; over once the text is another. */
  const historyAt = useRef<HistoryStep["nav"]>(null);
  useEffect(() => {
    if (historyAt.current && text !== historyAt.current.recalled) historyAt.current = null;
  }, [text]);
  /** The arrow keys go through earlier messages from the text's first and last line only. */
  const historyStep = ({ key, currentTarget }: KeyboardEvent<HTMLTextAreaElement>) => {
    const { selectionStart, selectionEnd } = currentTarget;
    const history = props.history ?? [];
    if (key === "ArrowUp" && caretOnFirstLine(text, selectionStart))
      return historyStepBack(history, historyAt.current, text);
    if (key === "ArrowDown" && caretOnLastLine(text, selectionEnd))
      return historyStepForward(history, historyAt.current, text);
    return null;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (onResizeKey(e)) return;
    if (capturing && sends(e)) return e.preventDefault();
    const { isComposing } = e.nativeEvent;
    if (slashOpen && (isComposing || commands.onKey(e))) return;
    const step = isComposing ? null : historyStep(e);
    if (step) {
      e.preventDefault();
      historyAt.current = step.nav;
      write(step.text, { at: "end" });
      return;
    }
    const { selectionStart, selectionEnd } = e.currentTarget;
    const atStart = selectionStart === 0 && selectionEnd === 0;
    if (e.key === "Backspace" && atStart && pick.isStaged) {
      e.preventDefault();
      pick.drop();
      return;
    }
    if (!sends(e)) return;
    e.preventDefault();
    // Held since it opened this conversation from its row, it wasn't meant for the draft here.
    if (!e.repeat) void send();
  };
  const onChange = (value: string, caret: number) => {
    // A mode's command and a space before the message turn the mode on; the message stays.
    const prefix = /^(\/[a-z][a-z0-9-]*)\s+/.exec(value);
    const mode = prefix && commands.all.find(({ cmd }) => cmd === prefix[1])?.modeName;
    if (mode && switches) {
      if (!switches.on.includes(mode)) switches.onChange([...switches.on, mode]);
      value = value.slice(prefix[0].length);
      caret = Math.max(0, caret - prefix[0].length);
    }
    setText(value);
    onTextChange?.(value, editedAt.current);
    editedAt.current = undefined;
    setCaret(value.includes("/") ? caret : 0);
    commands.onEdit(value, caret);
  };

  // —— What stands over the box, and in its place ——
  const coverNode = props.cover?.(hasContent) ?? null;
  const covered = coverNode !== null && coverNode !== false;
  useEffect(() => {
    if (covered) setExpanded(false);
  }, [covered]);
  // A search needs the conversation that the expanded box lies over.
  useEffect(() => {
    if (!expanded) return;
    const fold = () => {
      flushSync(() => setExpanded(false));
      return false;
    };
    const offs = [onCommand("find.open", fold), onCommand("find.all", fold)];
    return () => offs.forEach((off) => off());
  }, [expanded]);
  const { attention, dismiss } = useAttention(
    {
      sessionId,
      model: modelRef,
      refusalHandoff: props.refusalHandoff,
      contextWindow: props.contextWindow,
      compactionLimit: props.compactionLimit,
    },
    running,
  );
  // Read as soon as the modes are known, so the "+" menu opens with every icon in its place.
  useImagesRead(
    [...(switches?.modes ?? []), ...(switches?.offers ?? [])].flatMap(
      ({ icon }) => icon?.url ?? [],
    ),
  );
  const modesOn = useMemo(
    () =>
      goal.on ? [] : (switches?.modes ?? []).filter(({ name }) => switches!.on.includes(name)),
    [goal.on, switches],
  );
  const latestSwitches = useRef(switches);
  latestSwitches.current = switches;

  // The parts are drawn again for what they show, not for each letter typed.
  const flipSwitch = (name: string) => switches?.onChange(toggled(switches.on, name));
  const queued = <T,>(
    act: (id: string, ask: (id: string) => Promise<T>) => Promise<void>,
    ask: ((id: string) => Promise<T>) | undefined,
  ) => ask && ((id: string) => void act(id, ask));
  const noticeActions = useStable<NoticeActions>({
    onChangeCompactionLimit: props.onChangeCompactionLimit,
    onOpenAgentSettings: props.onOpenAgentSettings,
    onShowRefusal: props.onShowRefusal,
    installGoal: () => void goalGate.install(),
    dismiss,
    backToText,
    recallSteering: queued(recall, props.onRecallSteering),
    interruptSteering: queued(interrupt, props.onInterruptSteering),
    recallFollowUp: queued(recall, props.onRecallFollowUp),
    interruptFollowUp: queued(interrupt, props.onInterruptFollowUp),
  });
  const stagedActions = useStable({
    backToText,
    leaveGoal: () => toggleGoal(false),
    switchOff: flipSwitch,
    dropPick: pick.drop,
    dropSkill: (name: string) => picked.toggle(name, running),
    dropReference: (index: number) => setReferences((prev) => prev.filter((_, i) => i !== index)),
  });
  const toolbarActions = useStable({
    pickImages: intake.pickImages,
    pickFiles: intake.pickFiles,
    record: () => void clipRecording.start(),
    openSkills: setSkillsOpen,
    toggleGoal: () => toggleGoal(!goal.on),
    flipSwitch,
    /** Installed on the Agent, then switched on; a refused install has said why. */
    installSwitch: (name: string) =>
      void switches?.install?.(name).then((installed) => {
        const now = latestSwitches.current;
        if (installed && now && !now.on.includes(name)) now.onChange([...now.on, name]);
      }),
    stop: () => {
      void props.onStop();
      backToText();
    },
    send: () => void send(),
  });
  const detailsActions = useStable<DetailsActions>({
    onChangePermission: props.onChangePermission,
    onReadPermission: props.onReadPermission,
    onChangeModel: props.onChangeModel,
    onPickSessionModel: props.onPickSessionModel,
    onChangeThinkingLevel: props.onChangeThinkingLevel,
    onChangeTurnThinkingLevel: props.onChangeTurnThinkingLevel,
    onChangeCompactionLimit: props.onChangeCompactionLimit,
  });
  const waiting =
    sendWaiting || isSlow ? (sendChecking ? S.chat.sendChecking : S.chat.sendWaiting) : null;
  /** The words have somewhere to go; a Stop is for the kit to keep on. */
  const canPress = running ? midRun !== "disabled" && midRun !== "stop" : canSend;
  const direction = isDraft && models ? "down" : "up";
  const midRunWay = interruptMode
    ? "interrupt"
    : followUpMode
      ? "followup"
      : props.onSteer
        ? "steer"
        : null;
  const agent = agents.find((a) => a.agentId === props.currentAgentId);
  return (
    <div ref={rootRef} className="relative">
      {intake.dropZone}
      {models && (
        <ModelPickerModal
          open={modelsOpen}
          onClose={() => setModelsOpen(false)}
          title={S.chat.switchModelTitle}
          models={models}
          value={modelRef}
          {...(props.defaultModel !== undefined ? { defaultModel: props.defaultModel } : {})}
          onPick={(model) => {
            setModelsOpen(false);
            focusBody();
            if (pick.pickModel(model)) goal.leave();
          }}
        />
      )}
      <ComposerNotices
        attention={attention}
        goalGate={goal.on ? goalGate.status : null}
        picturesAsFiles={!props.vision && images.length > 0}
        soundAsFile={
          !audio && (clips.length > 0 || files.some(({ name }) => isAudioFileName(name)))
        }
        switchBlocked={stagedRoute === "blocked"}
        pendingSteering={pendingSteering}
        pendingFollowUps={pendingFollowUps}
        queuedFollowUps={props.queuedFollowUps ?? 0}
        steerPending={steerPending}
        queueHeld={busyId !== null || leaving}
        actions={noticeActions}
      />
      {intake.inputs}
      {/* Under a cover the box stays as it was, with everything in it, and gives it its size. */}
      <div className="@container/composer">
        <PromptInputCover
          data-slot="composer"
          cover={coverNode}
          returnFocus={() => textareaRef.current}
        >
          <div ref={editorRef}>
            <PromptInput
              // The files are this box's own, above. A subagent's takes none, and says so.
              accept={TEXT_ONLY_BOX.accept}
              onFilesRejected={isSubagent ? TEXT_ONLY_BOX.onFilesRejected : undefined}
              onSubmit={() => {}}
              variant="raised"
              // Dictation needs the row under the text for its meter and its words.
              inline={!dictation.active && !tall}
              expanded={expanded}
              onExpandedChange={setExpanded}
              defaultHasText={hasText}
            >
              {(slashOpen || agentsOpen) && (
                <PromptInputHeader data-composer-list="">
                  {agentsOpen ? (
                    <div className="flex w-full flex-col gap-1">
                      <span className="px-2 text-xs font-medium text-muted-foreground">
                        {S.chat.switchAgentTitle}
                      </span>
                      <AgentMenuList
                        agents={agents}
                        {...(props.currentAgentId !== undefined
                          ? { currentAgentId: props.currentAgentId }
                          : {})}
                        onPick={(agent) => {
                          setAgentsOpen(false);
                          pick.pickAgent(agent);
                          goal.leave();
                          focusBody();
                        }}
                        avatarSrc={(id) => avatarSrc(id, agentsMachineId)}
                        onDismiss={() => {
                          setAgentsOpen(false);
                          focusBody();
                        }}
                      />
                    </div>
                  ) : (
                    <div className="w-full">
                      <SlashList {...commands} />
                    </div>
                  )}
                </PromptInputHeader>
              )}
              <StagedRow
                tray={tray}
                staged={staged}
                goalPicker={goal.picker}
                modes={modesOn}
                agent={pick.agent}
                agentsMachineId={agentsMachineId}
                model={pick.model}
                picked={selectedSkills}
                skills={skills}
                references={references}
                actions={stagedActions}
              />
              <PromptInputBody>
                <PromptInputTextarea
                  ref={textareaRef}
                  value={text}
                  hints={hintsFor(running, midRunWay)}
                  {...(resizableDraft
                    ? {
                        "aria-keyshortcuts": "Alt+Shift+ArrowUp Alt+Shift+ArrowDown",
                        "aria-description": S.chat.resizeDraft,
                      }
                    : {})}
                  className="text-base"
                  onChange={({ target: { value, selectionStart } }) =>
                    onChange(value, selectionStart ?? value.length)
                  }
                  onSelect={(e) => {
                    if (textRef.current.includes("/"))
                      setCaret(e.currentTarget.selectionStart ?? 0);
                  }}
                  onKeyDown={onKeyDown}
                  sends={sends}
                  onPaste={intake.onPaste}
                />
              </PromptInputBody>
              {/* A list over the text takes the corner's room, and closes before the box does. */}
              {!slashOpen && !agentsOpen && (
                <ToolbarTip
                  label={expanded ? kitStrings.collapseInput : kitStrings.expandInput}
                  {...(expanded ? { keys: ESCAPE } : {})}
                >
                  <PromptInputExpand />
                </ToolbarTip>
              )}
              <ComposerToolbar
                isSubagent={isSubagent}
                strip={clipRecording.strip ?? dictation.strip}
                microphone={clipRecording.trigger ?? dictation.trigger}
                vision={props.vision}
                audio={audio}
                goalOn={goal.on}
                switches={switches}
                isRunning={running || compacting}
                busy={busy}
                capturing={capturing}
                direction={direction}
                plusRef={plusRef}
                textareaRef={textareaRef}
                skillsOpen={skillsOpen}
                label={!stops && !running && waiting ? waiting : sendLabel(stops, running, midRun)}
                stops={stops}
                waiting={waiting}
                disabled={(!stops && capturing) || !canPress}
                actions={toolbarActions}
              />
            </PromptInput>
          </div>
        </PromptInputCover>
        <DetailsRow
          details={props.details}
          detailsRead={props.detailsRead}
          approvalMode={props.approvalMode}
          approvalModes={props.approvalModes}
          sandbox={props.sandbox}
          modeSaving={props.modeSaving}
          machineId={machineId}
          modelRef={modelRef}
          models={models}
          modelRow={models?.find((m) => sameModelRef(m, modelRef))}
          defaultModel={props.defaultModel}
          status={status}
          thinkingLevel={props.thinkingLevel}
          turnThinkingLevel={props.turnThinkingLevel}
          contextNow={props.contextNow}
          contextStale={props.contextStale}
          contextWindow={props.contextWindow}
          compactionLimit={props.compactionLimit}
          sessionId={sessionId}
          busy={busy}
          direction={direction}
          agentName={agent?.name || (props.currentAgentId ?? "")}
          actions={detailsActions}
        />
      </div>
      <SkillPicker
        open={skillsOpen}
        onOpenChange={(open, { event }) => {
          // A press on the subagent's own button closes the list by itself, not once more here.
          const to = event instanceof FocusEvent ? event.relatedTarget : event.target;
          if (!open && isSubagent && plusRef.current?.contains(to as Node | null)) return;
          setSkillsOpen(open);
        }}
        anchor={plusRef}
        returnFocus={textareaRef}
        skills={skills}
        selected={selectedSkills}
        onToggle={(name) => picked.toggle(name, running)}
        direction={direction}
      />
      {fillDialog}
    </div>
  );
}
