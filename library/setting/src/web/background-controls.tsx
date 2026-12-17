/**
 * The Appearance page's wallpaper setting: a row like its neighbours (the label, what a picture
 * may be under it, Choose at the end edge; the kit's FileUpload, so a picture can also be dropped
 * on it), and once a picture is set, its preview and the three controls that place it, each a
 * row of the same shape. Each gesture applies at once; a write the browser refuses keeps what
 * was there and says so under the label.
 */
import { useState } from "react";
import {
  Button,
  FieldGroup,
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
import { ChoiceSelect, SettingRow } from "./settings-kit";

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
      <SettingRow
        inline
        label={words.title}
        info={words.info}
        description={words.formats}
        error={error ?? undefined}
      >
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
        <FileUploadTrigger render={<Button size="sm" variant="outline" />}>
          {busy && <Spinner />}
          {busy ? words.loading : image === null ? words.choose : words.replace}
        </FileUploadTrigger>
      </SettingRow>
      {image !== null && (
        <div
          role="img"
          aria-label={words.preview}
          className="relative h-28 overflow-hidden rounded-lg border bg-background"
        >
          <div className="absolute inset-0" style={backgroundStyle(image, settings)} />
        </div>
      )}
      {image !== null && (
        <FieldGroup className="background-settings-details gap-4 border-s ps-4">
          <SettingRow label={words.transparency} labelId="background-transparency">
            <div className="flex w-56 max-w-full min-w-0 items-center gap-3">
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
          </SettingRow>
          <SettingRow label={words.mode} htmlFor="background-mode">
            <ChoiceSelect
              id="background-mode"
              aria-label={words.mode}
              className="w-56 max-w-full"
              value={settings.mode}
              disabled={busy}
              options={BACKGROUND_MODES.map((value) => ({ value, label: words.modes[value] }))}
              onChange={(mode) => commit(() => setSettings({ ...settings, mode }))}
            />
          </SettingRow>
          <SettingRow label={words.position} htmlFor="background-position">
            <ChoiceSelect
              id="background-position"
              aria-label={words.position}
              className="w-56 max-w-full"
              value={settings.position}
              disabled={busy}
              options={BACKGROUND_POSITIONS.map((value) => ({
                value,
                label: words.positions[value],
              }))}
              onChange={(position) => commit(() => setSettings({ ...settings, position }))}
            />
          </SettingRow>
        </FieldGroup>
      )}
    </FileUpload>
  );
}
