/**
 * The Appearance page's wallpaper Field: choose a picture (the kit's FileUpload, so a picture
 * can also be dropped on the field), and once one is set, its preview and the three controls
 * that place it. Each gesture applies at once; a write the browser refuses keeps what was there
 * and says so under the field.
 */
import { useState } from "react";
import {
  Button,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FileUpload,
  FileUploadTrigger,
  Slider,
  Spinner,
} from "@prismshadow/penguin-kit";
import {
  S,
  BACKGROUND_MODES,
  BACKGROUND_POSITIONS,
  backgroundStyle,
  useBackground,
} from "@prismshadow/penguin-web/internal";
import {
  BACKGROUND_FILE_TYPES,
  BACKGROUND_MAX_BYTES,
  backgroundImageFromFile,
} from "./lib/background-image";
import { ChoiceSelect } from "./settings-kit";

export function BackgroundControls() {
  const { image, settings, setImage, setSettings } = useBackground();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const words = S.settings.background;

  function commit(write: () => void) {
    try {
      write();
      setError(null);
    } catch {
      setError(words.storageError);
    }
  }

  async function choose(file: File) {
    if (!BACKGROUND_FILE_TYPES.includes(file.type) || file.size > BACKGROUND_MAX_BYTES) {
      setError(words.fileError);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await backgroundImageFromFile(file);
      commit(() => setImage(next));
    } catch {
      setError(words.readError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Field data-invalid={error !== null || undefined}>
      <FieldLabel info={words.info}>{words.title}</FieldLabel>
      <FileUpload
        value={[]}
        accept={BACKGROUND_FILE_TYPES.join(",")}
        disabled={busy}
        aria-label={words.choose}
        onValueChange={(files) => {
          const file = files[0];
          if (file !== undefined) void choose(file);
        }}
        // The kit refuses a wrong type or an oversized file before it is read; same words.
        onFileReject={() => setError(words.fileError)}
        className="flex flex-col gap-4"
      >
        {image !== null && (
          <div
            role="img"
            aria-label={words.preview}
            className="relative h-28 overflow-hidden rounded-lg border bg-background"
          >
            <div className="absolute inset-0" style={backgroundStyle(image, settings)} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <FileUploadTrigger render={<Button size="sm" variant="outline" />}>
            {busy && <Spinner />}
            {busy ? words.loading : image === null ? words.choose : words.replace}
          </FileUploadTrigger>
          {image !== null && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => commit(() => setImage(null))}
            >
              {words.remove}
            </Button>
          )}
        </div>
      </FileUpload>
      {error !== null && <FieldError>{error}</FieldError>}
      {image !== null && (
        <FieldGroup className="background-settings-details gap-4 border-s ps-4">
          <Field orientation="responsive">
            <FieldLabel id="background-transparency">{words.transparency}</FieldLabel>
            <div className="flex min-w-0 items-center gap-3 sm:w-56">
              <Slider
                className="min-w-0 flex-1"
                min={0}
                max={100}
                step={1}
                value={[settings.transparency]}
                aria-label={words.transparency}
                aria-valuetext={`${settings.transparency}%`}
                disabled={busy}
                onValueChange={(value) => {
                  const next = Array.isArray(value) ? value[0] : value;
                  if (typeof next === "number") {
                    commit(() => setSettings({ ...settings, transparency: next }));
                  }
                }}
              />
              <span className="w-10 shrink-0 text-end text-sm text-muted-foreground tabular-nums">
                {settings.transparency}%
              </span>
            </div>
          </Field>
          <Field orientation="responsive">
            <FieldLabel htmlFor="background-mode">{words.mode}</FieldLabel>
            <ChoiceSelect
              id="background-mode"
              aria-label={words.mode}
              className="w-full sm:w-56"
              value={settings.mode}
              disabled={busy}
              options={BACKGROUND_MODES.map((value) => ({ value, label: words.modes[value] }))}
              onChange={(mode) => commit(() => setSettings({ ...settings, mode }))}
            />
          </Field>
          <Field orientation="responsive">
            <FieldLabel htmlFor="background-position">{words.position}</FieldLabel>
            <ChoiceSelect
              id="background-position"
              aria-label={words.position}
              className="w-full sm:w-56"
              value={settings.position}
              disabled={busy}
              options={BACKGROUND_POSITIONS.map((value) => ({
                value,
                label: words.positions[value],
              }))}
              onChange={(position) => commit(() => setSettings({ ...settings, position }))}
            />
          </Field>
        </FieldGroup>
      )}
    </Field>
  );
}
