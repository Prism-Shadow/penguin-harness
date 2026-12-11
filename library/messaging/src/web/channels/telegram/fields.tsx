/** Telegram's credential section: the Bot Token, with @BotFather at its corner. */
import { PasswordInput } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { ChannelFieldsProps } from "../channel-form";
import { CredentialField, ExternalLink, StoredSecretRow, errorText } from "../fields-kit";
import type { TelegramFormFields } from "./form";

/**
 * Where the credential is actually issued. Telegram has no web console: the token comes from
 * @BotFather inside the app, and this link is the one that leads there.
 */
const CREDENTIAL_SOURCE = "https://t.me/BotFather";

export function TelegramFields({
  fields,
  patch,
  facts,
  errors,
  readOnly,
  fieldId,
}: ChannelFieldsProps<TelegramFormFields>) {
  const error = errorText(errors.botToken);
  return (
    <>
      <CredentialField
        label={S.telegram.botToken}
        htmlFor={fieldId("bot-token")}
        required={!facts.secretConfigured}
        error={error}
        // Not the shared "developer console" label: this one opens @BotFather in the
        // Telegram app, and a corner link promising a console that does not exist sends
        // the reader looking for a web page Telegram has never had. The label names the
        // thing the click actually reaches — Telegram's own page for it is titled
        // "Launch @BotFather".
        link={<ExternalLink href={CREDENTIAL_SOURCE} label={S.telegram.openBotFather} />}
      >
        <PasswordInput
          id={fieldId("bot-token")}
          disabled={readOnly}
          required={!facts.secretConfigured}
          aria-invalid={error !== undefined || undefined}
          {...(facts.secretConfigured ? { placeholder: S.telegram.botTokenKeepHint } : {})}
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
    </>
  );
}
