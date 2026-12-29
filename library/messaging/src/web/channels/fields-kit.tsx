/**
 * The pieces the channels' credential sections are built from: a typed credential, a secret with the
 * row that clears the stored one, and the text for a field's validation code. A field's rule is a
 * line the reader sees before typing; an error says what to type instead, once Save was pressed.
 */
import type { ReactNode } from "react";
import {
  Checkbox,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Link,
  PasswordInput,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { MessagingChannelFacts, MessagingFormErrors } from "./channel-form";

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

/** A credential typed in the open (an App ID, a domain). */
export function CredentialField({
  id,
  label,
  error,
  value,
  placeholder,
  readOnly,
  onChange,
}: {
  id: string;
  label: string;
  error: string | undefined;
  value: string;
  placeholder: string;
  readOnly: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Field data-invalid={error !== undefined || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        disabled={readOnly}
        required
        aria-invalid={error !== undefined || undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="font-mono"
        placeholder={placeholder}
        autoComplete="off"
      />
      <FieldError>{error}</FieldError>
    </Field>
  );
}

/**
 * A secret: the box starts empty, and with one stored a line says that blank keeps it, with the row
 * that clears it under the box while nothing is typed.
 */
export function SecretField({
  id,
  clearId,
  label,
  keepHint,
  clearLabel,
  error,
  value,
  clearing,
  facts,
  readOnly,
  onChange,
  onClearing,
}: {
  id: string;
  clearId: string;
  label: string;
  keepHint: string;
  clearLabel: string;
  error: string | undefined;
  value: string;
  clearing: boolean;
  facts: MessagingChannelFacts;
  readOnly: boolean;
  onChange: (value: string) => void;
  onClearing: (clearing: boolean) => void;
}) {
  return (
    <>
      <Field data-invalid={error !== undefined || undefined}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <PasswordInput
          id={id}
          disabled={readOnly}
          required={!facts.secretConfigured}
          aria-invalid={error !== undefined || undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="off"
        />
        {facts.secretConfigured && <FieldDescription>{keepHint}</FieldDescription>}
        <FieldError>{error}</FieldError>
      </Field>
      {facts.secretMasked !== null && value === "" && (
        <StoredSecretRow
          id={clearId}
          masked={facts.secretMasked}
          clearLabel={clearLabel}
          checked={clearing}
          enabled={facts.enabled}
          readOnly={readOnly}
          onChange={onClearing}
        />
      )}
    </>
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
