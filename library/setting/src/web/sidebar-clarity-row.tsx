/**
 * Settings › Appearance: how much of the desktop shows through the sidebar, on a Mac whose window
 * has the material behind it; elsewhere there is no such row. While the slider is held the sidebar
 * itself follows it, and letting go, or an arrow key, sets it. Esc lets go with nothing changed.
 */
import { memo, useEffect, useRef, useState } from "react";
import { Slider } from "@prismshadow/penguin-kit";
import {
  DEFAULT_SIDEBAR_CLARITY,
  S,
  showSidebarClarity,
  useSidebarMaterial,
} from "@prismshadow/penguin-web/internal";
import { SidebarIcon } from "kubai-icons-react/line";
import { SettingsRow } from "./settings-kit";

/** The default takes hold of a dragged knob this near it, so it is found again by hand. */
const CATCH = 2;

export const SidebarClarityRow = memo(function SidebarClarityRow({
  value,
  onChange,
}: {
  value: number;
  onChange: (next: number) => void;
}) {
  const material = useSidebarMaterial();
  const [held, setHeld] = useState<number | null>(null);
  /** The press now on the slider was given up: what it still says is not taken. */
  const dropped = useRef(false);
  const release = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      // Gone while it was held: the sidebar goes back to what is set.
      release.current?.();
      showSidebarClarity(null);
    },
    [],
  );
  if (!material) return null;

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
    <SettingsRow
      anchor="sidebar-transparency"
      icon={SidebarIcon}
      label={words.title}
      description={words.info}
      labelId="appearance-sidebar"
    >
      {(describedBy) => (
        <div
          className="flex w-64 max-w-full min-w-0 items-center gap-3 @max-md:w-full"
          onPointerDownCapture={press}
          onKeyDownCapture={() => {
            dropped.current = false;
          }}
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
              setHeld(null);
              onChange(at(next, reason));
              showSidebarClarity(null);
            }}
          />
          <span className="w-14 shrink-0 text-end text-sm whitespace-nowrap text-muted-foreground tabular-nums">
            {inWords(shown)}
          </span>
        </div>
      )}
    </SettingsRow>
  );
});
