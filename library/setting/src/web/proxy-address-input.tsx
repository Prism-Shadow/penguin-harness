/**
 * The box of the proxy's address. A password in it is a mask from the moment the address has one
 * (proxy-address.ts), also while it is typed, so the box may show other text than was just typed:
 * the caret is put back where the person was, which after a typed password is behind the mask.
 */
import { useLayoutEffect, useRef } from "react";
import { Input } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { PASSWORD_MASK } from "./proxy-address";
import type { ProxySettingsState } from "./use-proxy-settings";

/** Where the caret of `typed` is in `shown`, the same text with its password masked. */
export function caretIn(shown: string, typed: string, caret: number): number {
  const at = Math.max(0, shown.length - (typed.length - caret));
  const mask = shown.indexOf(PASSWORD_MASK);
  const end = mask + PASSWORD_MASK.length;
  return mask >= 0 && at > mask && at < end ? end : at;
}

export function ProxyAddressInput({
  address,
  hydrated,
  describedBy,
}: {
  address: ProxySettingsState["address"];
  hydrated: boolean;
  describedBy: string | undefined;
}) {
  const typed = useRef<{ box: HTMLInputElement; text: string; caret: number } | null>(null);
  useLayoutEffect(() => {
    const last = typed.current;
    typed.current = null;
    if (last === null || last.text === address.text) return;
    const caret = caretIn(address.text, last.text, last.caret);
    last.box.setSelectionRange(caret, caret);
  });
  return (
    <Input
      id={address.id}
      aria-label={S.settings.proxyAddress}
      {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
      // A long address says that it goes on.
      className="text-ellipsis"
      value={address.text}
      placeholder={S.settings.proxyAddressPlaceholder}
      disabled={!hydrated}
      // What Save has sent is what the box holds once it is saved.
      readOnly={address.busy}
      autoComplete="off"
      spellCheck={false}
      aria-invalid={address.error !== undefined || undefined}
      onChange={(e) => {
        const box = e.target;
        typed.current = { box, text: box.value, caret: box.selectionStart ?? box.value.length };
        address.type(box.value);
      }}
    />
  );
}
