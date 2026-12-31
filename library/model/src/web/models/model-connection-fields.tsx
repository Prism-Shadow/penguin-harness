/** The model dialog's connection: its key and its base URL. */

import {
  Button,
  Checkbox,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  Link,
  PasswordInput,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S, formatDateTime } from "@prismshadow/penguin-web/internal";
import { providerInfo } from "../../model-catalog/index";
import { protocolPathForModel } from "./protocol-path";
import { ProtocolSuffixMenu, useSuffixAlign } from "./protocol-suffix";
import { protocolSelectorValue } from "./protocol-types";
import type { EffectiveConnection } from "@prismshadow/penguin-core/model-connection";
import type { DraftAt } from "./model-dialog-fields";
import type { ModelProbes } from "./use-model-probes";

/** The key with its test: what is typed is what is tested, before it is saved. */
export function KeyField({
  at: { form, set, canEdit, idFor },
  hint: apiKeyHint,
  envNote,
  liveEnvKey,
  testing,
  onTest,
  autoFocus,
}: {
  at: DraftAt;
  hint: string;
  envNote: string | undefined;
  /** The variable a blank key would follow, for the draft as it stands. */
  liveEnvKey: string | undefined;
  testing: boolean;
  onTest: () => void;
  autoFocus: boolean;
}) {
  const dialogProvider = providerInfo(form.provider);
  return (
    <Field>
      <div className="flex items-baseline justify-between gap-2">
        <FieldLabel htmlFor={idFor("key")}>{S.models.apiKey}</FieldLabel>
        {dialogProvider?.apiKeyUrl && (
          <Link href={dialogProvider.apiKeyUrl} external variant="standalone">
            {S.models.getApiKey}
          </Link>
        )}
      </div>
      <div className="flex items-center gap-2">
        <PasswordInput
          id={idFor("key")}
          autoFocus={autoFocus}
          value={form.apiKeyInput}
          disabled={!canEdit}
          onChange={(e) => set({ apiKeyInput: e.target.value, clearApiKey: false })}
          className="font-mono"
          autoComplete="off"
          placeholder={apiKeyHint}
        />
        {canEdit && (
          <Button
            type="button"
            variant="outline"
            disabled={testing || !form.modelId.trim()}
            onClick={() => onTest()}
          >
            {testing && <Spinner />}
            {testing ? S.models.testing : S.models.testConnection}
          </Button>
        )}
      </div>
      {envNote && <FieldDescription>{envNote}</FieldDescription>}
      {/* The stored key as the server masks it, when it was set, and the box that clears it. */}
      {form.credential?.apiKeyMasked && !form.apiKeyInput && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground">
          <span className="font-mono">{form.credential.apiKeyMasked}</span>
          {form.credential.createdAt && (
            <span>
              {S.common.created} {formatDateTime(form.credential.createdAt)}
            </span>
          )}
          {canEdit && (
            <Field orientation="horizontal" className="w-auto">
              <Checkbox
                id={idFor("clear")}
                checked={form.clearApiKey}
                onCheckedChange={(on) => set({ clearApiKey: on })}
              />
              <FieldLabel htmlFor={idFor("clear")} className="font-normal">
                {S.models.clearApiKey}
              </FieldLabel>
            </Field>
          )}
        </div>
      )}
      {/* The mask is the saved row's: hidden once the draft resolves to another variable. */}
      {!form.credential?.apiKeyMasked &&
        form.envKeyMasked !== undefined &&
        liveEnvKey === form.envKey &&
        !form.apiKeyInput && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground">
            <span className="font-mono">{form.envKeyMasked}</span>
            <span>{S.models.readFromEnv}</span>
          </div>
        )}
    </Field>
  );
}

/** The base URL, its end the protocol's path: the picker where the group leaves the protocol open. */
export function UrlField({
  at: { form, set, canEdit, errors, idFor },
  required: baseUrlRequired,
  hint,
  inherited,
  selectable,
  probes,
}: {
  at: DraftAt;
  required: boolean;
  hint: string;
  inherited: EffectiveConnection;
  /** The draft's protocol can be picked (protocolSelectable). */
  selectable: boolean;
  probes: ModelProbes;
}) {
  const suffixAlign = useSuffixAlign();
  const showProtocolPicker = selectable && canEdit;
  const protocolPath = protocolPathForModel(
    form.provider,
    form.clientType.trim() || inherited.clientType || "",
    form.modelId,
  );
  const protocolChoice = protocolSelectorValue(form.clientType);
  const followGroup =
    inherited.clientType !== undefined
      ? {
          label: S.models.protocolFollowGroup,
          description: S.models.protocolNames[inherited.clientType] ?? inherited.clientType,
          onPick: () => probes.pickProtocol(null),
        }
      : undefined;
  // Neither chosen nor inherited: the default's path would read as a decision nobody made.
  const suffixLabel =
    showProtocolPicker && protocolChoice === null && followGroup === undefined
      ? S.models.protocolUnset
      : protocolPath;

  return (
    <Field data-invalid={errors.baseUrl !== undefined || undefined}>
      <FieldLabel htmlFor={idFor("url")} info={S.models.baseUrlSuffixTitle}>
        {S.models.baseUrl}
      </FieldLabel>
      <div className="flex items-center gap-2 max-md:flex-col max-md:items-start">
        <InputGroup>
          <InputGroupInput
            id={idFor("url")}
            required={baseUrlRequired}
            value={form.baseUrl}
            disabled={!canEdit}
            aria-invalid={errors.baseUrl !== undefined || undefined}
            onChange={(e) => {
              probes.forgetFailure();
              set({ baseUrl: e.target.value });
            }}
            className="font-mono"
            placeholder={hint}
          />
          <InputGroupAddon align={suffixAlign}>
            {showProtocolPicker ? (
              <ProtocolSuffixMenu
                value={protocolChoice}
                path={suffixLabel}
                detecting={probes.detecting}
                tone={probes.detectFailed ? "warn" : null}
                follow={followGroup}
                onPick={probes.pickProtocol}
              />
            ) : (
              <InputGroupText className="font-mono">{protocolPath}</InputGroupText>
            )}
          </InputGroupAddon>
        </InputGroup>
        {showProtocolPicker && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  disabled={probes.detecting}
                  focusableWhenDisabled
                  onClick={() => void probes.detectFromButton()}
                />
              }
            >
              {probes.detecting && <Spinner />}
              {probes.detecting ? S.models.detecting : S.models.detectProtocol}
            </TooltipTrigger>
            <TooltipContent>{S.models.detectProtocolHint}</TooltipContent>
          </Tooltip>
        )}
      </div>
      <FieldError>{errors.baseUrl}</FieldError>
    </Field>
  );
}
