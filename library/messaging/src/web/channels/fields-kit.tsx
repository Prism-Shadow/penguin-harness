/**
 * The pieces the channels' credential sections are built from, and the editor's shell borrows
 * the link of: the labelled credential field, the external link, the stored-secret row, the
 * required mark, and the text for a field's validation code.
 */
import type { ReactNode } from "react";
import { Checkbox, Field, FieldError, FieldLabel, Label, Link } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { MessagingFormErrors } from "./channel-form";

export function errorText(
  code: MessagingFormErrors[keyof MessagingFormErrors],
): string | undefined {
  if (code === undefined) return undefined;
  if (code === "required") return S.common.requiredField;
  if (code === "token_invalid") return S.telegram.invalidToken;
  return S.feishu.invalidDomain;
}

/** A link that leaves the app: a new tab, with the kit's arrow after its words. */
export function ExternalLink({ href, label }: { href: string; label: string }) {
  return (
    <Link variant="standalone" external href={href} className="shrink-0 text-xs">
      {label}
    </Link>
  );
}

/**
 * The required mark after a label. The kit's FieldLabel has none yet, so it is composed here,
 * once for the whole form; screen readers read the control's own `required` instead.
 */
// p4: RequiredMark
function RequiredMark() {
  return (
    <span aria-hidden className="ms-0.5 text-destructive">
      *
    </span>
  );
}

/**
 * One credential field: its label (with the required mark while the value is required), an
 * optional action link at the label's top-right corner (the models dialog's "get API key"
 * idiom), the control, an optional hint and the error under it.
 */
export function CredentialField({
  label,
  htmlFor,
  required,
  link,
  hint,
  error,
  children,
}: {
  label: string;
  /** The control's id, which the label clicks through to. */
  htmlFor: string;
  required?: boolean;
  link?: ReactNode;
  hint?: string;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <Field data-invalid={error !== undefined || undefined} className="gap-1.5">
      <span className="flex items-baseline justify-between gap-2">
        <FieldLabel htmlFor={htmlFor}>
          {/* One run, so the label's gap does not part the mark from the words. */}
          <span>
            {label}
            {required && <RequiredMark />}
          </span>
        </FieldLabel>
        {link}
      </span>
      {children}
      {hint !== undefined && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}

/**
 * The stored secret's status row, under the secret field — the models-page configured-key
 * idiom: the site-wide mask in mono, and a "clear stored …" checkbox applied on Save
 * (typing into the field unchecks it). Clearing requires the channel's connection to be
 * disabled first, so the checkbox is gated with that hint while enabled.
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
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span className="font-mono">{masked}</span>
      <span className="flex items-center gap-2">
        <Checkbox
          id={id}
          checked={checked}
          disabled={enabled || readOnly}
          onCheckedChange={(next) => onChange(next)}
        />
        <Label htmlFor={id} className="text-xs font-normal text-foreground">
          {clearLabel}
        </Label>
      </span>
      {/* A disabled checkbox does not reliably fire hover, so the reason is on screen rather
          than in a tooltip: a gated control that never says why is the bug this avoids. */}
      {enabled && <span className="break-keep">{S.messaging.disableBeforeClearHint}</span>}
    </div>
  );
}
