/**
 * The model picker bound to the Project's model catalog: a trigger (the kit's ModelSelectorTrigger)
 * that shows the chosen model (its maker's mark and its name) and the picker's popup
 * (model-picker-modal.tsx, which the in-session `/model` switch opens as a dialog). The chat
 * composer, the Project settings' new-chat defaults, the schedule form, the default-models
 * dialog and the organization dialogs all pick a model through it.
 */
import { useState, type ReactNode } from "react";
import type { ModelInfo, ModelRefDto } from "@prismshadow/penguin-server/api";
import {
  ModelSelectorName,
  ModelSelectorTrigger,
  PromptInputDetailsHint,
  Tooltip,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S, sameModelRef, visibleChatModels } from "@prismshadow/penguin-web/internal";
import { ModelMark } from "../brand-mark";
import { modelLabel, splitFamily } from "./model-picker-logic";
import { ModelPickerPopup } from "./model-picker-modal";

// Re-exported for the pages that label models (the models page, the Project and company
// dialogs); it lives beside the picker's pure logic so the dialog can share it without an
// import cycle back to this module.
export { modelLabel };

/**
 * Model selector: the trigger names the chosen model and opens the picker (documented in
 * model-picker-panel.tsx). A pick closes it and reports `{ provider, modelId }` through `onChange`.
 *
 * Three trigger variants, one list:
 * - "pill" (default): the composer's toolbar trigger (the kit's ghost one), opening upward;
 * - "plain": the conversation composer's quiet label in the row under its box (`ModelWords`) — the
 *   model's mark, its name and `suffix` (its thinking level, muted), no chevron — whose
 *   popup may end in `foot` (the level's own control), so one popup holds both;
 * - "form": a form field (the kit's outline trigger, full width), opening downward. A form may be
 *   half filled in, so the picker offers no way out of it but where it has nothing to choose.
 *   Opened from inside a dialog, Escape closes the picker alone.
 *
 * The trigger's name is what it shows, then `title` ("Choose model", a row's name), so a voice
 * user can say the name they see. An optional assignment shows its emptyLabel without a mark. A
 * host can supply onClear to let the user remove the assignment from the same list.
 */
/**
 * How the reply is made, in the row under the message box (the kit's `PromptInputDetails`): the
 * model's mark, its name and its thinking level, muted. As the row narrows the level goes, then
 * the family before the name, then the name is cut short; at the last the mark stands alone.
 */
export function ModelWords({
  provider,
  modelId,
  label,
  level,
}: {
  provider: string;
  modelId: string;
  label: string;
  level?: string;
}) {
  const [family, name] = splitFamily(label);
  return (
    <>
      <ModelMark ink provider={provider} modelId={modelId} name={label} />
      <span data-leave="7" className="min-w-0 truncate">
        {family !== "" && <span data-leave="5">{family}</span>}
        {name}
      </span>
      {level !== undefined && (
        <span data-leave="4" className="text-muted-foreground">
          {level}
        </span>
      )}
    </>
  );
}

export function ModelCatalogSelect({
  models,
  value,
  defaultModel,
  onChange,
  disabled,
  variant = "pill",
  emptyLabel,
  emptyModel,
  title = S.chat.chooseModel,
  purpose = "chat",
  onClear,
  clearLabel,
  onOpenModels,
  suffix,
  foot,
  held,
}: {
  models: ModelInfo[];
  /** Currently selected (provider, modelId) pair; null = not yet chosen. */
  value: ModelRefDto | null;
  defaultModel?: ModelRefDto;
  onChange: (ref: ModelRefDto) => void;
  disabled: boolean;
  /** Trigger style: the composer's toolbar pill (default), its plain label, or a dialog form control. */
  variant?: "pill" | "plain" | "form";
  /** "plain": what follows the name on the label, muted (the thinking level), and in its name. */
  suffix?: string;
  /** "plain": a control at the popup's foot (the thinking level's), given the popup's close. */
  foot?: (close: () => void) => ReactNode;
  /** Why no other model can be chosen now: the picker opens and says so, with its models off. */
  held?: string;
  /** What the trigger reads while nothing is picked, where "nothing" is itself a choice. */
  emptyLabel?: string;
  /** The model `emptyLabel` names (the default it follows): its mark stands before the words. */
  emptyModel?: ModelInfo;
  title?: string;
  /** Tool callers supply the candidates for one specific operation. */
  purpose?: "chat" | "tool";
  onClear?: () => void;
  /** The clear action's words (the picker's own when absent). */
  clearLabel?: string;
  /** Opens the Models page from the empty state, where it is not the app's navigation that does. */
  onOpenModels?: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Something to pick: the list the picker will show once every model is listed.
  const canOpen =
    Boolean(onClear) ||
    visibleChatModels(models, {
      showAll: true,
      query: "",
      selected: value,
      tools: purpose === "tool",
    }).length > 0;
  const current = models.find((m) => sameModelRef(m, value));
  const unset = value === null && emptyLabel !== undefined;
  // Display rule matches the model page's card: display name, or falls back to the upstream id
  // (the mark says whose it is).
  const label = current ? modelLabel(current) : (value?.modelId ?? emptyLabel ?? "…");
  const provider = current?.provider ?? value?.provider ?? "custom";
  const form = variant === "form";
  const plain = variant === "plain";
  // With nothing picked there is no model the level would be of, and the words can be the title itself.
  const words = suffix && !unset ? `${label} ${suffix}` : label;
  const trigger = (
    <ModelSelectorTrigger
      variant={form ? "outline" : "ghost"}
      size={form ? "default" : "sm"}
      disabled={disabled || !canOpen}
      aria-label={words === title ? title : `${words}, ${title}`}
      // The sheet of a narrow window is not the popover the trigger speaks for.
      aria-expanded={open}
      caret={!plain}
      {...(plain ? { "data-shorten": "6" } : {})}
      // A form field takes its row's width; the kit's outline trigger draws it as the select
      // beside it (regular weight, ink value, the select's chevron and inset).
      className={form ? "w-full justify-start" : plain ? "ms-auto max-w-96" : undefined}
    >
      {plain && !unset ? (
        <ModelWords
          provider={provider}
          modelId={value?.modelId ?? ""}
          label={label}
          {...(suffix !== undefined ? { level: suffix } : {})}
        />
      ) : (
        <>
          {unset ? (
            emptyModel && (
              <ModelMark
                ink
                provider={emptyModel.provider}
                modelId={emptyModel.modelId}
                name={modelLabel(emptyModel)}
              />
            )
          ) : (
            <ModelMark ink provider={provider} modelId={value?.modelId ?? ""} name={label} />
          )}
          <ModelSelectorName className={unset ? "text-muted-foreground" : undefined}>
            {label}
          </ModelSelectorName>
        </>
      )}
    </ModelSelectorTrigger>
  );
  const close = () => setOpen(false);
  return (
    <ModelPickerPopup
      open={open}
      onOpenChange={setOpen}
      title={title}
      models={models}
      purpose={purpose}
      value={value}
      side={form ? "bottom" : "top"}
      // The plain label sits at the toolbar's end: its popup opens over it, from that edge.
      align={plain ? "end" : "start"}
      foot={plain ? foot?.(close) : undefined}
      stay={form}
      onPick={(m) => {
        close();
        onChange({ provider: m.provider, modelId: m.modelId });
      }}
      {...(defaultModel !== undefined ? { defaultModel } : {})}
      {...(onOpenModels !== undefined ? { onOpenModels } : {})}
      {...(held !== undefined ? { held } : {})}
      {...(clearLabel !== undefined ? { clearLabel } : {})}
      {...(onClear
        ? {
            onClear: () => {
              close();
              onClear();
            },
          }
        : {})}
      trigger={
        plain ? (
          <Tooltip>
            <TooltipTrigger render={trigger} />
            <PromptInputDetailsHint>
              <span className="wrap-anywhere">{words}</span>
              <span className="shrink-0 text-background/70">{title}</span>
            </PromptInputDetailsHint>
          </Tooltip>
        ) : (
          trigger
        )
      }
    />
  );
}
