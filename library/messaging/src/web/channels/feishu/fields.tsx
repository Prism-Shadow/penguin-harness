/** Feishu's credential section: the platform, App ID and App Secret. */
import { useState } from "react";
import { Field, FieldLabel, Segmented, SegmentedItem } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { ChannelFieldsProps } from "../channel-form";
import { CredentialField, SecretField, errorText } from "../fields-kit";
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
          id={fieldId("base-domain")}
          label={S.feishu.baseDomain}
          error={errorText(errors.baseDomain, S.feishu.baseDomainRequired)}
          value={fields.baseDomain}
          placeholder="https://"
          readOnly={readOnly}
          onChange={(baseDomain) => patch({ baseDomain })}
        />
      )}
      <CredentialField
        id={fieldId("app-id")}
        label={S.feishu.appId}
        error={errorText(errors.appId, S.feishu.appIdRequired)}
        value={fields.appId}
        placeholder="cli_xxxxxxxxxxxxxxxx"
        readOnly={readOnly}
        onChange={(appId) => patch({ appId })}
      />
      <SecretField
        id={fieldId("app-secret")}
        clearId={fieldId("clear-secret")}
        label={S.feishu.appSecret}
        keepHint={S.feishu.appSecretKeepHint}
        clearLabel={S.feishu.clearSecret}
        error={errorText(errors.appSecret, S.feishu.appSecretRequired)}
        value={fields.appSecret}
        clearing={fields.clearSecret}
        facts={facts}
        readOnly={readOnly}
        onChange={(appSecret) => patch({ appSecret, clearSecret: false })}
        onClearing={(clearSecret) => patch({ clearSecret })}
      />
      {submit}
    </>
  );
}
