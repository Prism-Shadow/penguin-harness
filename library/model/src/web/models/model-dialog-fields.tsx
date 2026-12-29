/** The model dialog's fields, block by block. */
import { useState } from "react";
import type { ModelRefDto, ModelThinkingDto } from "@prismshadow/penguin-server/api";
import { TriangleAlertIcon } from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Button,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  Link,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S, Currency } from "@prismshadow/penguin-web/internal";
import { MODEL_PROVIDERS, isAddableGroup, providerInfo } from "../../model-catalog/index";
import { thinkingLevelName } from "../model-picker/index";
import { CUSTOM_CONTEXT_DEFAULT } from "./custom-context";
import { inheritedConnection, type ProviderConnections } from "./connection";
import {
  hasModalityInput,
  modalityInputErrors,
  ModalityPricesEditor,
} from "./model-modality-prices";
import { clientTypeAfterProviderChange, type FieldErrors, type RowState } from "./model-rows";
import { CURRENCY_SYMBOL, decimalOnly, digitsOnly } from "./price-input";
import type { InputKind, ModelProbes } from "./use-model-probes";

/** What every part of the dialog works on: the draft, its errors to show, and its fields' ids. */
export interface DraftAt {
  form: RowState;
  set: (patch: Partial<RowState>) => void;
  canEdit: boolean;
  errors: FieldErrors;
  idFor: (field: string) => string;
}

/** What names the model: its upstream id, its name and its group; id and group are its key. */
export function IdentityFields({
  at: { form, set, canEdit, errors, idFor },
  row,
  existingRefs,
  providers,
  unroutable,
}: {
  at: DraftAt;
  row: RowState | null;
  existingRefs: readonly ModelRefDto[];
  providers: ProviderConnections;
  /** Its group can't place this id: said with the way out, before the server refuses it. */
  unroutable: boolean;
}) {
  const isNew = row === null;
  const dialogProvider = providerInfo(form.provider);
  const regroup = (provider: string) =>
    set({
      provider,
      clientType: clientTypeAfterProviderChange(
        provider,
        form.clientType,
        inheritedConnection(provider, form.modelId, providers[provider]),
      ),
    });
  /** The group list: the groups a model may sit in, then the user-defined ones. */
  const groupItems = [
    // The built-in ones that take hand-added models, and the one the row is in: no other row may be
    // moved into one, which the server refuses.
    ...MODEL_PROVIDERS.filter(
      (p) => isAddableGroup(p.id) || p.id === row?.original?.provider || p.id === form.provider,
    ).map((p) => ({ value: p.id, label: p.label })),
    ...[...new Set(existingRefs.map((r) => r.provider).concat(form.provider))]
      .filter((p) => !MODEL_PROVIDERS.some((k) => k.id === p))
      .sort()
      .map((p) => ({ value: p, label: p })),
  ];

  return (
    <>
      <Field data-invalid={errors.modelId !== undefined || undefined}>
        <div className="flex items-baseline justify-between gap-2">
          <FieldLabel htmlFor={idFor("id")}>{S.models.modelId}</FieldLabel>
          {dialogProvider?.modelsUrl && (
            <Link href={dialogProvider.modelsUrl} external variant="standalone">
              {S.models.getModelIds}
            </Link>
          )}
        </div>
        <Input
          id={idFor("id")}
          required
          value={form.modelId}
          disabled={!canEdit}
          aria-invalid={errors.modelId !== undefined || undefined}
          onChange={(e) => set({ modelId: e.target.value })}
          className="font-mono"
          autoComplete="off"
          autoFocus={isNew}
          aria-describedby={idFor("id-under")}
        />
        {errors.modelId ? (
          <FieldError id={idFor("id-under")}>{errors.modelId}</FieldError>
        ) : (
          <FieldDescription id={idFor("id-under")}>{S.models.modelIdHint}</FieldDescription>
        )}
      </Field>
      {unroutable && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertDescription>{S.models.autoRouteNone}</AlertDescription>
          {canEdit && (
            <AlertAction>
              <Button type="button" variant="outline" size="sm" onClick={() => regroup("custom")}>
                {S.models.useCustomGroup}
              </Button>
            </AlertAction>
          )}
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={idFor("name")}>{S.models.displayName}</FieldLabel>
          <Input
            id={idFor("name")}
            value={form.displayName ?? ""}
            disabled={!canEdit}
            onChange={(e) => set({ displayName: e.target.value })}
            autoComplete="off"
            placeholder={S.models.displayNameHint}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={idFor("group")}>{S.models.providerGroup}</FieldLabel>
          <Select
            items={groupItems}
            value={form.provider}
            disabled={!canEdit}
            onValueChange={(provider) => {
              if (provider !== null) regroup(provider);
            }}
          >
            <SelectTrigger id={idFor("group")} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {groupItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
    </>
  );
}

/** The context window, and a cap on the output that wins over the Agent's setting. */
export function LimitFields({
  at: { form, set, canEdit, errors, idFor },
  preset,
}: {
  at: DraftAt;
  preset: boolean;
}) {
  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      <Field data-invalid={errors.contextWindow !== undefined || undefined}>
        <FieldLabel htmlFor={idFor("context")}>{S.models.contextWindow}</FieldLabel>
        <InputGroup>
          <InputGroupInput
            id={idFor("context")}
            value={form.contextWindow}
            inputMode="numeric"
            disabled={!canEdit}
            aria-invalid={errors.contextWindow !== undefined || undefined}
            onChange={(e) => set({ contextWindow: digitsOnly(e.target.value) })}
            className="font-mono"
          />
          <InputGroupAddon align="inline-end">
            <InputGroupText>{S.models.tokenUnit}</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
        {errors.contextWindow ? (
          <FieldError>{errors.contextWindow}</FieldError>
        ) : (
          <FieldDescription>
            {preset
              ? S.models.contextWindowHint
              : S.models.contextWindowDefaultHint(CUSTOM_CONTEXT_DEFAULT)}
          </FieldDescription>
        )}
      </Field>
      <Field data-invalid={errors.maxTokens !== undefined || undefined}>
        <FieldLabel htmlFor={idFor("max")}>{S.models.maxTokens}</FieldLabel>
        <InputGroup>
          <InputGroupInput
            id={idFor("max")}
            value={form.maxTokens}
            inputMode="numeric"
            disabled={!canEdit}
            aria-invalid={errors.maxTokens !== undefined || undefined}
            onChange={(e) => set({ maxTokens: digitsOnly(e.target.value) })}
            className="font-mono"
          />
          <InputGroupAddon align="inline-end">
            <InputGroupText>{S.models.tokenUnit}</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
        {errors.maxTokens ? (
          <FieldError>{errors.maxTokens}</FieldError>
        ) : (
          <FieldDescription>{S.models.maxTokensTitle}</FieldDescription>
        )}
      </Field>
    </div>
  );
}

/** The list price, a running promotion apart: typing a different price cancels it. */
export function PriceFields({
  at: { form, set, canEdit, errors, idFor },
  currency,
  promotion,
  modalityErrors,
  autoFocus,
}: {
  at: DraftAt;
  currency: Currency;
  promotion: number | undefined;
  /** Once the draft changed; a wrong field keeps its table open. */
  modalityErrors: ReturnType<typeof modalityInputErrors>;
  autoFocus: boolean;
}) {
  // Open from the start when the row has such prices, so that none is hidden.
  const [modalityOpen, setModalityOpen] = useState(() => hasModalityInput(form.modalityInputs));
  return (
    <div className="flex flex-col gap-2">
      <div className="grid items-start gap-4 sm:grid-cols-3">
        {(
          [
            ["cacheRead", S.models.priceCacheRead, form.cacheRead],
            ["cacheWrite", S.models.priceCacheWrite, form.cacheWrite],
            ["output", S.models.priceOutput, form.output],
          ] as Array<[keyof FieldErrors & keyof RowState, string, string]>
        ).map(([key, label, value]) => (
          <Field key={key} data-invalid={errors[key] !== undefined || undefined}>
            <FieldLabel htmlFor={idFor(key)}>{label}</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <InputGroupText>{CURRENCY_SYMBOL[currency]}</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput
                id={idFor(key)}
                value={value}
                inputMode="decimal"
                disabled={!canEdit}
                aria-invalid={errors[key] !== undefined || undefined}
                aria-describedby={idFor("price-rule")}
                autoFocus={autoFocus && key === "cacheRead"}
                onChange={(e) => set({ [key]: decimalOnly(e.target.value) })}
                className="text-right font-mono"
              />
              <InputGroupAddon align="inline-end">
                <InputGroupText>{S.models.priceUnitShort}</InputGroupText>
              </InputGroupAddon>
            </InputGroup>
            <FieldError>{errors[key]}</FieldError>
          </Field>
        ))}
      </div>
      <FieldDescription id={idFor("price-rule")}>{S.models.priceBlankHint}</FieldDescription>
      {promotion !== undefined && (
        <FieldDescription>
          {S.models.promotionPriceHint(Math.round(promotion * 100))}
        </FieldDescription>
      )}
      {form.modalityInputs !== undefined && (
        <ModalityPricesEditor
          // A wrong field keeps the table open: Save never waits on something out of view.
          open={modalityOpen || Object.keys(modalityErrors).length > 0}
          onToggle={() => setModalityOpen((v) => !v)}
          inputs={form.modalityInputs}
          errors={modalityErrors}
          canEdit={canEdit}
          currencySymbol={CURRENCY_SYMBOL[currency]}
          onChange={(key, value) =>
            set({ modalityInputs: { ...form.modalityInputs!, [key]: decimalOnly(value) } })
          }
        />
      )}
    </div>
  );
}

/** Whether a new model takes images or audio, with a check that asks it. */
export function InputSwitch({
  at: { form, canEdit, idFor },
  kind,
  saving,
  probes,
  onChange,
}: {
  at: DraftAt;
  kind: InputKind;
  saving: boolean;
  probes: ModelProbes;
  onChange: (kind: InputKind, enabled: boolean) => void;
}) {
  const vision = kind === "vision";
  const label = vision ? S.models.vision : S.models.audioInput;
  const pending = probes.detectingInput === kind;
  const id = idFor(vision ? "vision" : "audio");
  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {/* Off, images are read by the vision model. */}
        {vision && !form.vision && (
          <FieldDescription>{S.models.visionOffProxyHint}</FieldDescription>
        )}
      </FieldContent>
      {/* A real (tiny) request the provider may charge for: a double press counts once. */}
      {canEdit && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="outline"
                size="xs"
                // Taller than the label's line, which it stands on with the switch.
                className="-my-1"
                aria-label={vision ? S.models.detectVision : S.models.detectAudio}
                disabled={saving || probes.detecting || probes.detectingInput !== null}
                focusableWhenDisabled
                onClick={(event) => {
                  if (event.detail < 2) void probes.detectInput(kind);
                }}
              />
            }
          >
            {pending && <Spinner />}
            {pending ? S.models.detecting : S.models.detectInput}
          </TooltipTrigger>
          <TooltipContent>{S.models.detectInputHint}</TooltipContent>
        </Tooltip>
      )}
      <Switch
        id={id}
        checked={form[kind] === true}
        disabled={!canEdit || saving || pending}
        onCheckedChange={(enabled) => onChange(kind, enabled)}
        aria-label={label}
      />
    </Field>
  );
}

/** The provider's faster tier. Turning it on is asked first; off is at once. */
export function FastModeField({
  at: { form, set, canEdit, idFor },
  supported,
  onTurnOn,
}: {
  at: DraftAt;
  supported: boolean;
  onTurnOn: () => void;
}) {
  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={idFor("fast")} info={S.models.fastModeInfo}>
          {S.models.fastMode}
        </FieldLabel>
        {/* A stored one that the connection can't use: it stays so that it can be turned off. */}
        {form.fastMode && !supported && (
          <FieldDescription className="flex items-start gap-1.5">
            <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0 text-warning-mark" />
            {S.models.fastModeUnsupported}
          </FieldDescription>
        )}
      </FieldContent>
      <Switch
        id={idFor("fast")}
        checked={form.fastMode}
        disabled={!canEdit}
        onCheckedChange={(fastMode) => {
          if (fastMode) onTurnOn();
          else set({ fastMode: false });
        }}
        aria-label={S.models.fastMode}
      />
    </Field>
  );
}

/** Narrows the levels the thinking pickers list. All of them on stores nothing; one is no choice. */
export function ThinkingField({
  at: { form, set, canEdit },
  opening,
  derivedThinking,
  connected,
}: {
  at: DraftAt;
  opening: RowState;
  derivedThinking: ModelThinkingDto["derived"];
  /** The draft has the connection it was saved with, which the levels were derived for. */
  connected: boolean;
}) {
  // A custom Chat Completions row: nothing ticked sends no level, two or more ticked opt it in.
  const optInByOverride = opening.thinking?.optIn === "override";
  // The chips name each level on the model's full list, so a narrowing never relabels them.
  const chipRow = opening.thinking
    ? { thinking: { ...opening.thinking, levels: derivedThinking } }
    : undefined;
  const chosenThinking = derivedThinking.filter((level) =>
    form.thinkingLevels === null ? !optInByOverride : form.thinkingLevels.includes(level),
  );
  return (
    <Field>
      <FieldLabel
        info={optInByOverride ? S.models.thinkingLevelsOptInInfo : S.models.thinkingLevelsInfo}
      >
        {S.models.thinkingLevels}
      </FieldLabel>
      {connected ? (
        <>
          <ToggleGroup
            multiple
            variant="outline"
            size="sm"
            className="flex-wrap"
            aria-label={S.models.thinkingLevels}
            disabled={!canEdit}
            value={chosenThinking}
            onValueChange={(values: string[]) => {
              const kept = derivedThinking.filter((level) => values.includes(level));
              if (optInByOverride) {
                // One ticked level is a draft on the way to two; it saves as no override.
                set({ thinkingLevels: kept.length === 0 ? null : kept });
                return;
              }
              if (values.length < 2) return;
              set({ thinkingLevels: kept.length === derivedThinking.length ? null : kept });
            }}
          >
            {derivedThinking.map((level) => (
              <ToggleGroupItem
                key={level}
                value={level}
                disabled={
                  !optInByOverride && chosenThinking.length <= 2 && chosenThinking.includes(level)
                }
              >
                {thinkingLevelName(chipRow, level)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <FieldDescription>
            {optInByOverride ? S.models.thinkingLevelsOptIn : S.models.thinkingLevelsMin}
          </FieldDescription>
        </>
      ) : (
        <FieldDescription>{S.models.thinkingLevelsSaveFirst}</FieldDescription>
      )}
    </Field>
  );
}
