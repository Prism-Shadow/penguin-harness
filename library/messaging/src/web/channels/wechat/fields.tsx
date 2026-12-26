/**
 * WeChat's credential section: the scan block and the stored-token row. There is nothing to type on
 * this channel, so the QR is not the easy path but the only one.
 */
import { FieldSet } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { WeChatScanConnect } from "../../wechat-scan-connect";
import type { ChannelFieldsProps } from "../channel-form";
import { StoredSecretRow } from "../fields-kit";
import type { WeChatFormFields } from "./form";

export function WeChatFields({
  sessionId,
  fields,
  patch,
  facts,
  readOnly,
  fieldId,
  onBound,
}: ChannelFieldsProps<WeChatFormFields>) {
  return (
    <>
      <FieldSet disabled={readOnly}>
        <WeChatScanConnect
          sessionId={sessionId}
          enabled={facts.enabled}
          bound={facts.secretConfigured}
          onBound={(binding) => onBound(binding)}
        />
      </FieldSet>
      {facts.secretMasked !== null && (
        <StoredSecretRow
          id={fieldId("clear-token")}
          masked={facts.secretMasked}
          clearLabel={S.wechat.clearToken}
          checked={fields.clearToken}
          enabled={facts.enabled}
          readOnly={readOnly}
          onChange={(checked) => patch({ clearToken: checked })}
        />
      )}
    </>
  );
}
