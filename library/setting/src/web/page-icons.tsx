/**
 * The drawings of the Settings pages: Kubai's colour style in the page's own accent (its top, a
 * search result), and the line drawing of the same name (the sidebar's row, in the row's ink).
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ControlIcon } from "@prismshadow/penguin-web/internal";
import type { KubaiIconComponent } from "kubai-icons-react";
import * as Color from "kubai-icons-react";
import * as Line from "kubai-icons-react/line";

export interface PageIcon {
  icon: KubaiIconComponent;
  line: KubaiIconComponent;
  color: string;
}

const page = (icon: KubaiIconComponent, line: KubaiIconComponent, color: string): PageIcon => ({
  icon,
  line,
  color,
});

/**
 * By the names pages give them: the app's own by their key, a contributed page's by the registry
 * name its data carries, the Project settings' tabs by theirs. Any other name gets the app window.
 */
// ui-allow fixed-color: each page's own accent, which tells it from its neighbours in any theme
export const PAGE_ICONS: Readonly<Record<string, PageIcon>> = {
  // The eight pages, their sub-pages and what the App Center has
  appearance: page(Color.PaletteIcon, Line.PaletteIcon, "#EC4899"),
  chat: page(Color.MessageCircleIcon, Line.MessageCircleIcon, "#0EA5E9"),
  keyboard: page(Color.KeyboardIcon, Line.KeyboardIcon, "#6366F1"),
  account: page(Color.UserIcon, Line.UserIcon, "#F59E0B"),
  access: page(Color.ShieldIcon, Line.ShieldIcon, "#22C55E"),
  storage: page(Color.HardDriveIcon, Line.HardDriveIcon, "#F97316"),
  server: page(Color.GlobeIcon, Line.GlobeIcon, "#14B8A6"),
  general: page(Color.SettingsIcon, Line.SettingsIcon, "#64748B"),
  archived: page(Color.ArchiveIcon, Line.ArchiveIcon, "#F59E0B"),
  plugins: page(Color.PuzzleIcon, Line.PuzzleIcon, "#F59E0B"),
  pluginSources: page(Color.PackageIcon, Line.PackageIcon, "#F59E0B"),
  moduleRequests: page(Color.HandIcon, Line.HandIcon, "#F97316"),
  usage: page(Color.GaugeIcon, Line.GaugeIcon, "#0EA5E9"),
  // Registry names a contributed page may carry
  hardDrive: page(Color.HardDriveIcon, Line.HardDriveIcon, "#64748B"),
  globe: page(Color.GlobeIcon, Line.GlobeIcon, "#14B8A6"),
  network: page(Color.GlobeIcon, Line.GlobeIcon, "#14B8A6"),
  appWindow: page(Color.AppWindowIcon, Line.AppWindowIcon, "#6366F1"),
  plug: page(Color.PlugIcon, Line.PlugIcon, "#22C55E"),
  gear: page(Color.SettingsIcon, Line.SettingsIcon, "#64748B"),
  puzzle: page(Color.PuzzleIcon, Line.PuzzleIcon, "#F59E0B"),
  broom: page(Color.BroomIcon, Line.BroomSparklesIcon, "#14B8A6"),
  history: page(Color.HistoryIcon, Line.HistoryIcon, "#6366F1"),
  messages: page(Color.MessagesSquareIcon, Line.MessagesSquareIcon, "#0EA5E9"),
  users: page(Color.UsersIcon, Line.UsersIcon, "#8B5CF6"),
  // Project settings
  members: page(Color.UsersIcon, Line.UsersIcon, "#8B5CF6"),
  defaults: page(Color.SlidersIcon, Line.SlidersIcon, "#6366F1"),
  security: page(Color.ShieldCheckIcon, Line.ShieldCheckIcon, "#22C55E"),
  multimodal: page(Color.CpuIcon, Line.CpuIcon, "#22C55E"),
};

const FALLBACK_ICON = page(Color.AppWindowIcon, Line.AppWindowIcon, "#64748B");

export function pageIcon(name: string | undefined): PageIcon {
  return (
    (name !== undefined && Object.hasOwn(PAGE_ICONS, name) && PAGE_ICONS[name]) || FALLBACK_ICON
  );
}

/** A page's icon at a row's size: in its accent, or with `line` in the text's own colour. */
export function PageIconMark({
  name,
  box = 16,
  line = false,
}: {
  name: string | undefined;
  box?: number;
  line?: boolean;
}) {
  const { icon: Icon, line: LineIcon, color } = pageIcon(name);
  if (line) return <ControlIcon icon={LineIcon} box={box} />;
  return (
    <Icon
      aria-hidden
      size={box}
      color={color}
      style={{ width: box, height: box, flexShrink: 0 }}
      trigger="none"
    />
  );
}

/** Kubai's own tween, one way: its length and its curve (kubai-icons' motion.js). */
const ENTRY_TWEEN = { duration: 460, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
/** That length plus the pause at its far end before it plays back, as the package's own tap does. */
const ENTRY_MOTION_MS = 700;

const reducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** The history entry whose page icon played last: a remount of the same page doesn't replay it. */
let playedFor: string | null = null;

/**
 * A page's large icon, at the top of its page. It plays its motion once as the page is entered
 * (`entry`: the history entry's key), forward and back to rest, and stays still under reduced
 * motion.
 */
export function PageIconHero({
  name,
  entry,
  box = 40,
}: {
  name: string | undefined;
  entry: string;
  box?: number;
}) {
  const { icon: Icon, color } = pageIcon(name);
  const [hover, setHover] = useState(false);
  useEffect(() => {
    if (playedFor === entry) return;
    if (reducedMotion()) {
      playedFor = entry;
      return;
    }
    let back = 0;
    // A frame after mount, so the drawing is attached before it is asked to move.
    const start = requestAnimationFrame(() => {
      playedFor = entry;
      setHover(true);
      back = window.setTimeout(() => setHover(false), ENTRY_MOTION_MS);
    });
    return () => {
      cancelAnimationFrame(start);
      clearTimeout(back);
      setHover(false);
    };
  }, [entry]);
  return (
    <Icon
      aria-hidden
      size={box}
      color={color}
      hover={hover}
      data-entry-motion={hover ? "" : undefined}
      style={{ width: box, height: box, flexShrink: 0 }}
      trigger="none"
    />
  );
}

/** The same for a picture with no parts to play (a plugin's icon): it grows and fades in as a whole. */
export function PageIconEntrance({ entry, children }: { entry: string; children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null || playedFor === entry) return;
    playedFor = entry;
    if (reducedMotion() || typeof el.animate !== "function") return;
    const motion = el.animate(
      { opacity: [0, 1], transform: ["scale(0.8)", "scale(1)"] },
      ENTRY_TWEEN,
    );
    return () => {
      // Taken away before it was seen (React's strict mount): the next mount plays it.
      if (motion.playState === "running") playedFor = null;
      motion.cancel();
    };
  }, [entry]);
  return (
    <span ref={box} className="flex shrink-0">
      {children}
    </span>
  );
}
