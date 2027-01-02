/**
 * Controlled "Create with AI" dialog wrapping {@link AiCreatePanel}. Collects the draft and chosen
 * option and hands the composed prompt to `onSubmit` — never coupled to a specific router or
 * session store.
 */
import { useState } from "react";
import { Button } from "../button/button";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { Modal } from "../../overlays/modal/modal";
import { AiCreatePanel, type AiCreatePanelProps } from "./ai-create-panel";
import { composeAiPrompt } from "./ai-create-prompt";

export interface AiCreateModalProps extends Omit<
  AiCreatePanelProps,
  "value" | "onChange" | "selectedOptionId" | "onOptionChange"
> {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  initialValue?: string;
  /** Default option id when the user has not explicitly picked another. */
  defaultOptionId?: string | null;
  /** Called with the composed prompt and selected option id when the user submits. */
  onSubmit: (composedPrompt: string, optionId: string) => void;
}

export function AiCreateModal(props: AiCreateModalProps) {
  return props.open ? <AiCreateDialog {...props} /> : null;
}

function AiCreateDialog({
  open,
  onClose,
  title,
  description,
  initialValue,
  defaultOptionId = null,
  onSubmit,
  tail,
  options = [],
  labels,
  ...panel
}: AiCreateModalProps) {
  const [value, setValue] = useState(initialValue ?? "");
  const [picked, setPicked] = useState<string | null>(null);
  const selectedId = picked ?? defaultOptionId ?? options[0]?.id ?? null;
  const ready = selectedId !== null && value.trim() !== "";

  const go = () => {
    if (selectedId === null) return;
    onSubmit(composeAiPrompt(value, tail), selectedId);
    onClose();
  };

  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      widthClass="sm:max-w-xl"
      footer={
        <>
          <Button size="sm" onClick={onClose}>
            {labels?.cancelLabel ?? "Cancel"}
          </Button>
          <Button size="sm" variant="primary" disabled={!ready} onClick={go}>
            <GlyphIcon d={ICONS.wand} />
            {labels?.submitLabel ?? "Open in chat"}
          </Button>
        </>
      }
    >
      {description !== undefined && <p className="mb-3 text-sm text-fg-secondary">{description}</p>}
      <AiCreatePanel
        {...panel}
        options={options}
        value={value}
        onChange={setValue}
        selectedOptionId={selectedId}
        onOptionChange={setPicked}
        labels={labels}
        {...(tail !== undefined ? { tail } : {})}
      />
    </Modal>
  );
}
