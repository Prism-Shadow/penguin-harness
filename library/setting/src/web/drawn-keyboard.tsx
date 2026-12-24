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
  keptFor,
  keyLabel,
  keyboardLayout,
  menuItemOn,
  menuKeys,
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
import { claimOn, longestWarnings, menuEntry, rowHint } from "./lib/shortcuts/row-hint";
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

type Look = Exclude<KeyUse["kind"], "menu" | "kept"> | "modifier" | "held" | "inert";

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
                  ? // In the desktop app a key of the menu is taken like any other: what takes it is on it.
                    use.kind === "menu"
                    ? "command"
                    : use.kind === "kept"
                      ? "reserved"
                      : use.kind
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
                name={
                  use.kind === "command"
                    ? S.shortcuts.keyNames[use.id]
                    : use.kind === "menu" || use.kind === "kept"
                      ? S.shortcuts.menuNames[use.item]
                      : undefined
                }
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
    ...(browser
      ? [{ look: "shared" as const, texts: [[drawing.sharedBrowser, true]] as [string, boolean][] }]
      : []),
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

/** What the line under the drawing is about: a command, a key that runs none, or modifiers alone. */
type Subject = { id: CommandId } | { chord: Chord } | { layer: Layer };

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
  // The keyboard's own place is on the line's button.
  const [pinned, setPinned] = useState(false);
  const recorded = useRecordedCommand();
  const [pointed, setPointed] = useState<string | null>(null);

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

  const subjectOf = (chord: Chord): Subject => {
    const use = whatRuns(chord, keymap);
    return use.kind === "command" ? { id: use.id } : { chord };
  };
  const keysOf = (one: Subject): Chord | null =>
    "id" in one ? (keymap.get(one.id) ?? null) : "chord" in one ? one.chord : null;
  // What was clicked is in the line while its modifiers are the ones drawn; with others it is their
  // first command. Under the keyboard's focus the line stays: ⇧Tab leaves the button and a screen
  // reader's ⌃⌥Space presses it, and neither may find another command there.
  const standing = (): Subject => {
    if (recorded !== null) return { id: recorded };
    const keys = keysOf(subject);
    const stays = keys === null ? "id" in subject && held === null : sameLayer(keys, layer);
    if (pinned || stays) return subject;
    const first = SHORTCUT_COMMANDS.find(({ id }) => {
      const chord = keymap.get(id) ?? null;
      return chord !== null && sameLayer(chord, layer);
    });
    return first === undefined ? { layer } : subjectOf(keymap.get(first.id)!);
  };
  // A key under the pointer says in full what it is, at the size of the page's words; what was
  // there comes back after it.
  const base = standing();
  const line =
    pointed === null || recorded !== null ? base : subjectOf({ ...layer, code: pointed });

  const pin = useCallback((id: CommandId | null, now: boolean) => {
    if (now && id !== null) setSubject({ id });
    setPinned(now && id !== null);
  }, []);

  // Other modifiers chosen on the page: a command left without keys is no longer what is looked at.
  const choose = useCallback((next: Layer) => {
    setKept(next);
    setSubject((now) =>
      "id" in now && (latest.current.get(now.id) ?? null) === null ? { layer: next } : now,
    );
  }, []);

  const live = useRef({ layer, keymap, recorded, holding: held !== null });
  live.current = { layer, keymap, recorded, holding: held !== null };
  const onKey = useCallback(
    (key: DrawnKey) => {
      const now = live.current;
      const { holds } = key;
      if (holds !== undefined) {
        // Keys really held are what counts; one added by a click would show only when they are let go.
        if (!now.holding) choose({ ...now.layer, [holds]: !now.layer[holds] });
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
    },
    [choose],
  );

  const layers = layersInUse(
    keymap,
    SHORTCUT_COMMANDS,
    currentHost() === "desktop"
      ? menuKeys(currentPlatform(), keyboardLayout())
          .map(({ chord }) => chord)
          .filter((chord) => keptFor(chord, currentPlatform(), keyboardLayout()) === null)
      : [],
  );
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
            choose(layers.find((one) => layerKey(one.layer) === next)?.layer ?? NO_MODIFIERS)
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
        <Keys
          keymap={keymap}
          layer={layer}
          chosen={keysOf(base)}
          onKey={onKey}
          onPoint={setPointed}
        />
        <Legend typing={!isBindableChord({ ...layer, code: "KeyA" }, currentPlatform())} />
      </SettingsBlock>
      <Line
        id={"id" in line ? line.id : null}
        chord={keysOf(line)}
        layer={layer}
        held={recorded === null ? "" : modifiersWritten(layer)}
        conflicts={conflicts}
        onCommit={onCommit}
        onPin={pin}
      />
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
          browser ? drawing.sharedHintBrowser : drawing.inMenuHint,
        ])}
      />
      <Room
        of={longest([
          ...longestWarnings(),
          systemReserved,
          S.shortcuts.kept(menuEntry("selectAll")),
          ...(browser ? [browserReserved] : []),
        ])}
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
function LineTitle({ keys = null, children }: { keys?: ReactNode; children: string }) {
  return (
    <ItemTitle className="font-normal">
      {children}
      {/* Its key caps are higher than the words and reach over their line: one height for every row. */}
      {keys !== null && <span className="-my-1 text-muted-foreground">{keys}</span>}
    </ItemTitle>
  );
}

/** What the line says of a key that runs no command, or of modifiers that no command uses. */
function saysOf(
  chord: Chord | null,
  layer: Layer,
): { name: string; says: string; reserved?: boolean } {
  const { drawing, systemReserved } = S.shortcuts;
  const platform = currentPlatform();
  if (chord === null) {
    // Nothing held and nothing alone in use: the drawing's own invitation.
    if (sameLayer(layer, NO_MODIFIERS)) return { name: drawing.title, says: drawing.description };
    const bindable = isBindableChord({ ...layer, code: "KeyA" }, platform);
    return {
      name: drawing.noCommand(modifiersWritten(layer)),
      says: bindable ? drawing.freeHint : needed(),
    };
  }
  if (!isBindableChord(chord, platform)) return { name: drawing.types, says: needed() };
  const kept = keptFor(chord, platform, keyboardLayout());
  if (kept !== null) {
    return {
      name: drawing.reservedSystem,
      says: S.shortcuts.kept(menuEntry(kept)),
      reserved: true,
    };
  }
  const claim = claimOn(chord);
  if (claim === null) return { name: drawing.free, says: drawing.freeHint };
  if (claim.tone === "attention") {
    const system = claim.text === systemReserved;
    return {
      name: system ? drawing.reservedSystem : drawing.reservedBrowser,
      says: claim.text,
      reserved: true,
    };
  }
  const item = currentHost() === "desktop" ? menuItemOn(chord, platform, keyboardLayout()) : null;
  return item === null
    ? { name: drawing.sharedBrowser, says: drawing.sharedHintBrowser }
    : { name: drawing.inMenu(menuEntry(item)), says: drawing.inMenuHint };
}

/**
 * The line under the drawing: a command with what it does, its keys and Change, or what there is to
 * say of a key without one. The button is one and the same for all of them, off where there is no
 * command: the keyboard's place on it outlasts a pointer that wanders over the keys.
 */
const Line = memo(function Line({
  id,
  chord,
  layer,
  held,
  conflicts,
  onCommit,
  onPin,
}: {
  id: CommandId | null;
  chord: Chord | null;
  /** The modifiers drawn. */
  layer: Layer;
  /** The modifiers a click on the drawing would take now, while keys are recorded. */
  held: string;
  conflicts: readonly Conflict[];
  onCommit: (id: CommandId, chord: Chord | null) => void;
  /** The keyboard's focus came to the button, or left it. */
  onPin: (id: CommandId | null, pinned: boolean) => void;
}) {
  const { drawing, commands, record, unbound } = S.shortcuts;
  const state = useRecorderState(id, "drawing");
  const recording = state.phase === "recording";
  useEffect(() => (id === null ? undefined : () => stopRecordingAt(id, "drawing")), [id]);
  const other = id === null ? saysOf(chord, layer) : null;
  const hint = id === null ? null : rowHint(commandById(id), chord, conflicts);
  const warning = hint?.tone === "attention" ? hint.text : null;
  const asks =
    state.phase !== "recording"
      ? null
      : state.notice === null
        ? drawing.pickHint
        : state.notice === "needsModifier"
          ? needed()
          : S.shortcuts.kept(menuEntry(state.notice.kept));
  const name = id === null ? other!.name : commands[id];
  const written =
    chord !== null ? <ChordKbd chord={chord} /> : id === null ? null : <span>{unbound}</span>;
  const change = recording ? S.common.cancel : drawing.change;
  return (
    <Item size="sm" data-slot="drawn-keyboard-line">
      <RowMedia icon={id === null ? KeyboardIcon : COMMAND_ICONS[id]} />
      <ItemContent>
        <LineTitle keys={!recording ? written : held === "" ? record : `${held}…`}>
          {name}
        </LineTitle>
        <Words warning={other?.reserved ?? (asks === null && warning !== null)}>
          {other?.says ?? asks ?? warning ?? S.settingsPage.commandHints[id!]}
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
          disabled={id === null}
          focusableWhenDisabled
          aria-label={id === null ? undefined : `${change}: ${commands[id]}`}
          {...{ [KEEPS_RECORDING]: "" }}
          onClick={() => {
            if (id === null) return;
            if (recording) stopRecordingAt(id, "drawing");
            else startRecording(id, "drawing", (next) => onCommit(id, next));
          }}
          onFocus={(event) => onPin(id, event.currentTarget.matches(":focus-visible"))}
          onBlur={() => {
            if (id !== null) stopRecordingAt(id, "drawing");
            onPin(null, false);
          }}
        >
          {change}
        </Button>
      </ItemActions>
    </Item>
  );
});
