/** Feishu's credential section: App ID (console link at its corner), App Secret, API domain. */
import { Input, PasswordInput } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { ChannelFieldsProps } from "../channel-form";
import { CredentialField, ExternalLink, StoredSecretRow, errorText } from "../fields-kit";
import type { FeishuFormFields } from "./form";

/** Where the credential is issued: the developer console's app list. */
const CREDENTIAL_SOURCE = "https://open.feishu.cn/app";

export function FeishuFields({
  fields,
  patch,
  facts,
  errors,
  readOnly,
  fieldId,
}: ChannelFieldsProps<FeishuFormFields>) {
  const appIdError = errorText(errors.appId, S.feishu.appIdRequired);
  const secretError = errorText(errors.appSecret, S.feishu.appSecretRequired);
  const domainError = errorText(errors.baseDomain, S.feishu.invalidDomain);
  return (
    <>
      <CredentialField
        label={S.feishu.appId}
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
          placeholder="cli_xxxxxxxxxxxxxxxx"
          autoComplete="off"
        />
      </CredentialField>
      <CredentialField
        label={S.feishu.appSecret}
        hint={facts.secretConfigured ? S.feishu.appSecretKeepHint : undefined}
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
          clearLabel={S.feishu.clearSecret}
          checked={fields.clearSecret}
          enabled={facts.enabled}
          readOnly={readOnly}
          onChange={(checked) => patch({ clearSecret: checked })}
        />
      )}
      <CredentialField
        label={S.feishu.baseDomain}
        optional
        htmlFor={fieldId("base-domain")}
        hint={S.feishu.baseDomainHint}
        error={domainError}
      >
        <Input
          id={fieldId("base-domain")}
          disabled={readOnly}
          aria-invalid={domainError !== undefined || undefined}
          value={fields.baseDomain}
          onChange={(e) => patch({ baseDomain: e.target.value })}
          className="font-mono"
          placeholder="https://open.feishu.cn"
          autoComplete="off"
        />
      </CredentialField>
    </>
  );
}
