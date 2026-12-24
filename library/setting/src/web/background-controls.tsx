/**
 * The Appearance page's wallpaper setting: the app's own pictures, the reader's and none, each a
 * picture to choose, with the way to bring one's own at the end (the kit's FileUpload, so a file
 * can also be dropped on the card); and while a picture shows, the three controls that place it.
 * The reader's own stays in the account while another shows, until they remove it. Each gesture
 * applies at once; a write the browser refuses keeps what was there and says so under the pictures.
 */
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  Button,
  FileUpload,
  FileUploadTrigger,
  RadioGroup,
  RadioGroupItem,
  Segmented,
  SegmentedItem,
  Slider,
  Spinner,
  cn,
} from "@prismshadow/penguin-kit";
import {
  S,
  BACKGROUND_MODES,
  BACKGROUND_POSITIONS,
  BUILTIN_BACKGROUNDS,
  builtinBackgroundUrl,
  useBackground,
  type BackgroundPicture,
  type BackgroundPosition,
} from "@prismshadow/penguin-web/internal";
import {
  BACKGROUND_FILE_TYPES,
  BACKGROUND_MAX_BYTES,
  backgroundImageFromFile,
} from "./lib/background-image";
import { PictureChoice, PictureChoices } from "./picture-choice";
import { SettingsBlock, SettingsCard, SettingsRow, sentences } from "./settings-kit";
import { BlendIcon, CrosshairIcon, ExpandIcon } from "kubai-icons-react/line";
import { BanIcon, PlusIcon } from "lucide-react";

/** In the cache before it shows, so the window goes from one picture to the next, not over none. */
async function loaded(url: string): Promise<void> {
  const image = new Image();
  image.src = url;
  // A picture that will not load is chosen all the same: the page's own colour shows.
  await image.decode?.().catch(() => undefined);
}

export function BackgroundControls({
  setImage,
  setSettings,
  undone,
  children,
}: Pick<ReturnType<typeof useBackground>, "setImage" | "setSettings"> & {
  /** Another number each time the page is put back as it was. */
  undone: number;
  /** What there is to set while no picture lies behind the window. */
  children?: ReactNode;
}) {
  const { image, own, settings } = useBackground();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Chosen, and still loading. */
  const [next, setNext] = useState<BackgroundPicture | null>(null);
  /** Counts what was asked for: a picture that is ready after something newer does not show. */
  const turn = useRef(0);
  const undoneNow = useRef(undone);
  const tiles = useRef<HTMLDivElement>(null);
  const placed = useRef(settings);
  placed.current = settings;
  const ids = { title: useId(), info: useId() };
  const words = S.settings.background;
  const shown = settings.picture === "own" && own === null ? "none" : settings.picture;

  useLayoutEffect(() => {
    if (undoneNow.current === undone) return;
    undoneNow.current = undone;
    turn.current += 1;
    setNext(null);
  }, [undone]);

  function commit(write: () => void) {
    try {
      write();
      setError(null);
    } catch {
      setError(words.storageError);
    }
  }

  async function show(picture: BackgroundPicture) {
    const mine = ++turn.current;
    if (picture !== "own" && picture !== "none") {
      setNext(picture);
      await loaded(builtinBackgroundUrl(picture, "whole"));
      if (turn.current !== mine) return;
    }
    setNext(null);
    commit(() => setSettings({ ...placed.current, picture }));
  }

  async function bring(file: File) {
    if (!BACKGROUND_FILE_TYPES.includes(file.type) || file.size > BACKGROUND_MAX_BYTES) {
      setError(words.fileError);
      return;
    }
    setBusy(true);
    setError(null);
    const mine = ++turn.current;
    const before = undoneNow.current;
    setNext(null);
    try {
      const data = await backgroundImageFromFile(file);
      if (undoneNow.current !== before) return;
      commit(() => {
        setImage(data);
        // Another picture chosen while this one was read shows; this one is kept beside it.
        if (turn.current === mine && placed.current.picture !== "own")
          setSettings({ ...placed.current, picture: "own" });
      });
    } catch {
      setError(words.readError);
    } finally {
      setBusy(false);
    }
  }

  return (
    // The whole card takes a dropped picture, as the last tile does.
    <FileUpload
      value={[]}
      accept={BACKGROUND_FILE_TYPES.join(",")}
      disabled={busy}
      aria-label={words.choose}
      onValueChange={(files) => {
        const file = files[0];
        if (file !== undefined) void bring(file);
      }}
      // The kit refuses a wrong type or an oversized file before it is read; same words.
      onFileReject={() => setError(words.fileError)}
    >
      <SettingsCard title={<span id={ids.title}>{words.title}</span>}>
        <SettingsBlock anchor="background" className="py-4">
          <div
            ref={tiles}
            className="grid grid-cols-[repeat(auto-fill,minmax(min(5.5rem,40%),1fr))] gap-3"
          >
            <PictureChoices<BackgroundPicture>
              value={next ?? shown}
              onChange={(picture) => void show(picture)}
              labelledBy={ids.title}
              describedBy={ids.info}
              className="contents"
            >
              <PictureChoice value="none" name={words.none} className={cn(TILE, "bg-background")}>
                <BanIcon className="absolute inset-0 m-auto size-5 text-muted-foreground" />
              </PictureChoice>
              {BUILTIN_BACKGROUNDS.map((name) => (
                <PictureChoice key={name} value={name} name={words.builtin[name]} className={TILE}>
                  <img
                    src={builtinBackgroundUrl(name, "small")}
                    alt=""
                    className="size-full object-cover"
                  />
                </PictureChoice>
              ))}
              {own !== null && (
                <PictureChoice value="own" name={words.own} className={TILE}>
                  <img src={own} alt="" className="size-full object-cover" />
                </PictureChoice>
              )}
            </PictureChoices>
            <FileUploadTrigger
              render={
                <button
                  type="button"
                  className="group/bring flex min-w-0 flex-col items-center gap-2 rounded-lg text-sm text-muted-foreground outline-none hover:text-foreground"
                />
              }
            >
              <span
                className={cn(
                  "flex w-full items-center justify-center rounded-lg border border-dashed border-foreground/25 outline-ring group-hover/bring:border-foreground/40 group-focus-visible/bring:outline-2 group-focus-visible/bring:outline-offset-2",
                  TILE,
                )}
              >
                {busy ? <Spinner /> : <PlusIcon aria-hidden className="size-5" />}
              </span>
              {busy ? words.loading : own === null ? words.choose : words.replace}
            </FileUploadTrigger>
          </div>
          {error !== null && (
            <p role="alert" className="pt-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-3 pt-3">
            <p id={ids.info} className="min-w-0 text-xs text-pretty text-muted-foreground">
              {sentences(words.info, words.formats)}
            </p>
            {own !== null && (
              <Button
                size="sm"
                variant="ghost"
                // Under the text, its words start where the text does.
                className="-ms-2.5"
                disabled={busy}
                onClick={() => {
                  commit(() => setImage(null));
                  // The button goes with the picture; the choice that shows now takes the focus.
                  requestAnimationFrame(() =>
                    tiles.current
                      ?.querySelector<HTMLElement>("[role=radio][data-checked]")
                      ?.focus(),
                  );
                }}
              >
                {words.remove}
              </Button>
            )}
          </div>
        </SettingsBlock>
        {image === null && children}
        {image !== null && (
          <SettingsRow
            icon={BlendIcon}
            label={words.transparency}
            labelId="background-transparency"
          >
            <div className="flex w-56 max-w-full min-w-0 items-center gap-3 @max-md:w-full">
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
                  const at = Array.isArray(value) ? value[0] : value;
                  if (typeof at === "number") {
                    commit(() => setSettings({ ...settings, transparency: at }));
                  }
                }}
              />
              <span className="w-10 shrink-0 text-end text-sm tabular-nums">
                {settings.transparency}%
              </span>
            </div>
          </SettingsRow>
        )}
        {image !== null && (
          <SettingsRow icon={ExpandIcon} label={words.mode} labelId="background-mode">
            <Segmented
              aria-labelledby="background-mode"
              value={settings.mode}
              onValueChange={(value) => {
                const mode = BACKGROUND_MODES.find((known) => known === value);
                if (mode !== undefined) commit(() => setSettings({ ...settings, mode }));
              }}
            >
              {BACKGROUND_MODES.map((value) => (
                <SegmentedItem key={value} value={value}>
                  {words.modes[value]}
                </SegmentedItem>
              ))}
            </Segmented>
          </SettingsRow>
        )}
        {image !== null && (
          <SettingsRow
            icon={CrosshairIcon}
            label={words.position}
            labelId="background-position"
            status={words.positions[settings.position]}
          >
            <Places
              value={settings.position}
              onChange={(position) => commit(() => setSettings({ ...settings, position }))}
            />
          </SettingsRow>
        )}
      </SettingsCard>
    </FileUpload>
  );
}

const TILE = "aspect-[8/5] h-auto";

/** Where the picture lies: nine points in the window's own arrangement. Up and down go by a row. */
function Places({
  value,
  onChange,
}: {
  value: BackgroundPosition;
  onChange: (next: BackgroundPosition) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const byRow = (event: KeyboardEvent) => {
    const rows = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (rows === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const at = BACKGROUND_POSITIONS.indexOf(value) + rows * 3;
    const to = BACKGROUND_POSITIONS[at];
    if (to === undefined) return;
    onChange(to);
    box.current?.querySelectorAll<HTMLElement>("[role=radio]")[at]?.focus();
  };
  return (
    <div ref={box} onKeyDownCapture={byRow} className="rounded-lg bg-muted p-1">
      <RadioGroup
        aria-labelledby="background-position"
        value={value}
        onValueChange={(next) => onChange(next as BackgroundPosition)}
        className="grid grid-cols-[repeat(3,2rem)] gap-0"
      >
        {BACKGROUND_POSITIONS.map((position) => (
          <label
            key={position}
            className="group/place relative flex h-6 items-center justify-center pointer-coarse:h-8"
          >
            <RadioGroupItem
              value={position}
              aria-label={S.settings.background.positions[position]}
              className="absolute inset-0 aspect-auto size-full rounded-md opacity-0 after:hidden"
            />
            <span
              aria-hidden
              className="size-1.5 rounded-full bg-muted-foreground outline-ring group-hover/place:bg-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-data-checked:size-3 peer-data-checked:bg-primary"
            />
          </label>
        ))}
      </RadioGroup>
    </div>
  );
}
