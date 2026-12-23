/**
 * What the composer shows while the microphone is on, for a dictation (dictation.tsx) and for a
 * recording that is attached (clip-recording.tsx): a button directly before Send, and a strip that
 * takes the place of the toolbar's left group.
 */
import type { Ref } from "react";
import { XIcon } from "lucide-react";
import {
  PromptInputButton,
  PromptInputMicrophoneMeter,
  PromptInputSpeechButton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { useMicrophoneLevels } from "@prismshadow/penguin-ui";

/** An open microphone, and the context that already reads it. */
export interface Microphone {
  stream: MediaStream;
  context?: AudioContext;
}

/** The kit's readout, fed by this microphone's levels. */
function MicrophoneMeter({ stream, context }: Microphone) {
  const { levels, seconds, available } = useMicrophoneLevels(stream, context);
  return (
    <PromptInputMicrophoneMeter
      levels={[...levels]}
      seconds={seconds}
      available={available}
      className="min-w-0 px-1"
    />
  );
}

/** Cancel, then the elapsed time and the level of `microphone`; without one, the step that runs. */
export function RecordingStrip({
  label,
  cancelLabel,
  onCancel,
  microphone,
  step,
}: {
  label: string;
  cancelLabel: string;
  onCancel: () => void;
  microphone: Microphone | null;
  step: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 items-center gap-1">
      <Tooltip>
        <TooltipTrigger render={<PromptInputButton aria-label={cancelLabel} onClick={onCancel} />}>
          <XIcon />
        </TooltipTrigger>
        <TooltipContent>{cancelLabel}</TooltipContent>
      </Tooltip>
      {microphone ? (
        <MicrophoneMeter {...microphone} />
      ) : (
        <span
          role="status"
          className="truncate whitespace-nowrap px-1 text-xs text-muted-foreground"
        >
          {step}
        </span>
      )}
    </div>
  );
}

/** The microphone at rest, the finish square while recording, a spinner while something is awaited. */
export function RecordButton({
  status,
  label,
  disabled = false,
  onClick,
  ref,
}: {
  status: "idle" | "recording" | "waiting";
  label: string;
  disabled?: boolean;
  onClick: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <PromptInputSpeechButton
            ref={ref}
            status={status}
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
          />
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
