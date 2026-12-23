import { useEffect, useState } from "react";
import {
  DEFAULT_BROWSER_LIMIT,
  DEFAULT_TERMINAL_LIMIT,
} from "@prismshadow/penguin-library-setting/resource-limits";
import type { ServerSettings } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Button,
  NumberInput,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputInput,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import { AppWindowIcon, SquareTerminalIcon } from "kubai-icons-react/line";
// The app's toasts still render through the UI package's toaster (p4.md).
import { toastSuccess, useFormDraft, useSaving } from "@prismshadow/penguin-ui";
import {
  SettingsCard,
  SettingsFormFooter,
  SettingsRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import {
  S,
  SETTINGS_SCOPE,
  adminGetSettings,
  adminPutSettings,
  toastApiError,
} from "@prismshadow/penguin-web/internal";

const fields = ["terminalMaxOpen", "browserMaxOpen"] as const;
const FIELD_ICONS = { terminalMaxOpen: SquareTerminalIcon, browserMaxOpen: AppWindowIcon };
/** Where each row's search result lands. */
const ANCHORS = { terminalMaxOpen: "limit-terminals", browserMaxOpen: "limit-browsers" };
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

/** The box's number for a draft: null while empty or not a number at all. */
function draftNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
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
  // A box is checked once it has been left, and both once Save is pressed; from then on as they
  // change. Save itself is never held back (the kit's Forms pattern).
  const [submitted, setSubmitted] = useState(false);
  const [left, setLeft] = useState<ReadonlySet<keyof Limits>>(new Set());
  async function save() {
    if (!stored || busy || !form.dirty) return;
    setSubmitted(true);
    if (!valid) {
      const first = fields.find((field) => positiveInteger(form.draft[field]) === null);
      if (first !== undefined) document.getElementById(`resource-limit-${first}`)?.focus();
      return;
    }
    const changes: Partial<Limits> = {};
    for (const field of fields) {
      const value = positiveInteger(form.draft[field]);
      if (value !== null && value !== stored[field]) changes[field] = value;
    }
    setBusy(true);
    try {
      const { settings } = await adminPutSettings(changes);
      adopt(settings);
      setSubmitted(false);
      setLeft(new Set());
      toastSuccess(S.common.saved);
    } catch (err) {
      toastApiError(err);
    } finally {
      setBusy(false);
    }
  }
  const words = S.settings.resourceLimits;
  // A settings form like its neighbours: the number fields, each with the range it takes under
  // it, and the actions in the dialog's fixed row: Restore defaults (the factory values, still
  // to be saved) at the start, then Reset (the stored values back) and Save. A failed read is an
  // Alert with its retry, not a stray button among the actions.
  const atDefaults = fields.every(
    (field) => positiveInteger(form.draft[field]) === defaults[field],
  );
  return (
    <>
      {failed && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertDescription>{S.common.unknownError}</AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={() => setRetry((attempt) => attempt + 1)}>
              {S.common.retry}
            </Button>
          </AlertAction>
        </Alert>
      )}
      <SettingsCard
        anchor="limits"
        title={words.title}
        description={words.info}
        footer={
          <SettingsFormFooter
            dirty={form.dirty}
            busy={busy}
            open={stored !== null && !atDefaults}
            extra={
              <Button
                size="sm"
                variant="ghost"
                className="me-auto"
                disabled={!stored || busy || atDefaults}
                onClick={() => form.patch(asText(defaults))}
              >
                {words.restore}
              </Button>
            }
            onReset={() => {
              form.reset();
              setSubmitted(false);
              setLeft(new Set());
            }}
            onSave={() => void save()}
            saveLabel={S.common.save}
            resetLabel={S.common.reset}
          />
        }
      >
        {fields.map((field) => {
          const id = `resource-limit-${field}`;
          const invalid =
            (submitted || left.has(field)) &&
            stored !== null &&
            positiveInteger(form.draft[field]) === null;
          return (
            // The draft stays text, so a value the box cannot hold (0, 1.5, past the safe
            // integers) is said under the name rather than silently clamped.
            <SettingsRow
              key={field}
              anchor={ANCHORS[field]}
              icon={FIELD_ICONS[field]}
              label={words[field]}
              labelFor={id}
              description={words.range}
              error={invalid ? words.invalid : undefined}
            >
              {(describedBy) => (
                <NumberInput
                  className="w-40"
                  value={draftNumber(form.draft[field])}
                  onValueChange={(value) =>
                    form.patch({ [field]: value === null ? "" : String(value) })
                  }
                  step={1}
                  min={1}
                  allowOutOfRange
                  disabled={!stored || busy}
                  required
                >
                  <NumberInputGroup>
                    <NumberInputDecrement />
                    <NumberInputInput
                      id={id}
                      aria-invalid={invalid || undefined}
                      onBlur={() => setLeft((now) => new Set(now).add(field))}
                      {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
                    />
                    <NumberInputIncrement />
                  </NumberInputGroup>
                </NumberInput>
              )}
            </SettingsRow>
          );
        })}
      </SettingsCard>
    </>
  );
}
