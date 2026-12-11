/**
 * The 「详细配置」 / "Details" fold of the two model dialogs (add model, model settings), and the
 * rules for what it holds — kept apart from the page so they are checked without a DOM.
 *
 * Both dialogs fold the fields a model rarely changes after it is set up: the context window and
 * the max output length, the three prices, vision with its Detect, and fast mode. The add dialog
 * shows by default only what names the model — its id, display name and group — and also folds
 * the connection overrides (API key, base URL with its protocol and Detect) and the connectivity
 * test: a new model follows its group's connection, so those are overrides. The settings dialog
 * keeps the API key and base URL in view.
 *
 * The fold starts closed every time a dialog opens; nothing remembers it. The dialog's Save stays
 * disabled while a field is wrong, so a wrong field inside the closed fold opens it: Save is never
 * held back by an error the reader cannot see.
 */
import type { ReactNode } from "react";

import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FieldGroup,
} from "@prismshadow/penguin-kit";
import { ChevronRightIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

/** A block of a model dialog below its identity fields. */
export type ModelDialogSlot =
  /**
   * The row of model actions: the connectivity test (and, on a saved model, default, default for
   * the multimodal operations it can serve, and remove).
   */
  | "actions"
  | "apiKey"
  | "baseUrl"
  /** Context window and max output length. */
  | "limits"
  | "pricing"
  /** Vision with its Detect, and fast mode. */
  | "capabilities";

/** The blocks in the order the dialog shows them, wherever each is placed. */
export const MODEL_DIALOG_SLOTS: readonly ModelDialogSlot[] = [
  "actions",
  "apiKey",
  "baseUrl",
  "limits",
  "pricing",
  "capabilities",
];

/** A field the dialog validates, in the order the dialog shows them. */
export type ModelDialogField =
  "modelId" | "baseUrl" | "contextWindow" | "maxTokens" | "cacheRead" | "cacheWrite" | "output";

const FIELD_ORDER: readonly ModelDialogField[] = [
  "modelId",
  "baseUrl",
  "contextWindow",
  "maxTokens",
  "cacheRead",
  "cacheWrite",
  "output",
];

/** Where each validated field sits; the model id is an identity field, never folded. */
const FIELD_SLOT: Readonly<Record<ModelDialogField, ModelDialogSlot | null>> = {
  modelId: null,
  baseUrl: "baseUrl",
  contextWindow: "limits",
  maxTokens: "limits",
  cacheRead: "pricing",
  cacheWrite: "pricing",
  output: "pricing",
};

/** The blocks inside the fold: the add dialog folds the connection and the test as well. */
export function foldedSlots(isNew: boolean): ReadonlySet<ModelDialogSlot> {
  return new Set<ModelDialogSlot>(
    isNew
      ? ["actions", "apiKey", "baseUrl", "limits", "pricing", "capabilities"]
      : ["limits", "pricing", "capabilities"],
  );
}

/**
 * The fields with an error that sit inside the fold, in the dialog's order. The dialog opens the
 * fold whenever this list gains a field, so the reason Save is disabled is on screen.
 */
export function foldedErrors(
  errors: Partial<Record<ModelDialogField, string>>,
  isNew: boolean,
): ModelDialogField[] {
  const folded = foldedSlots(isNew);
  return FIELD_ORDER.filter((field) => {
    if (errors[field] === undefined) return false;
    const slot = FIELD_SLOT[field];
    return slot !== null && folded.has(slot);
  });
}

/**
 * The fold itself: a kit `Collapsible` whose trigger is a quiet ghost button with a turning
 * chevron, over a panel that stays in the DOM and is `hidden` while closed (`keepMounted`), so
 * the fields inside keep their state and the trigger's `aria-controls` always resolves. The open
 * state is the dialog's.
 */
export function DetailsFold({
  open,
  onToggle,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    // p4: Fold
    <Collapsible open={open} onOpenChange={onToggle} className="flex flex-col gap-4">
      <CollapsibleTrigger
        render={<Button type="button" variant="ghost" size="sm" className="-ml-2 self-start" />}
      >
        <ChevronRightIcon className="motion-chevron group-data-panel-open/button:rotate-90" />
        {S.models.details}
      </CollapsibleTrigger>
      <CollapsibleContent keepMounted>
        <FieldGroup>{children}</FieldGroup>
      </CollapsibleContent>
    </Collapsible>
  );
}
