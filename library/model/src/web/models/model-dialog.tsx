/** One model's dialog: a new one's settings, or a saved one's facts, use and settings. */
import { Fragment, useEffect, useId, useState, type ReactNode } from "react";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldDescription,
  FieldGroup,
  Spinner,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
import { S, Currency, fractionOff, focusFirstInvalid } from "@prismshadow/penguin-web/internal";
import { PENGUIN_GO_PROVIDER_ID } from "../../model-catalog/index";
import { canonicalClientType } from "@prismshadow/penguin-core/model-connection";
import {
  DEFAULT_CUSTOM_CLIENT_TYPE,
  isCustomLikeGroup,
  isGenericProtocolClientType,
  needsProtocolDetectOnSave,
} from "./protocol-types";
import { ModelFacts, ModelHeader } from "./model-facts";
import { ModelUse, ModelUses } from "./model-uses";
import { inheritedConnection, type ProviderConnections } from "./connection";
import { type UsageTarget } from "./default-models";
import { modalityInputErrors } from "./model-modality-prices";
import {
  DetailsFold,
  MODEL_DIALOG_SLOTS,
  foldedErrors,
  foldedSlots,
  type ModelDialogSlot,
} from "./model-dialog-details";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import {
  OPENAI_COMPATIBLE_CLIENT_TYPES,
  fastModeState,
  isPreset,
  modelLabelOf,
  trimmedRow,
  unroutableFix,
  type DialogAction,
  type FieldErrors,
  type RowState,
} from "./model-rows";
import { draftErrors, draftHints, openingRow, rowToSave } from "./model-draft";
import { useModelProbes, type InputKind } from "./use-model-probes";
import {
  FastModeField,
  IdentityFields,
  InputSwitch,
  LimitFields,
  PriceFields,
  ThinkingField,
  type DraftAt,
} from "./model-dialog-fields";
import { KeyField, UrlField } from "./model-connection-fields";
import { ActionConfirm, FastModeConfirm, type AskedAction } from "./model-dialog-confirms";

/** The scope of its draft, for a leave that is asked about (guardLeave). */
export const MODEL_DRAFT = "model-dialog";

export function ModelDialog({
  open = true,
  onOpenChangeComplete,
  projectId,
  row,
  addProvider,
  movedToCustom,
  openAt,
  existingRefs,
  providers,
  detectedEnvKeys,
  currency,
  canEdit,
  isDefault,
  isVisionModel,
  usage,
  usageBusy,
  usedTokens,
  onClose,
  onSubmit,
}: {
  projectId: string;
  row: RowState | null;
  /** The group a new model goes to. */
  addProvider: string;
  /** Opened to move the row into the custom group. */
  movedToCustom: boolean;
  /** Opened for the key or the price, the caret in it. */
  openAt: "key" | "price" | null;
  existingRefs: ModelRefDto[];
  /** Every group's stored connection, which blank fields follow. */
  providers: ProviderConnections;
  /** The variables the server saw a value for (detectedEnvKeys). */
  detectedEnvKeys: ReadonlySet<string>;
  currency: Currency;
  canEdit: boolean;
  isDefault: boolean;
  isVisionModel: boolean;
  /** The bindings the saved model can serve (default-models.tsx), each marked when it is chosen. */
  usage: readonly UsageTarget[];
  /** A binding write is in flight. */
  usageBusy: boolean;
  /** Lifetime Tokens spent on the saved model; undefined while nobody has read them. */
  usedTokens: number | undefined;
  onClose: () => void;
  /** Writes the row; resolves with whether it landed (the host closes the dialog when it did). */
  onSubmit: (row: RowState, action: DialogAction) => Promise<boolean>;
} & DialogPresenceProps) {
  const [opening] = useState(() =>
    openingRow(row, { addProvider, movedToCustom, providers, currency }),
  );
  const draft = useFormDraft(opening, { normalize: trimmedRow, scope: MODEL_DRAFT });
  // What was detected holds for one connection only; an edit of it drops the answers, not the
  // choices made by hand, which are in the draft.
  const [detectedInputs, setDetectedInputs] = useState<Partial<Record<InputKind, boolean>> | null>(
    null,
  );
  const form = { ...draft.draft, ...detectedInputs };
  const isNew = row === null;
  const preset = row !== null && isPreset(row);
  const group = providers[form.provider];
  const inherited = inheritedConnection(form.provider, form.modelId, group, form.baseUrl);
  /** The protocol the draft is used with; "" is routed by the id. */
  const effectiveClientType = form.clientType.trim() || inherited.clientType || "";
  const unroutable = unroutableFix(form.provider, form.modelId, effectiveClientType) !== null;
  /** Closed whenever the dialog opens, unless something in it is what it was opened for. */
  const [detailsOpen, setDetailsOpen] = useState(
    () => openAt !== null || movedToCustom || (row !== null && unroutable),
  );
  /** The write is in flight, the question of its protocol included. */
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState<AskedAction | null>(null);
  const [confirmingFastMode, setConfirmingFastMode] = useState(false);
  /** The loaded row's running promotion, explained under the price fields. */
  const promotion = fractionOff(row?.discount);
  const { protocol: fastProtocol, show: showFastMode } = fastModeState(form, inherited);

  const set = (patch: Partial<RowState>) => {
    if (
      "modelId" in patch ||
      "provider" in patch ||
      "clientType" in patch ||
      "baseUrl" in patch ||
      "apiKeyInput" in patch ||
      "clearApiKey" in patch
    ) {
      setDetectedInputs(null);
    }
    draft.patch(patch);
  };

  const probes = useModelProbes({
    projectId,
    form,
    isNew,
    canEdit,
    saving,
    group,
    inherited,
    set,
    patch: draft.patch,
    onDetected: (kind, supported) => setDetectedInputs((prev) => ({ ...prev, [kind]: supported })),
  });

  // The server derived the thinking levels for the connection the row was saved with.
  const savedConnection =
    !isNew &&
    form.provider === opening.provider &&
    form.modelId.trim() === opening.modelId.trim() &&
    form.clientType.trim() === opening.clientType.trim() &&
    form.baseUrl.trim() === opening.baseUrl.trim();
  const derivedThinking = savedConnection ? (opening.thinking?.derived ?? []) : [];
  // An older server reports nothing, and a model with one level or none has nothing to narrow.
  const showThinking = savedConnection
    ? derivedThinking.length >= 2
    : isNew || opening.thinking !== undefined;

  // An endpoint behind a client that speaks OpenAI's protocol can't be guessed, and Penguin Go's
  // shared key must never reach a vendor's default one. The group's own URL fills a blank field.
  const openAiLike =
    OPENAI_COMPATIBLE_CLIENT_TYPES.has(effectiveClientType.toLowerCase()) ||
    isCustomLikeGroup(form.provider);
  const baseUrlRequired =
    (form.provider === PENGUIN_GO_PROVIDER_ID || (!preset && openAiLike)) &&
    !inherited.baseUrl?.trim();
  /** Custom and a person's own groups leave the protocol open, unless the row is pinned to another. */
  const customLikeGroup = isCustomLikeGroup(form.provider);
  const protocolSelectable =
    customLikeGroup && isGenericProtocolClientType(form.clientType) && !preset;

  const fieldErrors = draftErrors(form, existingRefs, baseUrlRequired);
  const modalityErrors = modalityInputErrors(form.modalityInputs);
  const valid = Object.keys(fieldErrors).length === 0 && Object.keys(modalityErrors).length === 0;
  /** The move it was opened to make counts, and closing asks nothing about it. */
  const changed = draft.dirty || movedToCustom;
  /** The bindings it can serve and is not chosen for yet: what a tool model's "Use model" takes. */
  const pendingUse = usage.filter((target) => !target.current);
  /** The ones it is chosen for: what "Stop using model" takes it off, and its In use tag. */
  const heldUse = usage.filter((target) => target.current);
  // Checked on Add or Save; after the first press, as the fields change.
  const [submitted, setSubmitted] = useState(false);
  const shownErrors: FieldErrors = submitted ? fieldErrors : {};
  /**
   * Marks the draft checked; when something is wrong, its fields say so on this render (the
   * fold opens on its own for one inside it) and the caret goes to the first. True when valid.
   */
  const check = (): boolean => {
    setSubmitted(true);
    if (valid) return true;
    focusFirstInvalid();
    return false;
  };
  // A wrong field in the closed fold opens it; keyed on which are wrong, so folding it again holds.
  const foldedWrong = foldedErrors(
    submitted ? { ...fieldErrors, modalityPrices: Object.values(modalityErrors)[0] } : {},
    isNew,
    baseUrlRequired,
  ).join(" ");
  useEffect(() => {
    if (foldedWrong !== "") setDetailsOpen(true);
  }, [foldedWrong]);

  const built = valid ? rowToSave(form, row, currency) : null;

  /**
   * Writes, and waits: the host closes the dialog once the write landed, and a refused one leaves the
   * draft. A save whose protocol is unset asks the endpoint first and takes the compatible client when
   * nothing answers. Set default and vision write the draft with them; remove names the row as loaded.
   */
  const submit = async (action: DialogAction) => {
    let next: RowState;
    if (action === "remove") next = form;
    else if (built !== null) next = built.row;
    else return;
    setSaving(true);
    let closed = false;
    try {
      if (needsProtocolDetectOnSave(action, next.provider, next.clientType, inherited)) {
        const detected = await probes.detectForSave();
        next = {
          ...next,
          clientType: detected?.clientType ?? DEFAULT_CUSTOM_CLIENT_TYPE,
          // A base URL the probe corrected comes along with its protocol.
          ...(detected?.baseUrl !== undefined ? { baseUrl: detected.baseUrl } : {}),
        };
      }
      closed = await onSubmit(next, action);
    } finally {
      if (!closed) setSaving(false);
    }
  };
  /** Every way out — Cancel, Esc, the ×, a press outside — asks first while the draft holds edits. */
  const requestClose = useGuardedClose(onClose, draft.scope, { locked: saving });

  const ids = useId();
  const idFor = (field: string) => `${ids}-${field}`;
  const at: DraftAt = { form, set, canEdit, errors: shownErrors, idFor };
  const { apiKeyHint, baseUrlHint, envNote, liveEnvKey } = draftHints(
    form,
    group,
    inherited,
    detectedEnvKeys,
    baseUrlRequired,
  );
  // Which protocol a new model will speak, or how to set one; one routed by its id needs no note.
  const inheritedProtocolName =
    inherited.clientType !== undefined
      ? (S.models.protocolNames[inherited.clientType] ?? inherited.clientType)
      : undefined;
  const addNote =
    inheritedProtocolName !== undefined
      ? inherited.baseUrl !== undefined
        ? S.models.addProtocolHintInherit(inheritedProtocolName)
        : S.models.addProtocolHintPinned(inheritedProtocolName)
      : customLikeGroup
        ? S.models.addProtocolHintDetect
        : undefined;

  const inputSwitch = (kind: InputKind) => (
    <InputSwitch
      at={at}
      kind={kind}
      saving={saving}
      probes={probes}
      onChange={(kind, enabled) => {
        const { [kind]: _dropped, ...rest } = detectedInputs ?? {};
        setDetectedInputs(rest);
        set({ [kind]: enabled });
      }}
    />
  );

  const chat = form.chatEligible !== false;
  /** One of the Project's two pointers at a chat model: held by this one, or the way to give it. */
  const pointerUse = (title: string, held: boolean, action: AskedAction, verb: string) => (
    <ModelUse title={title}>
      {held ? (
        <span className="text-muted-foreground">{S.models.inUse}</span>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={saving}
          aria-label={`${title}: ${verb}`}
          onClick={() => {
            // It writes the draft with it, so the draft is checked first, as on Save.
            if (check()) setConfirming(action);
          }}
        >
          {verb}
        </Button>
      )}
    </ModelUse>
  );
  const slots: Record<ModelDialogSlot, ReactNode> = {
    identity: (
      <IdentityFields
        at={at}
        row={row}
        existingRefs={existingRefs}
        providers={providers}
        unroutable={unroutable}
      />
    ),
    // A tool model is chosen for every binding it can serve at once, or taken off them all. A binding
    // names the saved model, so that waits while the draft holds edits.
    use: canEdit && !isNew && (chat || usage.length > 0) && (
      <ModelUses>
        {chat ? (
          <>
            {pointerUse(S.defaultModels.chatModel, isDefault, "setDefault", S.models.useAsDefault)}
            {row.vision &&
              pointerUse(
                S.models.visionModelBadge,
                isVisionModel,
                "setVisionModel",
                S.models.useAsVision,
              )}
          </>
        ) : (
          <ModelUse
            title={S.models.useJobs(
              (pendingUse.length > 0 ? pendingUse : heldUse).map((target) => target.title),
            )}
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving || changed || usageBusy}
              onClick={() => {
                if (pendingUse.length > 0) setConfirming("use");
                else void submit("stopUsing");
              }}
            >
              {pendingUse.length > 0 ? S.models.useModel : S.models.stopUsing}
            </Button>
          </ModelUse>
        )}
      </ModelUses>
    ),
    apiKey: (
      <KeyField
        at={at}
        hint={apiKeyHint}
        envNote={envNote}
        liveEnvKey={liveEnvKey}
        testing={probes.testing}
        onTest={() => void probes.runTest()}
        autoFocus={openAt === "key"}
      />
    ),
    baseUrl: (
      <UrlField
        at={at}
        required={baseUrlRequired}
        hint={baseUrlHint}
        inherited={inherited}
        selectable={protocolSelectable}
        probes={probes}
      />
    ),
    limits: <LimitFields at={at} preset={preset} />,
    pricing: (
      <PriceFields
        at={at}
        currency={currency}
        promotion={promotion}
        modalityErrors={changed ? modalityErrors : {}}
        autoFocus={openAt === "price"}
      />
    ),
    capabilities: (isNew || showFastMode) && (
      <>
        {isNew && inputSwitch("vision")}
        {isNew && inputSwitch("audioInput")}
        {showFastMode && (
          <FastModeField
            at={at}
            supported={fastProtocol !== undefined}
            onTurnOn={() => setConfirmingFastMode(true)}
          />
        )}
      </>
    ),
    thinking: showThinking && (
      <ThinkingField
        at={at}
        opening={opening}
        derivedThinking={derivedThinking}
        connected={savedConnection}
      />
    ),
  };
  const folded = foldedSlots(isNew, baseUrlRequired);
  /** The blocks in view (`false`) or in the fold (`true`), in the dialog's order; absent ones skipped. */
  const slotNodes = (inFold: boolean) =>
    MODEL_DIALOG_SLOTS.filter((slot) => folded.has(slot) === inFold && slots[slot]).map((slot) => (
      <Fragment key={slot}>{slots[slot]}</Fragment>
    ));
  const busy = saving || probes.detecting;

  return (
    <Dialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        {row ? (
          <ModelHeader row={row} currency={currency} />
        ) : (
          <DialogHeader>
            <DialogTitle>{S.models.addTitle}</DialogTitle>
          </DialogHeader>
        )}
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!canEdit || busy) return;
            // An unchanged model has nothing to write; a new one is checked however empty.
            if (!isNew && !changed) return;
            if (!check()) return;
            if (built?.cancelsPromotion === true && promotion !== undefined) setConfirming("save");
            else void submit("save");
          }}
        >
          <DialogBody>
            <FieldGroup>
              {row && <ModelFacts row={row} currency={currency} usedTokens={usedTokens} />}
              {slotNodes(false)}
              {/* A protocol the dialog cannot edit, unless it is what the model would follow anyway. */}
              {!isNew &&
                !preset &&
                !protocolSelectable &&
                form.clientType &&
                form.clientType !== inherited.clientType &&
                canonicalClientType(form.clientType) !== "openai-chat" && (
                  <FieldDescription>{S.models.clientTypeLocked(form.clientType)}</FieldDescription>
                )}
              <DetailsFold
                label={isNew ? S.models.details : S.models.advanced}
                open={detailsOpen}
                onToggle={() => setDetailsOpen((open) => !open)}
              >
                {isNew && addNote !== undefined && <FieldDescription>{addNote}</FieldDescription>}
                {slotNodes(true)}
              </DetailsFold>
            </FieldGroup>
          </DialogBody>
          {/* A saved model closed and unchanged is only looked at: its verbs come with the fold. */}
          <DialogFooter hidden={!isNew && !detailsOpen && !changed}>
            {!isNew && canEdit && (
              <Button
                type="button"
                variant="destructive"
                disabled={saving}
                onClick={() => setConfirming("remove")}
                className="sm:mr-auto"
              >
                {S.models.remove}
              </Button>
            )}
            <Button type="button" variant="outline" disabled={saving} onClick={requestClose}>
              {S.common.cancel}
            </Button>
            {canEdit && (
              // Saving may have to ask the endpoint for its protocol first, which the label says.
              <Button
                type="submit"
                disabled={busy || probes.detectingInput !== null || (!isNew && !changed)}
              >
                {busy && <Spinner />}
                {probes.detecting ? S.models.detecting : isNew ? S.models.addAction : S.common.save}
              </Button>
            )}
          </DialogFooter>
        </form>

        <FastModeConfirm
          open={confirmingFastMode}
          protocol={fastProtocol}
          onClose={() => setConfirmingFastMode(false)}
          onConfirm={() => {
            setConfirmingFastMode(false);
            set({ fastMode: true });
          }}
        />
        <ActionConfirm
          action={confirming}
          name={modelLabelOf(form.displayName, form.modelId)}
          promotionPct={Math.round((promotion ?? 0) * 100)}
          jobs={pendingUse.map((target) => target.title)}
          onClose={() => setConfirming(null)}
          onConfirm={(action) => {
            setConfirming(null);
            void submit(action);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
