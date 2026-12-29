/** The questions the model dialog asks over itself. */
import { ConfirmDialog } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import type { FastModeProtocol } from "../../model-catalog/index";
import type { DialogAction } from "./model-rows";

/** Fast mode is billed at the provider's premium price, which the recorded prices don't show. */
export function FastModeConfirm({
  open,
  protocol,
  onClose,
  onConfirm,
}: {
  open: boolean;
  protocol: FastModeProtocol | undefined;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title={S.models.fastModeConfirmTitle}
      description={
        <>
          {S.models.fastModeConfirmBody}
          {protocol === "anthropic" && <> {S.models.fastModeConfirmPreview}</>}
        </>
      }
      confirmLabel={S.common.confirm}
      cancelLabel={S.common.cancel}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}

/** What is asked first. A save only when it cancels a running promotion; "stop using" never. */
export type AskedAction = Exclude<DialogAction, "stopUsing">;

/** Before an action that writes the configuration, naming the model. */
export function ActionConfirm({
  action,
  name,
  promotionPct,
  jobs,
  onClose,
  onConfirm,
}: {
  action: AskedAction | null;
  name: string;
  promotionPct: number;
  /** What "Use model" would take over. */
  jobs: readonly string[];
  onClose: () => void;
  onConfirm: (action: AskedAction) => void;
}) {
  const M = S.models;
  const words = {
    save: [M.confirmCancelPromotionTitle, M.confirmCancelPromotion(name, promotionPct)],
    setDefault: [M.confirmDefaultTitle, M.confirmDefault(name)],
    setVisionModel: [M.confirmVisionModelTitle, M.confirmVisionModel(name)],
    use: [M.useModel, M.confirmUse(name, jobs)],
    remove: [M.confirmDeleteTitle, M.confirmDelete(name)],
  } as const;
  return (
    <DialogPresence when={action}>
      {(held, presence) => (
        <ConfirmDialog
          {...presence}
          title={words[held][0]}
          description={words[held][1]}
          variant={held === "remove" || held === "save" ? "destructive" : "default"}
          confirmLabel={
            held === "remove" ? M.remove : held === "save" ? S.common.save : S.common.confirm
          }
          cancelLabel={S.common.cancel}
          onClose={onClose}
          onConfirm={() => onConfirm(held)}
        />
      )}
    </DialogPresence>
  );
}
