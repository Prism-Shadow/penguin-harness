/**
 * The "Details" fold of the model dialog, and what is in it: the connection, which a model takes
 * from its provider, and what rarely changes. A new model shows what names it; a saved one is named
 * by its title, so its id is folded too. A press on Save that finds a wrong field inside opens it.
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

/** In the dialog's order; `modalityPrices` is that whole table. */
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

/** A base URL that nothing else supplies is always in view. */
export function foldedSlots(
  isNew: boolean,
  baseUrlRequired: boolean,
): ReadonlySet<ModelDialogSlot> {
  const inView = new Set<ModelDialogSlot>(isNew ? ["identity"] : ["use"]);
  if (baseUrlRequired) inView.add("baseUrl");
  return new Set(MODEL_DIALOG_SLOTS.filter((slot) => !inView.has(slot)));
}

/** The wrong fields inside the fold, in the dialog's order. */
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

/** Its fields stay mounted while it is closed, and keep what was typed. */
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
