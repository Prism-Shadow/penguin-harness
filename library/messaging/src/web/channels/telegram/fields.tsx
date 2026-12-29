/** Telegram's credential section: the Bot Token. */
import { S } from "@prismshadow/penguin-web/internal";
import type { ChannelFieldsProps } from "../channel-form";
import { SecretField, errorText } from "../fields-kit";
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
  return (
    <>
      <SecretField
        id={fieldId("bot-token")}
        clearId={fieldId("clear-token")}
        label={S.telegram.botToken}
        keepHint={S.telegram.botTokenKeepHint}
        clearLabel={S.telegram.clearToken}
        error={errorText(errors.botToken, S.telegram.botTokenRequired)}
        value={fields.botToken}
        clearing={fields.clearToken}
        facts={facts}
        readOnly={readOnly}
        onChange={(botToken) => patch({ botToken, clearToken: false })}
        onClearing={(clearToken) => patch({ clearToken })}
      />
      {submit}
    </>
  );
}
