/**
 * Sending out of the box: what a message is made of, which way it goes, and what leaves the box
 * once it has gone. A message can take a while, and what is typed or attached meanwhile belongs to
 * the next one: only what the message took is cleared, and only after it was accepted.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { TaskInputPart } from "@prismshadow/penguin-library-plugin/types";
import { toast } from "@prismshadow/penguin-kit";
import {
  S,
  buildSkillsMessage,
  rememberRecentModel,
  useIsPageLeft,
  useProjectIfAny,
  type ComposerReference,
} from "@prismshadow/penguin-web/internal";

import type { StagedSendRoute } from "../agent-handoff";
import { focusAfterSend } from "../composer-autofocus";
import type { MidRunAction } from "../composer-send";
import type { SendingMark } from "../draft-cache";
import { noteEdit, noteResent, textAfterSend, type SentDraft } from "../sent-draft";
import { clearComposerUiSnapshot, readSessionUiSnapshot } from "../session-ui-state";
import { composed, onceComposed } from "../type-ahead";
import type { GoalBudget } from "./goal-budget";
import type { ChatInputProps } from "./props";
import { appendAttachmentParts } from "./staged-files";
import type { BoxContent, BoxMemory, BoxTray } from "./use-box-memory";
import type { SlashCommand } from "./use-commands";
import type { useSwitchTarget } from "./use-switch-target";

/** How long a send goes without a sign of it on the button: most are over before that. */
const SLOW_SEND_MS = 400;

/** The quotations, then what was typed about them. */
const withReferences = (references: readonly ComposerReference[], typed: string): string =>
  [...references.map((r) => r.text), typed].filter((part) => part !== "").join("\n\n");

/** Whether a send is under way, and has been for long enough to say so. */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setTimeout(() => setIsSlow(true), SLOW_SEND_MS);
    return () => {
      window.clearTimeout(timer);
      setIsSlow(false);
    };
  }, [busy]);
  return { busy, setBusy, isSlow };
}

export function useSend({
  props,
  textareaRef,
  editorRef,
  content,
  memory,
  boxTray,
  goal,
  setText,
  setReferences,
  setSelectedSkills,
  steeringSkills,
  setSteeringSkills,
  pick,
  collapse,
  leaving,
  setBusy,
  canSend,
  stagedRoute,
  midRun,
  commands,
  onSteered,
}: {
  props: ChatInputProps;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  editorRef: RefObject<HTMLElement | null>;
  /** The box as it stands now. */
  content: RefObject<BoxContent>;
  memory: BoxMemory;
  boxTray: BoxTray;
  goal: GoalBudget;
  setText: (text: string) => void;
  setReferences: (references: ComposerReference[]) => void;
  setSelectedSkills: (names: string[]) => void;
  /** The Skills picked for the running Task, among the selected ones. */
  steeringSkills: string[];
  setSteeringSkills: (names: string[]) => void;
  pick: ReturnType<typeof useSwitchTarget>;
  /** Folds the box back that fills the conversation. */
  collapse: () => void;
  leaving: boolean;
  setBusy: (busy: boolean) => void;
  canSend: boolean;
  stagedRoute: StagedSendRoute;
  midRun: MidRunAction;
  commands: { all: SlashCommand[]; matches: SlashCommand[] };
  /** The running Agent has the message in its queue. */
  onSteered: () => void;
}) {
  const { machineId, draftUploads, alreadySent = null, onAlreadySent, onTextChange } = props;
  const { tray } = boxTray;
  const { ui } = memory;
  const projectId = useProjectIfAny()?.currentProject?.projectId ?? null;
  const { text, references, selectedSkills } = content.current;

  /** The last message out of this box, while its words may still stand there. */
  const lastSent = useRef<SentDraft | null>(null);
  const editedAt = useRef<number | undefined>(undefined);
  // Whoever changes the words of a message on its way writes the next one. Seen at the box itself:
  // words pasted over the same words change nothing here, and are an `input` all the same.
  useEffect(() => {
    const editor = editorRef.current;
    const onEdit = ({ type, target }: Event) => {
      const box = textareaRef.current;
      if (box === null || target !== box) return;
      if (type === "beforeinput") editedAt.current = box.selectionStart;
      else if (lastSent.current !== null) noteEdit(lastSent.current, box.value, editedAt.current);
    };
    editor?.addEventListener("beforeinput", onEdit);
    editor?.addEventListener("input", onEdit);
    return () => {
      editor?.removeEventListener("beforeinput", onEdit);
      editor?.removeEventListener("input", onEdit);
    };
  }, [editorRef, textareaRef]);
  useLayoutEffect(() => {
    if (lastSent.current !== null) noteEdit(lastSent.current, text);
  }, [text]);

  /** What a message takes from the box, with the quotations `quoted`. */
  const sentDraft = (
    took: Pick<SentDraft, "text" | "skills" | "goal" | "sentAt" | "attachments">,
    quoted: readonly ComposerReference[],
  ): SentDraft => {
    let handedOver = false;
    const left: SentDraft["left"] = (kept) => {
      if (handedOver) return { text: "", references: [], skills: [] };
      const { text = "", references = [] } = kept ?? content.current;
      return {
        text: textAfterSend(text, took),
        references: references.filter((r) => !quoted.includes(r)),
        skills: content.current.selectedSkills.filter((name) => !took.skills.includes(name)),
      };
    };
    return {
      ...took,
      box: textareaRef.current,
      uploadAgain: (uploadIds) => tray.uploadAgain(uploadIds),
      left,
      handOver: () => {
        const rest = left();
        handedOver = true;
        if (draftUploads?.tray === tray) return rest;
        tray.clearSent(took.attachments, machineId);
        boxTray.letGo();
        return { ...rest, tray };
      },
    };
  };
  const takeDraft = (
    skills: readonly string[],
    attachments: readonly string[] = tray.ids,
  ): SentDraft => {
    const sentAt = new Date().toISOString();
    const took = { text, skills, sentAt, attachments };
    lastSent.current = sentDraft({ ...took, ...(goal.on && { goal: true as const }) }, references);
    return lastSent.current;
  };
  const sentBefore = ({
    sentAt,
    text,
    skills = [],
    attachments = [],
    goal,
  }: SendingMark): SentDraft =>
    sentDraft({ sentAt, text, skills, attachments, ...(goal && { goal }) }, []);

  /** An accepted message leaves the box and its stored copies; the rest stays. */
  const clearSent = (
    sent: Pick<SentDraft, "left" | "attachments">,
    consumedOn: string | null = machineId,
  ) => {
    const left = sent.left();
    setText(left.text);
    // Someone who types on in the expanded box keeps it.
    if (left.text === "") collapse();
    setReferences(left.references);
    setSelectedSkills(left.skills);
    // The page can be gone before this is drawn, and keeps what stands here.
    const { text, references, skills } = left;
    content.current = { ...content.current, text, references, selectedSkills: skills };
    tray.clearSent(sent.attachments, consumedOn);
    const isHere = textareaRef.current !== null;
    // The page dropped its stored copy with the message. Off the page that copy is another's.
    if (left.text !== "" && isHere) onTextChange?.(left.text);
    if (ui === null) return;
    // Off the page, another box of the conversation may have left something since.
    const kept = isHere ? undefined : readSessionUiSnapshot(ui.scopeKey, ui.sessionId);
    clearComposerUiSnapshot(ui.scopeKey, ui.sessionId, kept ? sent.left(kept.composer) : left);
  };
  const now = useRef({ sentBefore, clearSent });
  now.current = { sentBefore, clearSent };

  // A message whose answer never came, found in the conversation. Before the box is drawn, so that
  // a page loaded again never shows its text beside the message.
  useLayoutEffect(() => {
    if (alreadySent === null) return undefined;
    let isOpen = true;
    onceComposed(textareaRef.current, () => {
      // The next page of the conversation finds the mark again.
      if (!isOpen) return;
      const own = lastSent.current?.sentAt === alreadySent.sentAt ? lastSent.current : null;
      const sent = own ?? now.current.sentBefore(alreadySent);
      onAlreadySent?.(sent);
      if (alreadySent.goal) goal.toggle(false);
      now.current.clearSent(sent);
    });
    return () => void (isOpen = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alreadySent]);

  /** Runs one send: the box is busy until it has ended and a word being composed is finished. */
  const sending = async (sent: SentDraft, go: () => Promise<boolean>, gone: () => void) => {
    setBusy(true);
    try {
      const ok = await go();
      await composed(sent.box);
      if (!ok) return;
      setSteeringSkills([]);
      gone();
    } finally {
      setBusy(false);
      focusAfterSend(textareaRef.current);
    }
  };

  /**
   * The whole draft as one message: its Skills, quotations, words and files. A staged `/agent` or
   * `/model` takes it to a new conversation; everything else goes where `post` says. As the second
   * try of `first` it takes that one's files: what was attached since stays in the box.
   */
  const sendWhole = async (
    post: NonNullable<ChatInputProps["onQueueFollowUp"]> = props.onSend,
    first?: SentDraft,
  ) => {
    const typed = text.trim();
    const sent = takeDraft(selectedSkills, first?.attachments);
    if (first !== undefined) noteResent(first, sent);
    const input: TaskInputPart[] = [];
    if (goal.on) {
      // Only the first round has the Skills and pictures; the later ones get the objective alone.
      input.push({ type: "text", text: buildSkillsMessage(selectedSkills, typed) });
      const go = async () => {
        await appendAttachmentParts(input, tray, machineId, sent.attachments);
        goal.settle();
        return props.onSend(input, { budget: goal.value! }, sent);
      };
      return sending(sent, go, () => {
        rememberRecentModel(projectId, props.modelRef);
        goal.toggle(false);
        clearSent(sent);
      });
    }
    // Never to the conversation the person is leaving: the box waits until that one is idle.
    if (stagedRoute === "blocked") return;
    const newModel = stagedRoute === "model" ? pick.model : null;
    const words = withReferences(references, typed);
    // Skills or a new model go out without words too, with a line of ours. A hand-off needs none.
    const ours =
      selectedSkills.length > 0
        ? S.chat.skillsAutoMessage(selectedSkills)
        : newModel
          ? S.chat.modelSwitchAutoMessage
          : "";
    const body = buildSkillsMessage(selectedSkills, words || ours);
    if (body) input.push({ type: "text", text: body });
    // `/agent` offers this server's Agents, wherever the conversation runs.
    const { agent } = pick;
    const destination = agent ? null : machineId;
    const go = async () => {
      await appendAttachmentParts(input, tray, destination, sent.attachments);
      if (agent) return props.onHandoff!(agent, input, sent);
      if (!newModel) return post(input, null, sent);
      const { provider, modelId } = newModel;
      return props.onSwitchModel!({ provider, modelId }, input, sent);
    };
    return sending(sent, go, () => {
      if (!agent) rememberRecentModel(projectId, newModel ?? props.modelRef);
      pick.clear();
      clearSent(sent, destination);
    });
  };

  /** To the running Agent, between two turns. Skills picked before the run stay in the box. */
  const steer = async () => {
    const skills = selectedSkills.filter((name) => steeringSkills.includes(name));
    const words =
      withReferences(references, text.trim()) ||
      (skills.length > 0 ? S.chat.skillsAutoMessage(skills) : "");
    const sent = takeDraft(skills);
    let answer = "failed" as "queued" | "not_running" | "failed";
    const go = async () => {
      const [pictures, clips, files] = await Promise.all([
        tray.imageParts(machineId),
        tray.audioParts(),
        tray.fileParts(machineId),
      ]);
      const images = pictures.map((p) => ("uploadId" in p ? { uploadId: p.uploadId } : p.imageUrl));
      const message = buildSkillsMessage(skills, words);
      answer = await props.onSteer!(message, images, files, sent, clips);
      return answer === "queued";
    };
    await sending(sent, go, () => {
      onSteered();
      clearSent(sent);
    });
    // The run had just ended, though this page may not know yet. The follow-up queue takes the
    // message either way: it starts it at once, or after the last of the run (#89).
    if (answer === "not_running") await sendWhole(props.onQueueFollowUp, sent);
  };

  const isPageLeft = useIsPageLeft();
  const send = async () => {
    // On its way to another conversation, this page is only still drawn: the message was meant for
    // that one, and stays here unsent.
    if (leaving || isPageLeft()) return;
    // A command alone runs, as with Enter. After Escape has closed the list its words are sent.
    const command = commands.matches.find(({ cmd }) => cmd === text.trim());
    if (command) {
      focusAfterSend(textareaRef.current);
      command.run();
      return;
    }
    tray.renew();
    if (tray.busy > 0) return void toast.info(S.chat.attachmentsPending);
    if (tray.failed > 0) return void toast.error(S.chat.attachmentsFailed);
    if (props.status === "running") {
      if (midRun === "interrupt") await sendWhole(props.onInterruptSend);
      else if (midRun === "queue") await sendWhole(props.onQueueFollowUp);
      else if (midRun === "steer") await steer();
      return;
    }
    if (!canSend) return;
    const mode = commands.all.find(({ modeName, cmd }) => modeName && cmd === text.trim());
    if (mode) mode.run();
    else await sendWhole();
  };

  return { send, sentBefore, clearSent, editedAt };
}
