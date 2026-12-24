/** Telegram's credential section: the Bot Token. */
import { PasswordInput } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { ChannelFieldsProps } from "../channel-form";
import { CredentialField, StoredSecretRow, errorText } from "../fields-kit";
import type { TelegramFormFields } from "./form";

export function TelegramFields({
  fields,
  patch,
  facts,
  errors,
  readOnly,
  fieldId,
  submit,
}: ChannelFieldsProps<TelegramFormFields>) {
  const error = errorText(errors.botToken, S.telegram.botTokenRequired);
  return (
    <>
      <CredentialField
        label={S.telegram.botToken}
        hint={facts.secretConfigured ? S.telegram.botTokenKeepHint : undefined}
        htmlFor={fieldId("bot-token")}
        error={error}
      >
        <PasswordInput
          id={fieldId("bot-token")}
          disabled={readOnly}
          required={!facts.secretConfigured}
          aria-invalid={error !== undefined || undefined}
          value={fields.botToken}
          onChange={(e) => patch({ botToken: e.target.value, clearToken: false })}
          autoComplete="off"
        />
      </CredentialField>
      {facts.secretMasked !== null && fields.botToken === "" && (
        <StoredSecretRow
          id={fieldId("clear-token")}
          masked={facts.secretMasked}
          clearLabel={S.telegram.clearToken}
          checked={fields.clearToken}
          enabled={facts.enabled}
          readOnly={readOnly}
          onChange={(checked) => patch({ clearToken: checked })}
        />
      )}
      {submit}
    </>
  );
}
