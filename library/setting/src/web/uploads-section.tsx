/**
 * Upload limits (admin only, server-global), modelled on the proxy section beside it. Two
 * whole-MB numbers — the per-file attachment cap and the per-message total — written together
 * by a single PUT to /api/admin/settings, so a rejected value writes nothing.
 *
 * The bounds quoted under each field, and the fixed limits the line under the form names, come
 * from the server (`/api/me` uploadLimits) rather than from constants here: the range is a
 * statement about what the server can survive, and a second copy of it in the browser would be a
 * copy that goes stale.
 *
 * The two boxes are a typed form (the settings commit model, the kit's Forms pattern): Save is
 * pressable whenever a value differs from the stored one. Pressing it checks both boxes against
 * the server's range and against each other; a box at fault is marked, says under it what to
 * type, takes the caret, and nothing is sent. After that first press the boxes are rechecked as
 * they change. A value the server still refuses (`invalid_attachment_limit`) is said in the same
 * place. Reset puts the stored values back. Leaving the page, or the dialog, with unsaved values asks first
 * (settings-dialog.tsx), and the dialog does not close while Save is in flight. Saving takes
 * effect immediately — the attachment validators and the request body cap both read the setting
 * per request — so there is nothing to restart and nothing to warn about.
 */
import { useEffect, useId, useState } from "react";
import type { ServerSettings } from "@prismshadow/penguin-server/api";
import {
  NumberInput,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputInput,
} from "@prismshadow/penguin-kit";
import { toastSuccess, useFormDraft, useSaving } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  S,
  apiErrorText,
  useAuth,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { SETTINGS_SCOPE } from "./lib/unsaved/scopes";
import { type RowIcon, SettingsCard, SettingsFormFooter, SettingsRow } from "./settings-kit";
import { MessageSquareIcon, PaperclipIcon } from "kubai-icons-react/line";

/**
 * One whole-MB box: its label, the box, and under it the error when it is at fault or else the
 * range it takes. `invalid` marks the box without repeating an error another box already says.
 */
function LimitField({
  id,
  anchor,
  icon,
  label,
  hint,
  value,
  min,
  max,
  disabled,
  error,
  invalid,
  onChange,
  onLeave,
}: {
  id: string;
  /** Where its search result lands. */
  anchor: string;
  icon: RowIcon;
  label: string;
  hint: string;
  value: string;
  /** The range: the buttons and the arrow keys stop at its ends; a typed value may be past them. */
  min: number;
  max: number;
  disabled: boolean;
  error?: string | undefined;
  invalid?: boolean;
  onChange: (value: string) => void;
  /** The reader has left the box: what is wrong with it is said from now on. */
  onLeave: () => void;
}) {
  const bad = invalid === true || error !== undefined;
  return (
    // A value past the range is said under the name, not clamped.
    <SettingsRow
      anchor={anchor}
      icon={icon}
      label={label}
      labelFor={id}
      description={hint}
      error={error}
    >
      {(describedBy) => (
        <NumberInput
          className="w-40"
          value={draftNumber(value)}
          onValueChange={(next) => onChange(next === null ? "" : String(next))}
          step={1}
          min={min}
          max={max}
          allowOutOfRange
          disabled={disabled}
          required
        >
          <NumberInputGroup>
            <NumberInputDecrement />
            <NumberInputInput
              id={id}
              aria-invalid={bad || undefined}
              onBlur={onLeave}
              {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
            />
            <NumberInputIncrement />
          </NumberInputGroup>
        </NumberInput>
      )}
    </SettingsRow>
  );
}

/** A box's text as the number field shows it: empty, or the number it reads as. */
function draftNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** The two boxes as typed. Kept as strings: a number input that clears to NaN cannot be typed into. */
interface LimitsDraft {
  max: string;
  total: string;
}

/** A box's value as Save would send it: the whole number, or the text itself when it is not one. */
function limitOf(text: string): number | string {
  const trimmed = text.trim();
  const n = Number(trimmed);
  return trimmed !== "" && Number.isInteger(n) ? n : trimmed;
}

const limitsOf = (draft: LimitsDraft) => ({ max: limitOf(draft.max), total: limitOf(draft.total) });

/** What is wrong with each box, in the words under it; a box that is fine has no entry. */
export function limitErrors(
  draft: LimitsDraft,
  min: number,
  max: number,
): { max?: string; total?: string } {
  const limits = limitsOf(draft);
  const inRange = (value: number | string): value is number =>
    typeof value === "number" && value >= min && value <= max;
  const errors: { max?: string; total?: string } = {};
  if (!inRange(limits.max)) errors.max = S.settings.attachmentLimitError(min, max);
  if (!inRange(limits.total)) errors.total = S.settings.attachmentLimitError(min, max);
  else if (inRange(limits.max) && limits.total < limits.max) {
    errors.total = S.settings.attachmentTotalError;
  }
  return errors;
}

export function UploadsSection() {
  const { uploadLimits, refresh } = useAuth();
  /** Stored settings as hydrated on mount (null until then). */
  const [settings, setSettings] = useState<ServerSettings | null>(null);
  const stored = (next: ServerSettings | null): LimitsDraft =>
    next === null
      ? { max: "", total: "" }
      : { max: String(next.attachmentMaxMb), total: String(next.attachmentTotalMb) };
  const form = useFormDraft(stored(settings), { scope: SETTINGS_SCOPE, normalize: limitsOf });
  /**
   * The server's `invalid_attachment_limit` (a value outside the range it owns): a statement
   * about the pair, so it marks both boxes. Cleared by the next keystroke.
   */
  const [rangeError, setRangeError] = useState<string | null>(null);
  /** Save is in flight, which holds the dialog's close until it answers. */
  const [busy, setBusy] = useState(false);
  useSaving(busy, SETTINGS_SCOPE);

  const adopt = (next: ServerSettings) => {
    setSettings(next);
    form.adopt(stored(next));
  };

  useEffect(() => {
    let cancelled = false;
    void api
      .adminGetSettings()
      .then((res) => {
        if (!cancelled) adopt(res.settings);
      })
      .catch((e: unknown) => {
        // Controls stay disabled; leaving and returning to the section retries the fetch.
        if (!cancelled) toastApiError(e);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // A box is checked once it has been left, and both once Save is pressed; from then on as they
  // change. Save itself is never held back. The server's own refusal marks both boxes: it is a
  // statement about the pair.
  const [submitted, setSubmitted] = useState(false);
  const [left, setLeft] = useState<{ max?: true; total?: true }>({});
  const baseId = useId();
  const maxId = `${baseId}-max`;
  const totalId = `${baseId}-total`;
  const limits = limitsOf(form.draft);
  const errors = limitErrors(
    form.draft,
    uploadLimits.attachmentLimitMinMb,
    uploadLimits.attachmentLimitMaxMb,
  );
  const due = (box: "max" | "total") =>
    form.dirty && (submitted || left[box] === true) ? errors[box] : undefined;
  const shown: { max?: string | undefined; total?: string | undefined; totalMarked?: boolean } =
    due("max") === undefined && due("total") === undefined && rangeError !== null
      ? { max: rangeError, totalMarked: true }
      : { max: due("max"), total: due("total") };

  const save = async () => {
    if (settings === null || busy || !form.dirty) return;
    setSubmitted(true);
    if (errors.max !== undefined || errors.total !== undefined) {
      document.getElementById(errors.max !== undefined ? maxId : totalId)?.focus();
      return;
    }
    if (typeof limits.max !== "number" || typeof limits.total !== "number") return;
    setBusy(true);
    setRangeError(null);
    try {
      const res = await api.adminPutSettings({
        attachmentMaxMb: limits.max,
        attachmentTotalMb: limits.total,
      });
      adopt(res.settings);
      setSubmitted(false);
      setLeft({});
      // The composer reads the limits from /api/me, so re-pull them: without this the tab that
      // just raised the cap would keep refusing files at the old number until the next reload.
      await refresh().catch(() => {});
      toastSuccess(S.common.saved);
    } catch (e) {
      if (e instanceof ApiError && e.code === "invalid_attachment_limit") {
        setRangeError(apiErrorText(e));
      } else {
        toastApiError(e);
      }
    } finally {
      setBusy(false);
    }
  };

  const hydrated = settings !== null;
  return (
    <SettingsCard
      anchor="uploads"
      title={S.settings.uploadLimitsTitle}
      // What these two numbers do not govern: fixed limits, said where the others are set.
      description={S.settings.uploadLimitsInfo(
        uploadLimits.attachmentMaxCount,
        uploadLimits.imageMaxMb,
      )}
      footer={
        <SettingsFormFooter
          dirty={form.dirty}
          busy={busy}
          onReset={() => {
            form.reset();
            setRangeError(null);
            setSubmitted(false);
            setLeft({});
          }}
          onSave={() => void save()}
          saveLabel={S.common.save}
          resetLabel={S.common.reset}
        />
      }
    >
      <LimitField
        id={maxId}
        anchor="upload-max"
        min={uploadLimits.attachmentLimitMinMb}
        max={uploadLimits.attachmentLimitMaxMb}
        onLeave={() => setLeft((now) => ({ ...now, max: true }))}
        icon={PaperclipIcon}
        label={S.settings.attachmentMaxMb}
        hint={S.settings.attachmentMaxMbHint(
          uploadLimits.attachmentLimitMinMb,
          uploadLimits.attachmentLimitMaxMb,
        )}
        value={form.draft.max}
        disabled={!hydrated}
        error={shown.max}
        onChange={(value) => {
          form.patch({ max: value });
          setRangeError(null);
        }}
      />
      <LimitField
        id={totalId}
        anchor="upload-total"
        min={uploadLimits.attachmentLimitMinMb}
        max={uploadLimits.attachmentLimitMaxMb}
        onLeave={() => setLeft((now) => ({ ...now, total: true }))}
        icon={MessageSquareIcon}
        label={S.settings.attachmentTotalMb}
        hint={S.settings.attachmentTotalMbHint(
          uploadLimits.attachmentLimitMinMb,
          uploadLimits.attachmentLimitMaxMb,
        )}
        value={form.draft.total}
        disabled={!hydrated}
        // The server's refusal is said once, under the first box; the second is marked.
        error={shown.total}
        invalid={shown.totalMarked === true}
        onChange={(value) => {
          form.patch({ total: value });
          setRangeError(null);
        }}
      />
    </SettingsCard>
  );
}
