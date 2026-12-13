/**
 * The pieces the channels' credential sections are built from, in the kit's form parts: the
 * credential field (Field, FieldLabel, the control, FieldDescription, FieldError), the external
 * link, the stored-secret row (a horizontal Field with a Checkbox), and the text for a field's
 * validation code.
 *
 * The forms pattern: a field's rule is a description the reader sees before typing, never a
 * placeholder that goes at the first key; an error says what to type instead, once Save was
 * pressed. Required fields carry no mark (the control's own `required` tells assistive
 * technology); an optional one says so through the kit's `FieldLabel optional`.
 */
import type { ReactNode } from "react";
import {
  Checkbox,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  Link,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { MessagingFormErrors } from "./channel-form";

/** What a field's error code says; `required` is the field's own "what to put here". */
export function errorText(
  code: MessagingFormErrors[keyof MessagingFormErrors],
  required: string,
): string | undefined {
  if (code === undefined) return undefined;
  if (code === "required") return required;
  if (code === "token_invalid") return S.telegram.invalidToken;
  return S.feishu.invalidDomain;
}

/** A link that leaves the app: a new tab, with the kit's arrow after its words. */
export function ExternalLink({ href, label }: { href: string; label: string }) {
  return (
    <Link external href={href}>
      {label}
    </Link>
  );
}

/**
 * One credential field: its label, the control, what to know before typing (the rule, or that a
 * blank keeps the stored value), where the credential is issued, and the error under it all.
 */
export function CredentialField({
  label,
  htmlFor,
  link,
  hint,
  error,
  optional = false,
  children,
}: {
  label: string;
  /** The control's id, which the label clicks through to. */
  htmlFor: string;
  /** Where the credential is issued, as an ExternalLink. */
  link?: ReactNode;
  hint?: string | undefined;
  error?: string | undefined;
  /** Left empty, the field takes a default: its label says (optional). */
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <Field data-invalid={error !== undefined || undefined}>
      <FieldLabel htmlFor={htmlFor} optional={optional}>
        {label}
      </FieldLabel>
      {children}
      {hint !== undefined && <FieldDescription>{hint}</FieldDescription>}
      {link !== undefined && <FieldDescription>{link}</FieldDescription>}
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}

/**
 * The stored secret, shown as text (its site-wide mask), and the checkbox that clears it on
 * Save (typing a new value unchecks it). Clearing needs the connection off first, so while it is
 * on the checkbox is disabled and the line under it says what makes it available.
 */
export function StoredSecretRow({
  id,
  masked,
  clearLabel,
  checked,
  enabled,
  readOnly,
  onChange,
}: {
  /** The checkbox's id, which its label clicks through to. */
  id: string;
  masked: string;
  clearLabel: string;
  /** The clear checkbox's state (lives in the form, applied on Save). */
  checked: boolean;
  /** The channel's connection is enabled: clearing is gated until it is turned off. */
  enabled: boolean;
  /** The binding's machine is out of reach: nothing can be saved, so nothing can be cleared. */
  readOnly: boolean;
  onChange: (checked: boolean) => void;
}) {
  const disabled = enabled || readOnly;
  return (
    <Field orientation="horizontal" data-disabled={disabled || undefined}>
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onChange(next)}
      />
      <FieldContent>
        <FieldLabel htmlFor={id} className="font-normal">
          {clearLabel}
        </FieldLabel>
        <FieldDescription className="font-mono">{masked}</FieldDescription>
        {enabled && <FieldDescription>{S.messaging.disableBeforeClearHint}</FieldDescription>}
      </FieldContent>
    </Field>
  );
}
