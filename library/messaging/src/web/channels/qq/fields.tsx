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
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { QQScanConnect } from "../../qq-scan-connect";
import type { ChannelFieldsProps } from "../channel-form";
import { CredentialField, SecretField, errorText } from "../fields-kit";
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
  const typed = (
    <>
      <CredentialField
        id={fieldId("app-id")}
        label={S.qq.appId}
        error={errorText(errors.appId, S.qq.appIdRequired)}
        value={fields.appId}
        placeholder="102000000"
        readOnly={readOnly}
        onChange={(appId) => patch({ appId })}
      />
      <SecretField
        id={fieldId("app-secret")}
        clearId={fieldId("clear-secret")}
        label={S.qq.appSecret}
        keepHint={S.qq.appSecretKeepHint}
        clearLabel={S.qq.clearSecret}
        error={errorText(errors.appSecret, S.qq.appSecretRequired)}
        value={fields.appSecret}
        clearing={fields.clearSecret}
        facts={facts}
        readOnly={readOnly}
        onChange={(appSecret) => patch({ appSecret, clearSecret: false })}
        onClearing={(clearSecret) => patch({ clearSecret })}
      />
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
          onBound={onBound}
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
