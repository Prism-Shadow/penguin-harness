/**
 * Settings › Appearance: how much of the desktop shows through the sidebar, on a Mac whose window
 * has the material behind it; elsewhere there is no such row. While the slider is held the sidebar
 * itself follows it, and letting go, or an arrow key, sets it. Esc lets go with nothing changed.
 *
 * What setting it takes (storing, this page, the other windows) comes a moment after the last
 * change, in a frame of its own: a held arrow key changes it thirty times a second.
 */
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Slider } from "@prismshadow/penguin-kit";
import {
  DEFAULT_SIDEBAR_CLARITY,
  S,
  onSidebarClaritySet,
  showSidebarClarity,
  useSidebarMaterial,
} from "@prismshadow/penguin-web/internal";
import { SidebarIcon } from "kubai-icons-react/line";
import { SettingsRow } from "./settings-kit";

/** The default takes hold of a dragged knob this near it, so it is found again by hand. */
const CATCH = 2;
/** How long the slider rests before its value is set. */
const REST_MS = 150;

interface Props {
  value: number;
  onChange: (next: number) => void;
}

export const SidebarClarityRow = memo(function SidebarClarityRow(props: Props) {
  if (!useSidebarMaterial()) return null;
  const words = S.settings.sidebarClarity;
  return (
    <SettingsRow
      anchor="sidebar-transparency"
      icon={SidebarIcon}
      label={words.title}
      description={words.info}
      labelId="appearance-sidebar"
    >
      {(describedBy) => <ClaritySlider {...props} describedBy={describedBy} />}
    </SettingsRow>
  );
});

/** Apart from its row, which then stays as it is while the slider moves. */
function ClaritySlider({
  value,
  onChange,
  describedBy,
}: Props & { describedBy: string | undefined }) {
  const [held, setHeld] = useState<number | null>(null);
  /** The press now on the slider was given up: what it still says is not taken. */
  const dropped = useRef(false);
  const release = useRef<(() => void) | null>(null);
  /** Chosen, and not yet set. */
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; clarity: number } | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const settle = useCallback(() => {
    if (waiting.current === null) return;
    const { timer, clarity } = waiting.current;
    clearTimeout(timer);
    waiting.current = null;
    setHeld(null);
    change.current(clarity);
    showSidebarClarity(null);
  }, []);
  useEffect(
    () =>
      onSidebarClaritySet(() => {
        if (waiting.current === null) return;
        clearTimeout(waiting.current.timer);
        waiting.current = null;
        setHeld(null);
        showSidebarClarity(null);
      }),
    [],
  );
  useEffect(() => {
    window.addEventListener("pagehide", settle);
    return () => {
      window.removeEventListener("pagehide", settle);
      settle();
      // Gone while it was held: the sidebar goes back to what is set.
      release.current?.();
      showSidebarClarity(null);
    };
  }, [settle]);

  const words = S.settings.sidebarClarity;
  const shown = held ?? value;
  const inWords = (at: number) =>
    at === 0 ? words.opaque : at === DEFAULT_SIDEBAR_CLARITY ? words.default : `${at}%`;
  const drop = () => {
    dropped.current = true;
    setHeld(null);
    showSidebarClarity(null);
  };
  const press = () => {
    settle();
    release.current?.();
    dropped.current = false;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      drop();
    };
    const end = (event: PointerEvent) => {
      if (event.type === "pointercancel") drop();
      release.current?.();
    };
    release.current = () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
      release.current = null;
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
  };
  const at = (next: number | readonly number[], reason: string) => {
    const raw = typeof next === "number" ? next : (next[0] ?? value);
    const near = reason !== "keyboard" && Math.abs(raw - DEFAULT_SIDEBAR_CLARITY) <= CATCH;
    return near ? DEFAULT_SIDEBAR_CLARITY : raw;
  };
  return (
    <div
      className="flex w-64 max-w-full min-w-0 items-center gap-3 @max-md:w-full"
      onPointerDownCapture={press}
      onKeyDownCapture={() => {
        dropped.current = false;
      }}
      onBlur={settle}
    >
      <Slider
        className="min-w-0 flex-1"
        min={0}
        max={100}
        step={1}
        value={[shown]}
        aria-label={words.title}
        {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
        getAriaValueText={(_text, now) => inWords(now)}
        onValueChange={(next, { reason }) => {
          if (dropped.current) return;
          const clarity = at(next, reason);
          setHeld(clarity);
          showSidebarClarity(clarity);
        }}
        onValueCommitted={(next, { reason }) => {
          if (dropped.current) return;
          if (waiting.current !== null) clearTimeout(waiting.current.timer);
          waiting.current = {
            timer: setTimeout(settle, REST_MS),
            clarity: at(next, reason),
          };
        }}
      />
      <span className="w-14 shrink-0 text-end text-sm whitespace-nowrap text-muted-foreground tabular-nums">
        {inWords(shown)}
      </span>
    </div>
  );
}
