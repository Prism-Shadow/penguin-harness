/**
 * The keyboard drawn over the Keyboard page's list: hold ⌘, ⌥, ⌃ or ⇧ on the real one, or click them
 * here, and each key shows what it runs with them, or that it is free, or who else has it. A click on
 * a taken key brings its command into the line under the drawing, where Change takes the next keys
 * pressed or the next key clicked, by the rules of the list's own recorder (lib/shortcuts/recording.ts).
 *
 * The drawing repeats the list, so a screen reader doesn't hear it and Tab doesn't stop on its keys;
 * the modifiers over it and the line under it are controls like any other. Its keys carry what the
 * person's keyboard types where the browser says so, in the American or the European form.
 *
 * A held key draws again only the keys whose use it changes: each is a `memo` over plain values and
 * a layout of its own (`contain`), so a name that comes or goes measures nothing beside its key. The
 * sizes inside are shares of the drawing's own width, as in any picture: larger text makes the line
 * under it larger, and the list. In a card too narrow for it the page has the list alone.
 */
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  ToggleGroup,
  ToggleGroupItem,
  cn,
} from "@prismshadow/penguin-kit";
import { KeyboardIcon } from "kubai-icons-react/line";
import { TriangleAlertIcon } from "lucide-react";
import {
  COMMAND_ICONS,
  ChordKbd,
  S,
  SHORTCUT_COMMANDS,
  chordEquals,
  commandById,
  currentHost,
  currentPlatform,
  formatChord,
  inEditable,
  isBindableChord,
  isOverridden,
  keyLabel,
  keyboardLayout,
  type Chord,
  type CommandId,
  type Keymap,
} from "@prismshadow/penguin-web/internal";
import type { Conflict } from "./lib/shortcuts/conflicts";
import {
  NO_MODIFIERS,
  ROW_SPAN,
  drawnRows,
  keyUse,
  layerKey,
  layerOf,
  layersInUse,
  looksIso,
  sameLayer,
  type DrawnKey,
  type KeyUse,
  type Layer,
} from "./lib/shortcuts/key-map";
import {
  KEEPS_RECORDING,
  recordChord,
  startRecording,
  stopRecordingAt,
  useRecordedCommand,
  useRecorderState,
} from "./lib/shortcuts/recording";
import { claimOn, longestWarnings, rowHint } from "./lib/shortcuts/row-hint";
import { RowMedia, SettingsBlock, SettingsCard } from "./settings-kit";
import { Room } from "./shortcut-room";

// ---------------------------------------------------------------------------------------------
// What the person's keyboard says

/** Whether a key that only European keyboards have was pressed in this window. */
let isoSeen = false;
const isoWatchers = new Set<() => void>();
function noteIso(code: string): void {
  if (isoSeen || code !== "IntlBackslash") return;
  isoSeen = true;
  for (const watcher of [...isoWatchers]) watcher();
}
const watchIso = (watcher: () => void) => {
  isoWatchers.add(watcher);
  return () => isoWatchers.delete(watcher);
};

/** The modifiers an event holds; null for none, and for AltGr, which types. */
function heldBy(event: KeyboardEvent): Layer | null {
  if (event.getModifierState("AltGraph")) return null;
  const mac = currentPlatform() === "mac";
  const layer: Layer = {
    mod: mac ? event.metaKey : event.ctrlKey,
    ctrl: mac && event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
  };
  return sameLayer(layer, NO_MODIFIERS) ? null : layer;
}

/** The modifiers held on the real keyboard, or null. Those of words being typed are not meant. */
function useHeld(): Layer | null {
  const [held, setHeld] = useState<Layer | null>(null);
  useEffect(() => {
    const show = (next: Layer | null) =>
      setHeld((now) =>
        now === next || (now !== null && next !== null && sameLayer(now, next)) ? now : next,
      );
    const read = (event: KeyboardEvent) => {
      noteIso(event.code);
      const typing = event.target instanceof Node && inEditable(event.target);
      show(typing ? null : heldBy(event));
      // Off a Mac, Alt pressed and let go alone opens the browser's menu.
      if (event.key === "Alt" && !typing && currentPlatform() !== "mac") event.preventDefault();
    };
    // Held through a switch to another window, a key is let go there.
    const clear = () => show(null);
    window.addEventListener("keydown", read, true);
    window.addEventListener("keyup", read, true);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", read, true);
      window.removeEventListener("keyup", read, true);
      window.removeEventListener("blur", clear);
    };
  }, []);
  return held;
}

// ---------------------------------------------------------------------------------------------
// The keys

type Look = KeyUse["kind"] | "modifier" | "held" | "inert";

const CAP: Readonly<Record<Look, string>> = {
  command: "border-kind-1/70 bg-[color-mix(in_oklab,var(--kind-1)_16%,var(--card))]",
  free: "border-foreground/20 bg-card",
  shared: "border-dashed border-foreground/25 bg-card",
  reserved: "border-transparent bg-foreground/6",
  typing: "border-transparent bg-foreground/6",
  inert: "border-transparent bg-foreground/6",
  modifier: "border-foreground/20 bg-card",
  held: "border-foreground bg-foreground",
};
const PRINT: Readonly<Record<Look, string>> = {
  command: "text-foreground",
  free: "text-foreground",
  shared: "text-muted-foreground",
  reserved: "text-muted-foreground",
  typing: "text-muted-foreground",
  inert: "text-muted-foreground/45",
  modifier: "text-foreground",
  held: "text-background",
};

/** Half the gap between two keys. */
const GAP = "[--gap:0.28cqi]";

/**
 * Where a row starts and how high it is, in hundredths of the drawing's width. The keys stand at
 * their places by themselves: a grid of sixty columns measured all of them again for each held key.
 */
const placeOf = (row: number) =>
  row === 0 ? { top: 0, height: 4.2 } : { top: 4.2 + (row - 1) * 7.1, height: 7.1 };

function Cap({ className, tall }: { className: string; tall: boolean }) {
  if (!tall) {
    return <span className={cn("absolute inset-(--gap) rounded-md border", className)} />;
  }
  // Two boxes, the lower over the edge of the upper: an ISO Enter's foot is a quarter narrower.
  return (
    <>
      <span
        className={cn(
          "absolute inset-x-(--gap) top-(--gap) bottom-[calc(50%+var(--gap))] rounded-md rounded-ee-none border",
          className,
        )}
      />
      <span
        className={cn(
          "absolute start-[calc(100%/6+var(--gap))] end-(--gap) top-[calc(50%-var(--gap)-1px)] bottom-(--gap) rounded-b-md border border-t-0",
          className,
        )}
      />
    </>
  );
}

const Key = memo(function Key({
  code,
  print,
  name,
  look,
  chosen,
  row,
  at,
  span,
  half,
  tall,
}: {
  code: string;
  print: string;
  /** What it runs, in a word. */
  name: string | undefined;
  look: Look;
  /** Its command is in the line under the drawing. */
  chosen: boolean;
  /** Its row from the top, and its start and width in quarters of a letter key. */
  row: number;
  at: number;
  span: number;
  half: "up" | "down" | undefined;
  tall: boolean;
}) {
  const small = half !== undefined;
  const { top, height } = placeOf(row);
  const share = small ? height / 2 : tall ? height * 2 : height;
  return (
    // ui-allow raw-control: a key in a drawing, sixty of them over one listener; no control's look
    <button
      type="button"
      tabIndex={-1}
      disabled={look === "inert"}
      data-key={code}
      data-look={look}
      data-chosen={chosen || undefined}
      className={cn(
        "group/key absolute [contain:strict]",
        half === "up" && "[&>:first-child]:bottom-[0.5px]",
        half === "down" && "[&>:first-child]:top-[0.5px]",
      )}
      style={{
        left: `${(at / ROW_SPAN) * 100}%`,
        width: `${(span / ROW_SPAN) * 100}%`,
        top: `${half === "down" ? top + share : top}cqi`,
        height: `${share}cqi`,
      }}
    >
      <Cap
        tall={tall}
        className={cn(
          CAP[look],
          look !== "inert" && "group-hover/key:border-solid group-hover/key:border-foreground/50",
          chosen && "border-kind-1 group-hover/key:border-kind-1",
          chosen && !tall && "ring-1 ring-kind-1",
        )}
      />
      <span
        className={cn(
          "relative flex size-full flex-col items-center justify-center text-center leading-none",
          PRINT[look],
          small ? "text-[1.3cqi]" : row === 0 ? "text-[1.6cqi]" : "text-[1.95cqi]",
        )}
      >
        {print}
        {name !== undefined && !small && (
          <span className="text-[1.45cqi] leading-[1.4] whitespace-nowrap [&:lang(zh)]:text-[1.7cqi]">
            {name}
          </span>
        )}
      </span>
    </button>
  );
});

const MAC_PRINT = { mod: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧" } as const;
const PC_PRINT = { mod: "Ctrl", ctrl: "Ctrl", alt: "Alt", shift: "Shift" } as const;

/** What stands on a key: what it types here, or its name. */
function printOf(key: DrawnKey): string {
  const platform = currentPlatform();
  if (key.inert !== undefined) return key.inert;
  if (key.holds !== undefined) return (platform === "mac" ? MAC_PRINT : PC_PRINT)[key.holds];
  if (key.code === "Space") return "";
  if (key.code === "Escape") return "esc";
  return keyLabel(key.code, platform, keyboardLayout() ?? undefined);
}

/** What a chord does here and now. */
const whatRuns = (chord: Chord, keymap: Keymap): KeyUse =>
  keyUse(chord, {
    keymap,
    commands: SHORTCUT_COMMANDS,
    platform: currentPlatform(),
    host: currentHost(),
    layout: keyboardLayout(),
    isOverride: isOverridden,
  });

/** The drawing alone. `onKey` hears the code of the key clicked. */
const Keys = memo(function Keys({
  keymap,
  layer,
  chosen,
  onKey,
  onPoint,
}: {
  keymap: Keymap;
  layer: Layer;
  chosen: Chord | null;
  onKey: (key: DrawnKey) => void;
  /** The code of the key under the pointer; null on one that is in no shortcut by itself, or none. */
  onPoint: (code: string | null) => void;
}) {
  const platform = currentPlatform();
  const layout = keyboardLayout();
  const iso = useSyncExternalStore(
    watchIso,
    () => isoSeen,
    () => false,
  );
  const rows = useMemo(() => drawnRows(platform, iso || looksIso(layout)), [platform, iso, layout]);
  const keyAt = ({ target }: MouseEvent) => {
    const code =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-key]")?.dataset.key
        : undefined;
    return rows.flat().find((one) => one.code === code);
  };
  const press = (event: MouseEvent) => {
    const key = keyAt(event);
    if (key !== undefined) onKey(key);
  };
  return (
    <div className="@container" aria-hidden {...{ [KEEPS_RECORDING]: "" }}>
      {/* ui-allow clickable-box: one listener for the sixty keys in it, each of them a button */}
      <div
        data-slot="drawn-keyboard"
        dir="ltr"
        className={cn("relative h-[39.7cqi] select-none [contain:strict]", GAP)}
        // The focus stays on the control that a recording began at.
        onMouseDown={(event) => event.preventDefault()}
        onClick={press}
        onMouseOver={(event) => {
          const key = keyAt(event);
          onPoint(
            key?.holds === undefined && key?.inert === undefined ? (key?.code ?? null) : null,
          );
        }}
        onMouseLeave={() => onPoint(null)}
        onContextMenu={(event) => {
          // On a Mac a click with ⌃ held arrives as this and not as a click.
          event.preventDefault();
          if (event.ctrlKey) press(event);
        }}
      >
        {rows.flatMap((keys, row) => {
          let at = 0;
          return keys.map((key) => {
            const chord = { ...layer, code: key.code };
            const use = whatRuns(chord, keymap);
            const look: Look =
              key.inert !== undefined
                ? "inert"
                : key.holds === undefined
                  ? use.kind
                  : layer[key.holds]
                    ? "held"
                    : "modifier";
            const place = at;
            // Up and down stand in one place.
            if (key.half === undefined || key.code === "ArrowDown") at += key.span;
            return (
              <Key
                key={key.code}
                code={key.code}
                print={printOf(key)}
                name={use.kind === "command" ? S.shortcuts.keyNames[use.id] : undefined}
                look={look}
                chosen={chordEquals(chord, chosen)}
                row={row}
                at={place}
                span={key.span}
                half={key.half === undefined ? undefined : key.code === "ArrowUp" ? "up" : "down"}
                tall={key.tall === true}
              />
            );
          });
        })}
      </div>
    </div>
  );
});

/** One of these is in every shortcut but the function keys'. */
const NEEDED = { mac: ["⌘", "⌃"], windows: ["Ctrl", "Alt"], linux: ["Ctrl", "Alt"] } as const;
const needed = () => S.shortcuts.drawing.needs(NEEDED[currentPlatform()]);

/** What the keys' looks mean, under them. `typing`: the letters write with these modifiers. */
const Legend = memo(function Legend({ typing }: { typing: boolean }) {
  const { drawing } = S.shortcuts;
  const browser = currentHost() === "browser";
  // Both reasons for a key that is not to be had keep their place: the words that change under a held
  // key would have the whole page measured again.
  const entries: { look: Look; texts: [text: string, shown: boolean][] }[] = [
    { look: "command", texts: [[drawing.taken, true]] },
    { look: "free", texts: [[drawing.free, true]] },
    { look: "shared", texts: [[browser ? drawing.sharedBrowser : drawing.sharedMenu, true]] },
    {
      look: "reserved",
      texts: [
        [browser ? drawing.reservedEither : drawing.reservedSystem, !typing],
        [needed(), typing],
      ],
    },
  ];
  return (
    <div aria-hidden className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {entries.map(({ look, texts }) => (
        <span key={look} className="flex items-center gap-1.5">
          <span className={cn("size-3.5 rounded-sm border", CAP[look])} />
          <span className="grid *:col-start-1 *:row-start-1">
            {texts.map(([text, shown]) => (
              <span key={text} className={cn(!shown && "invisible")}>
                {text}
              </span>
            ))}
          </span>
        </span>
      ))}
    </div>
  );
});

// ---------------------------------------------------------------------------------------------
// The section

/** What the line under the drawing is about: a command, or a key that runs none. */
type Subject = { id: CommandId } | { chord: Chord };

/** `⌥⌘`, `Ctrl+Alt`: a layer as the platform writes it. */
const modifiersWritten = (layer: Layer): string =>
  formatChord({ ...layer, code: "" }, currentPlatform()).replace(/\+$/, "");

const COMMAND_LAYER: Layer = { ...NO_MODIFIERS, mod: true };

export function DrawnKeyboard({
  className,
  keymap,
  conflicts,
  onCommit,
}: {
  className?: string;
  keymap: Keymap;
  conflicts: readonly Conflict[];
  onCommit: (id: CommandId, chord: Chord | null) => void;
}) {
  const { drawing } = S.shortcuts;
  const held = useHeld();
  const [kept, setKept] = useState(() => layerOf(keymap.get("search.open") ?? COMMAND_LAYER));
  const layer = held ?? kept;
  const [subject, setSubject] = useState<Subject>({ id: "search.open" });
  const recorded = useRecordedCommand();
  const [pointed, setPointed] = useState<string | null>(null);

  // A command whose keys are being recorded, or have just been set, is the one shown, with its keys.
  const shownKeys = "id" in subject ? (keymap.get(subject.id) ?? null) : subject.chord;
  const showKeysOf = useCallback((chord: Chord | null) => {
    if (chord !== null) setKept((now) => (sameLayer(now, chord) ? now : layerOf(chord)));
  }, []);
  const latest = useRef(keymap);
  latest.current = keymap;
  useEffect(() => {
    if (recorded === null) return;
    setSubject({ id: recorded });
    showKeysOf(latest.current.get(recorded) ?? null);
    return () => showKeysOf(latest.current.get(recorded) ?? null);
  }, [recorded, showKeysOf]);

  // A key under the pointer says in full what it is, at the size of the page's words; what was
  // clicked comes back after it.
  const subjectOf = (chord: Chord): Subject => {
    const use = whatRuns(chord, keymap);
    return use.kind === "command" ? { id: use.id } : { chord };
  };
  const line =
    pointed === null || recorded !== null ? subject : subjectOf({ ...layer, code: pointed });

  const live = useRef({ layer, keymap, recorded, holding: held !== null });
  live.current = { layer, keymap, recorded, holding: held !== null };
  const onKey = useCallback((key: DrawnKey) => {
    const now = live.current;
    const { holds } = key;
    if (holds !== undefined) {
      // Keys really held are what counts; one added by a click would show only when they are let go.
      if (!now.holding) setKept({ ...now.layer, [holds]: !now.layer[holds] });
      return;
    }
    const chord = { ...now.layer, code: key.code };
    if (now.recorded !== null) {
      recordChord(chord);
      return;
    }
    const use = whatRuns(chord, now.keymap);
    setSubject(use.kind === "command" ? { id: use.id } : { chord });
    // Let go, the keys clicked while modifiers were held stay in view with their modifiers.
    setKept(now.layer);
  }, []);

  const layers = layersInUse(keymap, SHORTCUT_COMMANDS);
  return (
    <SettingsCard
      className={className}
      title={drawing.title}
      description={drawing.description}
      footnote={keyboardLayout() === null ? drawing.usLayout : undefined}
    >
      <SettingsBlock className="flex flex-col gap-3 py-4">
        <ToggleGroup
          size="sm"
          spacing={1}
          aria-label={drawing.layers}
          className="-mx-1 flex-wrap"
          // They choose modifiers for the key being recorded too: neither the press nor the focus
          // it would take ends the recording.
          {...{ [KEEPS_RECORDING]: "" }}
          onMouseDown={(event) => {
            if (recorded !== null) event.preventDefault();
          }}
          value={[layerKey(layer)]}
          onValueChange={([next]) =>
            setKept(layers.find((one) => layerKey(one.layer) === next)?.layer ?? NO_MODIFIERS)
          }
        >
          {layers.map((one) => {
            const written = modifiersWritten(one.layer) || drawing.alone;
            return (
              <ToggleGroupItem
                key={layerKey(one.layer)}
                value={layerKey(one.layer)}
                aria-label={drawing.layer(written, one.count)}
              >
                {written}
                <span className="font-normal text-muted-foreground">{one.count}</span>
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
        <Keys keymap={keymap} layer={layer} chosen={shownKeys} onKey={onKey} onPoint={setPointed} />
        <Legend typing={!isBindableChord({ ...layer, code: "KeyA" }, currentPlatform())} />
      </SettingsBlock>
      {"id" in line ? (
        <CommandLine
          id={line.id}
          chord={keymap.get(line.id) ?? null}
          held={recorded === null ? "" : modifiersWritten(layer)}
          conflicts={conflicts}
          onCommit={onCommit}
        />
      ) : (
        <FreeLine chord={line.chord} />
      )}
    </SettingsCard>
  );
}

/**
 * What the line under the drawing says. It keeps the room of the longest it can say, so a click on
 * another key moves nothing below it.
 */
function Words({ warning = false, children }: { warning?: boolean; children: string }) {
  const { drawing, browserReserved, systemReserved } = S.shortcuts;
  const browser = currentHost() === "browser";
  const longest = (texts: string[]) => texts.reduce((a, b) => (b.length > a.length ? b : a));
  return (
    <div className="grid *:col-start-1 *:row-start-1">
      <Room
        of={longest([
          ...Object.values(S.settingsPage.commandHints),
          ...[needed(), drawing.pickHint, drawing.freeHint],
          browser ? drawing.sharedHintBrowser : drawing.sharedHintMenu,
        ])}
      />
      <Room
        of={longest([...longestWarnings(), systemReserved, ...(browser ? [browserReserved] : [])])}
        className="indent-4.5"
      />
      <ItemDescription className="line-clamp-none">
        {warning && (
          <TriangleAlertIcon
            aria-hidden
            className="me-1 inline size-3.5 align-[-0.1875em] text-warning"
          />
        )}
        {children}
      </ItemDescription>
    </div>
  );
}

/** The name and the keys. They stand together: at the end, long keys would take room from the words. */
function LineTitle({ keys, children }: { keys: ReactNode; children: string }) {
  return (
    <ItemTitle className="min-h-6 font-normal">
      {children}
      <span className="text-muted-foreground">{keys}</span>
    </ItemTitle>
  );
}

/** The command of the key that was clicked: what it does, its keys, and Change. */
const CommandLine = memo(function CommandLine({
  id,
  chord,
  held,
  conflicts,
  onCommit,
}: {
  id: CommandId;
  chord: Chord | null;
  /** The modifiers a click on the drawing would take now, while keys are recorded. */
  held: string;
  conflicts: readonly Conflict[];
  onCommit: (id: CommandId, chord: Chord | null) => void;
}) {
  const { drawing, commands, record, unbound } = S.shortcuts;
  const state = useRecorderState(id, "drawing");
  const recording = state.phase === "recording";
  useEffect(() => () => stopRecordingAt(id, "drawing"), [id]);
  const hint = rowHint(commandById(id), chord, conflicts);
  const warning = hint?.tone === "attention" ? hint.text : null;
  const asks =
    state.phase !== "recording"
      ? null
      : state.notice === "needsModifier"
        ? needed()
        : drawing.pickHint;
  return (
    <Item size="sm" data-slot="drawn-keyboard-line">
      <RowMedia icon={COMMAND_ICONS[id]} />
      <ItemContent>
        <LineTitle
          keys={
            recording ? (
              held === "" ? (
                record
              ) : (
                `${held}…`
              )
            ) : chord === null ? (
              unbound
            ) : (
              <ChordKbd chord={chord} />
            )
          }
        >
          {commands[id]}
        </LineTitle>
        <Words warning={asks === null && warning !== null}>
          {asks ?? warning ?? S.settingsPage.commandHints[id]}
        </Words>
        <span role="status" className="sr-only">
          {asks}
        </span>
      </ItemContent>
      <ItemActions>
        <Button
          size="sm"
          variant="outline"
          className="min-w-18"
          aria-label={`${recording ? S.common.cancel : drawing.change}: ${commands[id]}`}
          {...{ [KEEPS_RECORDING]: "" }}
          onClick={() =>
            recording
              ? stopRecordingAt(id, "drawing")
              : startRecording(id, "drawing", (next) => onCommit(id, next))
          }
          onBlur={() => stopRecordingAt(id, "drawing")}
        >
          {recording ? S.common.cancel : drawing.change}
        </Button>
      </ItemActions>
    </Item>
  );
});

/** A key that runs nothing: whether it is free, or who has it. */
function FreeLine({ chord }: { chord: Chord }) {
  const { drawing, systemReserved } = S.shortcuts;
  const claim = claimOn(chord);
  const reserved = claim?.tone === "attention";
  const [name, says] = !isBindableChord(chord, currentPlatform())
    ? [drawing.types, needed()]
    : claim === null
      ? [drawing.free, drawing.freeHint]
      : reserved
        ? [
            claim.text === systemReserved ? drawing.reservedSystem : drawing.reservedBrowser,
            claim.text,
          ]
        : currentHost() === "browser"
          ? [drawing.sharedBrowser, drawing.sharedHintBrowser]
          : [drawing.sharedMenu, drawing.sharedHintMenu];
  return (
    <Item size="sm" data-slot="drawn-keyboard-line">
      <RowMedia icon={KeyboardIcon} />
      <ItemContent>
        <LineTitle keys={<ChordKbd chord={chord} />}>{name}</LineTitle>
        <Words warning={reserved}>{says}</Words>
      </ItemContent>
      <ItemActions>
        {/* The place of the command's button: the words have the same room. */}
        <span aria-hidden className="invisible h-7 min-w-18" />
      </ItemActions>
    </Item>
  );
}
