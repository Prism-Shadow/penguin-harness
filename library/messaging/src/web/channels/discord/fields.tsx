/** Discord's credential section: the Bot Token, with the developer portal at its corner. */
import { PasswordInput } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import type { ChannelFieldsProps } from "../channel-form";
import { CornerLinkedField, ExternalLink, StoredSecretRow, errorText } from "../fields-kit";
import type { DiscordFormFields } from "./form";

/**
 * Where the credential is actually issued: the application list, each entry's Bot page
 * holding the "Reset Token" that reveals one.
 */
const CREDENTIAL_SOURCE = "https://discord.com/developers/applications";

export function DiscordFields({
  fields,
  patch,
  facts,
  errors,
  readOnly,
  fieldId,
}: ChannelFieldsProps<DiscordFormFields>) {
  return (
    <>
      <CornerLinkedField
        label={S.discord.botToken}
        required={!facts.secretConfigured}
        link={<ExternalLink href={CREDENTIAL_SOURCE} label={S.discord.openPortal} />}
      >
        <PasswordInput
          size="sm"
          id={fieldId("bot-token")}
          disabled={readOnly}
          aria-label={S.discord.botToken}
          {...(facts.secretConfigured ? { placeholder: S.discord.botTokenKeepHint } : {})}
          error={errorText(errors.botToken)}
          value={fields.botToken}
          onChange={(e) => patch({ botToken: e.target.value, clearToken: false })}
          autoComplete="off"
        />
      </CornerLinkedField>
      {facts.secretMasked !== null && fields.botToken === "" && (
        <StoredSecretRow
          masked={facts.secretMasked}
          clearLabel={S.discord.clearToken}
          checked={fields.clearToken}
          enabled={facts.enabled}
          readOnly={readOnly}
          onChange={(checked) => patch({ clearToken: checked })}
        />
      )}
      {/* This channel's rule that cannot wait for a collapsed fold: in a server channel
          the bot hears only messages that @-mention it, so a user who binds it and then
          writes in a channel without the mention sees nothing arrive and concludes the
          binding is broken. */}
      <p className="text-xs text-gray-500 dark:text-gray-400">{S.discord.mentionOnly}</p>
    </>
  );
}
