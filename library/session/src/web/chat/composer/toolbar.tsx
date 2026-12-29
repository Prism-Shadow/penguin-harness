/** The controls in the box: "+" (or a subagent's Skills button), the microphone, and Send or Stop. */
import { memo, type ReactNode, type RefObject } from "react";
import {
  ArrowUpIcon,
  AudioLinesIcon,
  BookOpenIcon,
  ImageIcon,
  PaperclipIcon,
  SquareIcon,
} from "lucide-react";
import {
  PromptInputButton,
  PromptInputExpand,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTools,
  Spinner,
  cn,
  useKitStrings,
} from "@prismshadow/penguin-kit";
import {
  S,
  sendShortcutChord,
  useSendShortcut,
  type Chord,
} from "@prismshadow/penguin-web/internal";

import { GoalIcon } from "../goal-use";
import { FadeSwap } from "../presence";
import { PlusMenu, ToolbarTip, type PlusMenuItem } from "./plus-menu";
import type { ComposerSwitches } from "../prompt-modes";
import { modeIcon } from "./staged-row";

export const ComposerToolbar = memo(function ComposerToolbar({
  isSubagent,
  strip,
  microphone,
  vision,
  audio,
  goalOn,
  switches,
  isRunning,
  busy,
  capturing,
  direction,
  plusRef,
  textareaRef,
  skillsOpen,
  label,
  stops,
  waiting,
  disabled,
  actions,
}: {
  isSubagent: boolean;
  /** Stands in the place of "+" while something is recorded. */
  strip: ReactNode;
  microphone: ReactNode;
  vision: boolean;
  audio: boolean;
  goalOn: boolean;
  switches: ComposerSwitches | undefined;
  /** Running or compacting: what sets a Task up waits for the next one. */
  isRunning: boolean;
  busy: boolean;
  capturing: boolean;
  direction: "up" | "down";
  plusRef: RefObject<HTMLButtonElement | null>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  skillsOpen: boolean;
  /** What the one action button says and is: Stop, or Send. */
  label: string;
  stops: boolean;
  /** A message is on its way, or one waits: said by a spinner and to a screen reader. */
  waiting: string | null;
  disabled: boolean;
  actions: {
    pickImages: () => void;
    pickFiles: () => void;
    record: () => void;
    openSkills: (open: boolean) => void;
    toggleGoal: () => void;
    flipSwitch: (name: string) => void;
    installSwitch: (name: string) => void;
    stop: () => void;
    send: () => void;
  };
}) {
  const sendShortcut = useSendShortcut();
  const held = isRunning || busy;
  const items = (): PlusMenuItem[] => [
    {
      key: "image",
      icon: <ImageIcon />,
      label: S.chat.uploadImage,
      ...(vision ? {} : { note: S.chat.imagesAsFileNote }),
      onSelect: actions.pickImages,
    },
    {
      key: "file",
      icon: <PaperclipIcon />,
      label: S.chat.uploadFile,
      ...(audio ? { note: S.chat.uploadFileAudioNote } : {}),
      disabled: goalOn,
      onSelect: actions.pickFiles,
    },
    {
      key: "record",
      icon: <AudioLinesIcon />,
      label: S.chat.recordAudio,
      ...(audio ? {} : { note: S.chat.recordAudioUnsupported }),
      disabled: !audio || busy || capturing,
      onSelect: actions.record,
    },
    {
      key: "skills",
      icon: <BookOpenIcon />,
      label: S.chat.skillsSelect,
      disabled: held,
      opens: true,
      onSelect: () => actions.openSkills(true),
    },
  ];
  const modes = (): PlusMenuItem[] => [
    {
      key: "goal",
      icon: <GoalIcon />,
      label: S.chat.goalMode,
      desc: S.chat.goalModeDesc,
      active: goalOn,
      disabled: held,
      onSelect: actions.toggleGoal,
    },
    ...(switches?.modes ?? []).map(({ name, icon, title, description }) => ({
      key: `switch:${name}`,
      icon: modeIcon(icon, 16),
      label: title,
      desc: description,
      active: switches!.on.includes(name),
      disabled: goalOn,
      onSelect: () => actions.flipSwitch(name),
    })),
    // Modes the Agent lacks: picked, one is installed and switched on.
    ...((switches?.install && switches.offers) || []).map(
      ({ name, icon, title, description, installing }) => ({
        key: `switch:${name}`,
        icon: modeIcon(icon, 16),
        label: title,
        desc: description,
        offer: true,
        trailing: installing ? (
          <span className="text-muted-foreground">{S.chat.switchInstalling}</span>
        ) : (
          <span className="font-medium text-foreground underline underline-offset-2">
            {S.chat.switchInstall}
          </span>
        ),
        disabled: goalOn || installing,
        onSelect: () => actions.installSwitch(name),
      }),
    ),
  ];
  return (
    <PromptInputFooter>
      <PromptInputTools className={cn("overflow-x-visible", strip ? "shrink-0" : "flex-none")}>
        {strip ??
          (isSubagent ? (
            <ToolbarTip label={S.chat.skillsSelect}>
              <PromptInputButton
                ref={plusRef}
                size="icon-sm"
                aria-label={S.chat.skillsSelect}
                aria-haspopup="dialog"
                aria-expanded={skillsOpen}
                disabled={held}
                onClick={() => actions.openSkills(!skillsOpen)}
              >
                <BookOpenIcon />
              </PromptInputButton>
            </ToolbarTip>
          ) : (
            <PlusMenu
              items={items()}
              modes={modes()}
              direction={direction}
              triggerRef={plusRef}
              returnFocus={textareaRef}
            />
          ))}
      </PromptInputTools>
      <div className="relative ms-auto flex items-center gap-1">
        {microphone}
        <span role="status" data-slot="send-wait" className="sr-only">
          {waiting}
        </span>
        <ToolbarTip
          label={label}
          {...(stops || waiting !== null ? {} : { keys: sendShortcutChord(sendShortcut) })}
        >
          <PromptInputSubmit
            status={stops ? "streaming" : "ready"}
            onStop={actions.stop}
            aria-label={label}
            {...(waiting !== null ? { "aria-busy": true } : {})}
            disabled={disabled && waiting === null}
            onClick={(e) => {
              if (stops) return;
              e.preventDefault();
              actions.send();
            }}
          >
            <FadeSwap swapKey={waiting !== null ? "wait" : stops} className="flex">
              {stops ? (
                <SquareIcon className="fill-current" />
              ) : waiting !== null ? (
                <Spinner />
              ) : (
                <ArrowUpIcon />
              )}
            </FadeSwap>
          </PromptInputSubmit>
        </ToolbarTip>
      </div>
    </PromptInputFooter>
  );
});

const ESCAPE: Chord = { code: "Escape", mod: false, ctrl: false, alt: false, shift: false };

/** Gives the text the whole conversation's room, and folds it back. */
export const ExpandButton = memo(function ExpandButton({ expanded }: { expanded: boolean }) {
  const { collapseInput, expandInput } = useKitStrings();
  return (
    <ToolbarTip
      label={expanded ? collapseInput : expandInput}
      {...(expanded ? { keys: ESCAPE } : {})}
    >
      <PromptInputExpand />
    </ToolbarTip>
  );
});
