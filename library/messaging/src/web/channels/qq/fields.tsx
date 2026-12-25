/**
 * QQ's credential section: the scan first, the typed App ID and App Secret as the way for a bot the
 * scan cannot reach: folded away on a first connection, under a rule once credentials are stored.
 */
import {
  FieldDescription,
  FieldGroup,
  FieldSeparator,
  FieldSet,
  Fold,
  FoldContent,
  FoldTrigger,
  Input,
  PasswordInput,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { QQScanConnect } from "../../qq-scan-connect";
import type { ChannelFieldsProps } from "../channel-form";
import { CredentialField, StoredSecretRow, errorText } from "../fields-kit";
import type { QQFormFields } from "./form";

export function QQFields({
  sessionId,
  fields,
  patch,
  facts,
  errors,
  readOnly,
  fieldId,
  submit,
  onBound,
}: ChannelFieldsProps<QQFormFields>) {
  const appIdError = errorText(errors.appId, S.qq.appIdRequired);
  const secretError = errorText(errors.appSecret, S.qq.appSecretRequired);
  const typed = (
    <>
      <CredentialField label={S.qq.appId} htmlFor={fieldId("app-id")} error={appIdError}>
        <Input
          id={fieldId("app-id")}
          disabled={readOnly}
          required
          aria-invalid={appIdError !== undefined || undefined}
          value={fields.appId}
          onChange={(e) => patch({ appId: e.target.value })}
          className="font-mono"
          placeholder="102000000"
          autoComplete="off"
        />
      </CredentialField>
      <CredentialField
        label={S.qq.appSecret}
        hint={facts.secretConfigured ? S.qq.appSecretKeepHint : undefined}
        htmlFor={fieldId("app-secret")}
        error={secretError}
      >
        <PasswordInput
          id={fieldId("app-secret")}
          disabled={readOnly}
          required={!facts.secretConfigured}
          aria-invalid={secretError !== undefined || undefined}
          value={fields.appSecret}
          onChange={(e) => patch({ appSecret: e.target.value, clearSecret: false })}
          autoComplete="off"
        />
      </CredentialField>
      {facts.secretMasked !== null && fields.appSecret === "" && (
        <StoredSecretRow
          id={fieldId("clear-secret")}
          masked={facts.secretMasked}
          clearLabel={S.qq.clearSecret}
          checked={fields.clearSecret}
          enabled={facts.enabled}
          readOnly={readOnly}
          onChange={(checked) => patch({ clearSecret: checked })}
        />
      )}
    </>
  );
  return (
    <>
      {/* A disabled fieldset takes every control of the scan with it: a scan starts a login on the
          machine, which cannot be asked. */}
      <FieldSet disabled={readOnly}>
        <QQScanConnect
          sessionId={sessionId}
          enabled={facts.enabled}
          first={!facts.secretConfigured}
          onBound={(binding) => onBound(binding)}
        />
      </FieldSet>
      {submit === null ? (
        <>
          <FieldSeparator>{S.qq.scanOrManual}</FieldSeparator>
          {typed}
        </>
      ) : (
        <Fold>
          <FoldTrigger>{S.qq.manual}</FoldTrigger>
          <FoldContent keepMounted>
            <FieldGroup className="pt-3">
              <FieldDescription>{S.qq.manualHint}</FieldDescription>
              {typed}
              {submit}
            </FieldGroup>
          </FoldContent>
        </Fold>
      )}
    </>
  );
}
