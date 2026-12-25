/**
 * The 「详细配置」 / "Details" fold of the two model dialogs (add model, model settings), and the
 * rules for what it holds — kept apart from the page so they are checked without a DOM.
 *
 * Both dialogs fold the key with its connectivity test and the base URL with its protocol and
 * Detect, as a model follows its provider's connection and those are overrides, and the fields a
 * model rarely changes after it is set up: the context window and the max output length, pricing,
 * fast mode, and the thinking levels the pickers list. Only the add dialog offers vision and audio
 * switches with manual detection. The add dialog shows what names the model: its id, display name
 * and provider. The settings dialog has the name in its title and the facts under it
 * (model-facts.tsx), so it shows what the model is used for and folds what names it too.
 *
 * The fold starts closed every time a dialog opens; nothing remembers it. Save and Add can always be
 * pressed; where a press finds a wrong field inside the closed fold, the fold opens, so nothing is
 * held back by an error the reader cannot see.
 */
import type { ReactNode } from "react";

import { FieldGroup, Fold, FoldContent, FoldTrigger } from "@prismshadow/penguin-kit";

/** A block of a model dialog below its identity fields. */
export type ModelDialogSlot =
  /** The upstream id, the display name and the provider. */
  | "identity"
  /** What a saved model is used for: the default chat model, or the jobs a tool model serves. */
  | "use"
  /** The API key, with the connectivity test on its line. */
  | "apiKey"
  | "baseUrl"
  /** Context window and max output length. */
  | "limits"
  | "pricing"
  /** Input capabilities on new models, and fast mode where available. */
  | "capabilities"
  /** The thinking levels the pickers list (the row's override). */
  | "thinking";

/** The blocks in the order the dialog shows them, wherever each is placed. */
export const MODEL_DIALOG_SLOTS: readonly ModelDialogSlot[] = [
  "use",
  "apiKey",
  "identity",
  "baseUrl",
  "limits",
  "pricing",
  "capabilities",
  "thinking",
];

/**
 * A field the dialog validates, in the order the dialog shows them; `modalityPrices` is the whole
 * table of prices by modality.
 */
export type ModelDialogField =
  | "modelId"
  | "baseUrl"
  | "contextWindow"
  | "maxTokens"
  | "cacheRead"
  | "cacheWrite"
  | "output"
  | "modalityPrices";

const FIELD_ORDER: readonly ModelDialogField[] = [
  "modelId",
  "baseUrl",
  "contextWindow",
  "maxTokens",
  "cacheRead",
  "cacheWrite",
  "output",
  "modalityPrices",
];

/** Where each validated field sits. */
const FIELD_SLOT: Readonly<Record<ModelDialogField, ModelDialogSlot>> = {
  modelId: "identity",
  baseUrl: "baseUrl",
  contextWindow: "limits",
  maxTokens: "limits",
  cacheRead: "pricing",
  cacheWrite: "pricing",
  output: "pricing",
  modalityPrices: "pricing",
};

/**
 * The blocks inside the fold. A new model shows what names it, a saved one its use; a base URL
 * nothing else supplies is in view in both.
 */
export function foldedSlots(
  isNew: boolean,
  baseUrlRequired: boolean,
): ReadonlySet<ModelDialogSlot> {
  const inView = new Set<ModelDialogSlot>(isNew ? ["identity"] : ["use"]);
  if (baseUrlRequired) inView.add("baseUrl");
  return new Set(MODEL_DIALOG_SLOTS.filter((slot) => !inView.has(slot)));
}

/**
 * The fields with an error that sit inside the fold, in the dialog's order. The dialog opens the
 * fold whenever this list gains a field, so what a press on Save found is on screen.
 */
export function foldedErrors(
  errors: Partial<Record<ModelDialogField, string | undefined>>,
  isNew: boolean,
  baseUrlRequired: boolean,
): ModelDialogField[] {
  const folded = foldedSlots(isNew, baseUrlRequired);
  return FIELD_ORDER.filter(
    (field) => errors[field] !== undefined && folded.has(FIELD_SLOT[field]),
  );
}

/**
 * The fold itself: the kit `Fold`, over a panel that stays in the DOM and is `hidden` while closed (`keepMounted`), so
 * the fields inside keep their state and the trigger's `aria-controls` always resolves. The open
 * state is the dialog's.
 */
export function DetailsFold({
  label,
  open,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <Fold open={open} onOpenChange={onToggle} className="flex flex-col gap-4">
      <FoldTrigger className="self-start">{label}</FoldTrigger>
      <FoldContent keepMounted>
        <FieldGroup>{children}</FieldGroup>
      </FoldContent>
    </Fold>
  );
}
