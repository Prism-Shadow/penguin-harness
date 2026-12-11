import { useEffect, useState } from "react";
import {
  DEFAULT_BROWSER_LIMIT,
  DEFAULT_TERMINAL_LIMIT,
} from "@prismshadow/penguin-library-setting/resource-limits";
import type { ServerSettings } from "@prismshadow/penguin-server/api";
import { Button, Field, FieldError, FieldLabel, Input } from "@prismshadow/penguin-kit";
// The app's toasts still render through the UI package's toaster (p4.md).
import { toastSuccess, useFormDraft, useSaving } from "@prismshadow/penguin-ui";
import {
  S,
  SETTINGS_SCOPE,
  adminGetSettings,
  adminPutSettings,
  toastApiError,
} from "@prismshadow/penguin-web/internal";

const fields = ["terminalMaxOpen", "browserMaxOpen"] as const;
type Limits = Pick<ServerSettings, (typeof fields)[number]>;
const defaults: Limits = {
  terminalMaxOpen: DEFAULT_TERMINAL_LIMIT,
  browserMaxOpen: DEFAULT_BROWSER_LIMIT,
};

function asText(settings: Limits | null) {
  return {
    terminalMaxOpen: settings ? String(settings.terminalMaxOpen) : "",
    browserMaxOpen: settings ? String(settings.browserMaxOpen) : "",
  };
}

function positiveInteger(value: string) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

export function ResourceLimitsSection() {
  const [stored, setStored] = useState<Limits | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const form = useFormDraft(asText(stored), {
    scope: SETTINGS_SCOPE,
    normalize: (draft) => ({
      terminalMaxOpen: positiveInteger(draft.terminalMaxOpen) ?? draft.terminalMaxOpen,
      browserMaxOpen: positiveInteger(draft.browserMaxOpen) ?? draft.browserMaxOpen,
    }),
  });
  useSaving(busy, SETTINGS_SCOPE);
  function adopt(settings: Limits) {
    setStored(settings);
    form.adopt(asText(settings));
  }
  useEffect(() => {
    let current = true;
    setFailed(false);
    void adminGetSettings()
      .then(({ settings }) => {
        if (current) adopt(settings);
      })
      .catch((err: unknown) => {
        if (current) {
          setFailed(true);
          toastApiError(err);
        }
      });
    return () => {
      current = false;
    };
  }, [retry]);
  const valid = fields.every((field) => positiveInteger(form.draft[field]) !== null);
  async function save() {
    if (!stored || !valid || busy || !form.dirty) return;
    const changes: Partial<Limits> = {};
    for (const field of fields) {
      const value = positiveInteger(form.draft[field]);
      if (value !== null && value !== stored[field]) changes[field] = value;
    }
    setBusy(true);
    try {
      const { settings } = await adminPutSettings(changes);
      adopt(settings);
      toastSuccess(S.common.saved);
    } catch (err) {
      toastApiError(err);
    } finally {
      setBusy(false);
    }
  }
  const words = S.settings.resourceLimits;
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        {fields.map((field) => {
          const id = `resource-limit-${field}`;
          const invalid = stored !== null && positiveInteger(form.draft[field]) === null;
          return (
            <Field key={field} data-invalid={invalid || undefined} className="gap-1.5">
              <FieldLabel htmlFor={id}>
                <span>
                  {words[field]}
                  {/* p4: RequiredMark */}
                  <span aria-hidden className="ms-0.5 text-destructive">
                    *
                  </span>
                </span>
              </FieldLabel>
              <Input
                id={id}
                type="number"
                inputMode="numeric"
                required
                min={1}
                step={1}
                disabled={!stored || busy}
                aria-invalid={invalid || undefined}
                value={form.draft[field]}
                onChange={(event) => form.patch({ [field]: event.target.value })}
              />
              {invalid && <FieldError>{words.invalid}</FieldError>}
            </Field>
          );
        })}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
        {failed && (
          <Button variant="outline" size="sm" onClick={() => setRetry((attempt) => attempt + 1)}>
            {S.common.retry}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={
            !stored ||
            busy ||
            fields.every((field) => positiveInteger(form.draft[field]) === defaults[field])
          }
          onClick={() => form.patch(asText(defaults))}
        >
          {words.restore}
        </Button>
        <Button
          size="sm"
          disabled={!stored || !valid || !form.dirty || busy}
          onClick={() => void save()}
        >
          {S.common.save}
        </Button>
      </div>
    </section>
  );
}
