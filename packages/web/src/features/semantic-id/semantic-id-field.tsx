/**
 * The id field every create dialog that names an object with a semantic id wears — a Project's,
 * an Agent's, an organization's and a channel's. The id is still required and still validated by
 * the caller (each kind has its own rule and its own error copy), but it no longer has to be
 * invented: the field carries a "generate" button that asks the server to
 * propose one from the display name (or, when nothing else names the thing yet, from the
 * mission or the description), which is why the name is the field above it.
 *
 * The proposal REPLACES whatever is in the box: the button is pressed to get an id, not to
 * get a suggestion beside the one already typed. It is unavailable while there is no text to
 * derive from and while a request is in flight, and it always comes back with an id — a name
 * nothing could translate gets a placeholder, and the note under the field says so and asks
 * for a real name, rather than a toast that would be gone by the time the user looks down.
 * Nothing is proposed on its own: typing a name never rewrites the id.
 *
 * The button says what it does in words — a model is asked for the id, which is not something
 * a sparkles glyph on its own tells anyone — so it sits BESIDE the box rather than inside it,
 * where a label would crowd the value it is meant to leave room for.
 *
 * Kit parts: a `Field` with its `FieldLabel` (and its "?" through `info`), the box as an
 * `InputGroup` whose leading `InputGroupText` draws a locked prefix, a `Button` with a Lucide
 * icon, and `FieldDescription` / `FieldError` under it.
 *
 * A non-admin's Project id is `<username>-<suffix>` and only the suffix is typed: the fixed part
 * is drawn as `lockedPrefix` in front of the box, and a proposal (which the server returns whole)
 * fills in the part after it.
 */
import { useId, useState, type ReactNode } from "react";

import type { SemanticIdKind } from "@prismshadow/penguin-server/api";
import { SparklesIcon, TriangleAlertIcon } from "lucide-react";
import {
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import * as api from "../../api/endpoints";
import { S } from "../../lib/strings";
import { idSuggestNotice, proposalValue } from "./id-suggest-notice";
import type { IdSuggestNotice } from "./id-suggest-notice";
import { toastApiError } from "../../lib/toast-api-error";

export function SemanticIdField({
  projectId,
  kind,
  label,
  hint,
  value,
  source,
  taken,
  error,
  lockedPrefix,
  generateHint,
  info,
  disabled = false,
  onChange,
}: {
  /**
   * The Project whose default model is asked — for a Project id, the Project the dialog was
   * opened from. Null while there is none, which leaves the button unavailable.
   */
  projectId: string | null;
  /** What the id is for; the server's proposal is shaped by it. */
  kind: SemanticIdKind;
  label: string;
  /** The id rule, which stays on screen while the user types; the generation clause is appended here. */
  hint: string;
  value: string;
  /** The text a proposal is derived from — the display name, or the mission while the name is empty. */
  source: string;
  /** Ids already taken in the target scope, so a proposal never collides. Omitted where the caller knows of none. */
  taken?: readonly string[];
  /**
   * The caller's own validation message, or a failure's words with 「[报告问题]」 after them; it
   * outranks anything the generation has to say.
   */
  error?: ReactNode;
  /** A fixed start of the id drawn in front of the box and not typed (`value` is what follows it). */
  lockedPrefix?: string;
  /** The generation clause appended to `hint`, when "the display name" is not what the dialog calls it. */
  generateHint?: string;
  /**
   * What the id means beyond its format (it names a directory, it is fixed once created), behind
   * a "?" beside the label. With it the hint below keeps the format alone: the generation clause
   * goes behind the "?" too, since the button beside the box already says it generates.
   */
  info?: ReactNode;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const controlId = useId();
  const messageId = `${controlId}-message`;
  const [busy, setBusy] = useState(false);
  /** What the last proposal has to say about the id it filled in; cleared by the next edit or attempt. */
  const [notice, setNotice] = useState<IdSuggestNotice | null>(null);
  const derivable = source.trim() !== "";
  // The caller's validation outranks the proposal's own note: a rejected id is about what is
  // in the box, which is what the user is looking at.
  const showError = error !== undefined;
  const below = showError || notice !== null;

  const generate = async () => {
    if (projectId === null) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.suggestSemanticId(projectId, {
        name: source.trim(),
        kind,
        ...(taken !== undefined && taken.length > 0 ? { taken: [...taken] } : {}),
      });
      onChange(proposalValue(res.id, lockedPrefix));
      setNotice(idSuggestNotice(res, S.semanticId.idSuggest));
    } catch (e) {
      // The request itself failed (offline, no permission, the mode switched off): the id is
      // unchanged and there is nothing to say under the field.
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  const invalid = error !== undefined;
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={controlId} {...(info === undefined ? {} : { info, infoSubject: label })}>
        {label}
      </FieldLabel>
      <div className="flex items-center gap-2">
        <InputGroup className="min-w-0 flex-1">
          {lockedPrefix !== undefined && (
            <InputGroupAddon>
              <InputGroupText className="font-mono">{lockedPrefix}</InputGroupText>
            </InputGroupAddon>
          )}
          <InputGroupInput
            id={controlId}
            required
            value={value}
            aria-invalid={invalid || undefined}
            className="font-mono"
            disabled={disabled}
            {...(below ? { "aria-describedby": messageId } : {})}
            onChange={(e) => {
              setNotice(null);
              onChange(e.target.value);
            }}
          />
        </InputGroup>
        {/* The tooltip keeps saying where the id comes from; the label only says who makes it. */}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="outline"
                className="shrink-0"
                aria-busy={busy || undefined}
                disabled={busy || disabled || !derivable || projectId === null}
                onClick={() => void generate()}
              />
            }
          >
            {busy ? <Spinner /> : <SparklesIcon aria-hidden />}
            {S.semanticId.generateIdLabel}
          </TooltipTrigger>
          <TooltipContent>{S.semanticId.generateId}</TooltipContent>
        </Tooltip>
      </div>
      {showError ? (
        <FieldError id={messageId}>{error}</FieldError>
      ) : notice?.tone === "attention" ? (
        // A placeholder id: what the user must act on, so it takes the slot the error would.
        // `status` rather than `alert` — the box holds a valid id, nothing was rejected.
        <FieldDescription
          id={messageId}
          role="status"
          className="flex items-start gap-1.5 text-foreground"
        >
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
          {notice.text}
        </FieldDescription>
      ) : (
        <>
          {/* The generation clause carries its own leading separator: what joins two clauses
              is punctuation, and punctuation is part of the language. The id rule stays on
              screen beside a quiet note — it is what the user reads while typing. */}
          <FieldDescription>
            {info === undefined ? `${hint}${generateHint ?? S.semanticId.idGenerateHint}` : hint}
          </FieldDescription>
          {notice !== null && (
            <FieldDescription id={messageId} role="status">
              {notice.text}
            </FieldDescription>
          )}
        </>
      )}
    </Field>
  );
}
