/** Feishu's credential section: the platform, App ID and App Secret. */
import { useState } from "react";
import {
  Field,
  FieldLabel,
  Input,
  PasswordInput,
  Segmented,
  SegmentedItem,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { ChannelFieldsProps } from "../channel-form";
import { CredentialField, StoredSecretRow, errorText } from "../fields-kit";
import { FEISHU_DEFAULT_DOMAIN, LARK_DOMAIN, type FeishuFormFields } from "./form";

/** The platforms to choose from, by the domain each stands for. */
const DOMAIN = { feishu: FEISHU_DEFAULT_DOMAIN, lark: LARK_DOMAIN } as const;
type Platform = keyof typeof DOMAIN | "own";

export function FeishuFields({
  fields,
  patch,
  facts,
  errors,
  readOnly,
  fieldId,
  submit,
}: ChannelFieldsProps<FeishuFormFields>) {
  const appIdError = errorText(errors.appId, S.feishu.appIdRequired);
  const secretError = errorText(errors.appSecret, S.feishu.appSecretRequired);
  const domainError = errorText(errors.baseDomain, S.feishu.baseDomainRequired);
  /** An own address was asked for, which one of the two may still stand in the box as. */
  const [own, setOwn] = useState(false);
  const known = (["feishu", "lark"] as const).find((name) => DOMAIN[name] === fields.baseDomain);
  const platform: Platform = own || known === undefined ? "own" : known;
  const choose = (next: Platform) => {
    if (next === platform) return;
    setOwn(next === "own");
    patch({
      baseDomain: next === "own" ? fields.ownDomain : DOMAIN[next],
      ...(platform === "own" ? { ownDomain: fields.baseDomain } : {}),
    });
  };
  return (
    <>
      <Field>
        <FieldLabel id={fieldId("platform")}>{S.feishu.platform}</FieldLabel>
        <Segmented
          aria-labelledby={fieldId("platform")}
          value={platform}
          disabled={readOnly}
          onValueChange={(next) => choose(next as Platform)}
        >
          {(["feishu", "lark", "own"] as const).map((name) => (
            <SegmentedItem key={name} value={name}>
              {S.feishu.platformName[name]}
            </SegmentedItem>
          ))}
        </Segmented>
      </Field>
      {platform === "own" && (
        <CredentialField
          label={S.feishu.baseDomain}
          htmlFor={fieldId("base-domain")}
          error={domainError}
        >
          <Input
            id={fieldId("base-domain")}
            disabled={readOnly}
            required
            aria-invalid={domainError !== undefined || undefined}
            value={fields.baseDomain}
            onChange={(e) => patch({ baseDomain: e.target.value })}
            className="font-mono"
            placeholder="https://"
            autoComplete="off"
          />
        </CredentialField>
      )}
      <CredentialField label={S.feishu.appId} htmlFor={fieldId("app-id")} error={appIdError}>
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
      {submit}
    </>
  );
}
