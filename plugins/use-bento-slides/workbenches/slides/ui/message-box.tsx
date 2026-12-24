// The box a request to the Agent is written in, with what answers it: on the start page for a new
// deck, in the chat panel for the open one.
import type { ReactNode } from "react";
import {
  ModelSelectorLogo,
  ModelSelectorName,
  PromptInput,
  PromptInputBody,
  PromptInputButton,
  PromptInputDetails,
  PromptInputFooter,
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
  PromptInputSelectValue,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  toast,
} from "@prismshadow/penguin-kit";
import { pickEffort, pickModel, pickStartModel, setStartEffort, useChoice } from "./models.js";
import { S } from "./strings.js";
import type { Model } from "./types.js";

/** The model's own mark, as the app's picker draws it. */
function ModelMark({ model }: { model: Model }) {
  const mark = model.mark as { path: string; color: string | null } | null | undefined;
  return (
    <ModelSelectorLogo provider={model.provider}>
      {mark && (
        // ui-allow hand-svg: the brand's path comes from the app as data, for the model in use
        <svg viewBox="0 0 24 24" fill={mark.color ?? "currentColor"}>
          <path d={mark.path} />
        </svg>
      )}
    </ModelSelectorLogo>
  );
}

function ModelTools({ start }: { start: boolean }) {
  const { model, label, levels, effort, picking } = useChoice(start);
  const stored = effort ?? levels?.defaultLevel ?? "";
  const level = levels?.appliesAs?.[stored] ?? stored;
  return (
    <PromptInputTools>
      <PromptInputButton
        id={start ? "start-model" : "chat-model"}
        size="sm"
        aria-label={`${S.chooseModel} · ${label}`}
        disabled={picking}
        onClick={() => void (start ? pickStartModel() : pickModel())}
      >
        {model && <ModelMark model={model} />}
        <ModelSelectorName>{label}</ModelSelectorName>
      </PromptInputButton>
      {/* A model with fewer than two levels to choose between has nothing to choose. */}
      {levels && levels.options.length >= 2 && (
        <PromptInputSelect
          items={levels.options}
          value={level}
          disabled={picking}
          onValueChange={(value) => {
            if (typeof value !== "string") return;
            if (start) setStartEffort(value);
            else void pickEffort(value);
          }}
        >
          <PromptInputSelectTrigger
            id={start ? "start-effort" : "chat-effort"}
            aria-label={levels.title}
          >
            <PromptInputSelectValue>{levels.names[level] ?? level}</PromptInputSelectValue>
          </PromptInputSelectTrigger>
          <PromptInputSelectContent>
            {levels.options.map((option) => (
              <PromptInputSelectItem key={option.value} value={option.value}>
                {option.label}
              </PromptInputSelectItem>
            ))}
          </PromptInputSelectContent>
        </PromptInputSelect>
      )}
    </PromptInputTools>
  );
}

export function MessageBox({
  start = false,
  text,
  onText,
  hints,
  busy = false,
  onSend,
  onStop,
  details,
}: {
  start?: boolean;
  text: string;
  onText: (text: string) => void;
  hints: readonly string[];
  busy?: boolean;
  onSend: (text: string) => void | Promise<void>;
  onStop?: () => void;
  details?: ReactNode;
}) {
  const { held, missing } = useChoice(start);
  const written = text.trim() !== "";
  return (
    <>
      <PromptInput
        variant="raised"
        id={start ? "start-ask" : "ask"}
        onSubmit={async () => {
          // Without any model the request could only fail: keep the text and ask for one instead.
          if (missing) {
            toast.info(S.noModel);
            return start ? pickStartModel() : pickModel();
          }
          await onSend(text.trim());
        }}
      >
        <PromptInputBody>
          <PromptInputTextarea
            id={start ? "start-prompt" : "prompt"}
            aria-label={hints[0]}
            hints={hints}
            value={text}
            onChange={(event) => onText(event.target.value)}
          />
        </PromptInputBody>
        <PromptInputFooter>
          <ModelTools start={start} />
          {/* While a task runs an empty box stops it; a written one waits its turn after it. */}
          <PromptInputSubmit
            id={start ? "start-send" : "send"}
            status={busy && !written ? "streaming" : "ready"}
            onStop={onStop}
            disabled={held || !written}
          />
        </PromptInputFooter>
      </PromptInput>
      {details && <PromptInputDetails>{details}</PromptInputDetails>}
    </>
  );
}
