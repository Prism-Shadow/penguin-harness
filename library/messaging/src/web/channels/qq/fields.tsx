/**
 * QQ's credential section: the scan block first, the typed App ID and App Secret below it as
 * the fallback for a bot the scan cannot reach, and the replies-only rule under them.
 */
import {
  Alert,
  AlertDescription,
  FieldSeparator,
  FieldSet,
  Input,
  PasswordInput,
} from "@prismshadow/penguin-kit";
import { InfoIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import { QQScanConnect } from "../../qq-scan-connect";
import type { ChannelFieldsProps } from "../channel-form";
import { CredentialField, ExternalLink, StoredSecretRow, errorText } from "../fields-kit";
import type { QQFormFields } from "./form";

/**
 * Where the credential is issued. The trailing slash is load-bearing and must not be tidied
 * away: /qqbot/dashboard answers 404, while /qqbot/ alone serves a 700-byte shell that only
 * lands anywhere because the retired hash-route app still redirects out of it.
 */
const CREDENTIAL_SOURCE = "https://q.qq.com/qqbot/dashboard/";

export function QQFields({
  sessionId,
  fields,
  patch,
  facts,
  errors,
  readOnly,
  fieldId,
  scanId,
  onBound,
}: ChannelFieldsProps<QQFormFields>) {
  const appIdError = errorText(errors.appId, S.qq.appIdRequired);
  const secretError = errorText(errors.appSecret, S.qq.appSecretRequired);
  return (
    <>
      {/* The easy path leads: scanning is what most people will do, and the fields below
          are the fallback for a bot the scan cannot reach. Both are inside this channel's
          section, so nothing above the fields moves when the QR opens. */}
      {/* A disabled fieldset takes every control of the scan with it: a scan starts a login
          on the machine, which cannot be asked. */}
      <FieldSet id={scanId} disabled={readOnly}>
        <QQScanConnect
          sessionId={sessionId}
          enabled={facts.enabled}
          onBound={(binding) => onBound(binding)}
        />
      </FieldSet>
      <FieldSeparator>{S.qq.scanOrManual}</FieldSeparator>
      <CredentialField
        label={S.qq.appId}
        htmlFor={fieldId("app-id")}
        error={appIdError}
        link={<ExternalLink href={CREDENTIAL_SOURCE} label={S.messaging.console} />}
      >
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
      {/* The one channel whose rule cannot wait for a collapsed fold: QQ delivers only
          replies to messages sent from QQ, so a user who binds it and then types in the
          web app sees nothing arrive and concludes the binding is broken. It sits under
          this channel's fields rather than above them, which keeps the controls at the
          same height across channels. */}
      <Alert variant="info">
        <InfoIcon />
        <AlertDescription>{S.qq.repliesOnly}</AlertDescription>
      </Alert>
    </>
  );
}
