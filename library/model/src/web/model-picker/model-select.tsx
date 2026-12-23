/**
 * The model picker bound to the Project's model catalog: the kit's ModelSelector, a trigger that
 * shows the chosen model (its group's mark and its name) and a popover holding the picker's list
 * (model-picker-modal.tsx, which the in-session `/model` switch opens as a dialog). The chat
 * composer, the Project settings' new-chat defaults, the schedule form, the default-models
 * dialog and the organization dialogs all pick a model through it.
 */
import { useState, type ReactNode } from "react";
import type { ModelInfo, ModelRefDto } from "@prismshadow/penguin-server/api";
import {
  ModelSelector,
  ModelSelectorContent,
  ModelSelectorName,
  ModelSelectorTrigger,
  PromptInputDetailsHint,
  Tooltip,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S, sameModelRef, visibleChatModels } from "@prismshadow/penguin-web/internal";
import { ProviderMark } from "../brand-mark";
import { providerInfo } from "../../model-catalog/index";
import { modelLabel, splitFamily } from "./model-picker-logic";
import { ModelPickerBody, modelKey, useModelPicker } from "./model-picker-modal";

// Re-exported for the pages that label models (the models page, the Project and company
// dialogs); it lives beside the picker's pure logic so the dialog can share it without an
// import cycle back to this module.
export { modelLabel };

/**
 * Model selector: the trigger names the chosen model and opens the picker (search, the provider
 * groups, key-configured-first listing, the marks — documented in model-picker-modal.tsx). A
 * pick closes it and reports `{ provider, modelId }` through `onChange`.
 *
 * Three trigger variants, one list:
 * - "pill" (default): the composer's toolbar trigger (the kit's ghost one), opening upward;
 * - "plain": the conversation composer's quiet label in the row under its box (`ModelWords`) — the
 *   model's name and `suffix` (its thinking level, muted) as text, no mark and no chevron — whose
 *   popup may lead with `header` (the level's own control), so one menu holds both;
 * - "form": a form field (the kit's outline trigger, full width), opening downward. Opened from
 *   inside a dialog, Escape closes the list alone.
 *
 * The trigger's name is what it shows, then `title` ("Choose model", a row's name), so a voice
 * user can say the name they see. An optional assignment shows its emptyLabel without a mark. A
 * host can supply onClear to let the user remove the assignment from the same list.
 */
/**
 * How the reply is made, in the row under the message box (the kit's `PromptInputDetails`): the
 * model's name and its thinking level, muted. As the row narrows the level goes, then the family
 * before the name, then the name is cut short; at the last its provider's mark stands for it.
 */
export function ModelWords({
  provider,
  label,
  level,
}: {
  provider: string;
  label: string;
  level?: string;
}) {
  const [family, name] = splitFamily(label);
  return (
    <>
      <span data-come="7" hidden>
        <ProviderMark id={provider} label="" />
      </span>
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
  title = S.chat.chooseModel,
  purpose = "chat",
  onClear,
  clearLabel,
  onOpenModels,
  suffix,
  header,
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
  /** "plain": a control above the list (the thinking level's), given the popup's close. */
  header?: (close: () => void) => ReactNode;
  /** Why no other model can be chosen now: the menu opens and says so, with its models off. */
  held?: string;
  /** What the trigger reads while nothing is picked, where "nothing" is itself a choice. */
  emptyLabel?: string;
  title?: string;
  /** Tool callers supply the candidates for one specific operation. */
  purpose?: "chat" | "tool";
  onClear?: () => void;
  /** The clear action's words (the picker's own when absent). */
  clearLabel?: string;
  /** Opens the Models page from the no-key state. */
  onOpenModels?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const picker = useModelPicker({
    open,
    models,
    purpose,
    value,
    ...(defaultModel !== undefined ? { defaultModel } : {}),
  });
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
  // (grouping is already conveyed by the group's mark).
  const label = current ? modelLabel(current) : (value?.modelId ?? emptyLabel ?? "…");
  const provider = current?.provider ?? value?.provider ?? "custom";
  const form = variant === "form";
  const plain = variant === "plain";
  const words = suffix ? `${label} ${suffix}` : label;
  const trigger = (
    <ModelSelectorTrigger
      variant={form ? "outline" : "ghost"}
      size={form ? "default" : "sm"}
      disabled={disabled || !canOpen}
      aria-label={`${words}, ${title}`}
      {...(plain ? { "data-shorten": "6" } : {})}
      // A form field takes its row's width; the kit's outline trigger draws it as the select
      // beside it (regular weight, ink value, the select's chevron and inset).
      className={
        form
          ? "w-full justify-start"
          : plain
            ? "ms-auto max-w-96 [&_[data-slot=model-selector-caret]]:hidden"
            : undefined
      }
    >
      {plain && !unset ? (
        <ModelWords
          provider={provider}
          label={label}
          {...(suffix !== undefined ? { level: suffix } : {})}
        />
      ) : (
        <>
          {!unset && (
            <ProviderMark id={provider} label={providerInfo(provider)?.label ?? provider} />
          )}
          <ModelSelectorName className={unset ? "text-muted-foreground" : undefined}>
            {label}
          </ModelSelectorName>
        </>
      )}
    </ModelSelectorTrigger>
  );
  return (
    <ModelSelector
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={(next) => {
        if (!next) picker.reset();
      }}
      value={value ? modelKey(value) : ""}
      onValueChange={(key) => {
        const m = models.find((row) => modelKey(row) === key);
        if (m) onChange({ provider: m.provider, modelId: m.modelId });
      }}
    >
      {plain ? (
        <Tooltip>
          <TooltipTrigger render={trigger} />
          <PromptInputDetailsHint>
            <span className="wrap-anywhere">{words}</span>
            <span className="shrink-0 text-background/70">{title}</span>
          </PromptInputDetailsHint>
        </Tooltip>
      ) : (
        trigger
      )}
      <ModelSelectorContent
        title={title}
        side={form ? "bottom" : "top"}
        // The plain label sits at the toolbar's end: its menu opens over it, from that edge.
        {...(plain ? { align: "end" as const } : {})}
        // In the composer below sm the kit gives the popup the composer's width and edges (one
        // footprint for every footer popup), so the call site sets a width only from sm; a form
        // field's popup keeps its width everywhere (the kit caps it at the viewport less 2rem).
        className={form ? "w-96" : "sm:w-96"}
        commandProps={picker.commandProps}
      >
        {plain && header?.(() => setOpen(false))}
        <ModelPickerBody
          picker={picker}
          value={value}
          {...(defaultModel !== undefined ? { defaultModel } : {})}
          {...(onOpenModels !== undefined ? { onOpenModels } : {})}
          {...(held !== undefined ? { held } : {})}
          {...(clearLabel !== undefined ? { clearLabel } : {})}
          {...(onClear
            ? {
                onClear: () => {
                  onClear();
                  setOpen(false);
                },
              }
            : {})}
          onClose={() => setOpen(false)}
        />
      </ModelSelectorContent>
    </ModelSelector>
  );
}
