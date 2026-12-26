/**
 * The small pictures the Appearance page offers its choices by: a window of the app in a theme's
 * own colours, corners and type, and a terminal in the colours it takes.
 *
 * A window is drawn from values alone. An element that carries `data-theme-scope` resolves a
 * built-in theme's tokens (packages/kit/src/themes), whatever the page wears, so nothing here
 * repeats a theme's colours. An imported pack's stylesheet is loaded only while the pack is worn;
 * its picture is drawn in Frost's shape from the three colours its manifest gives for each mode.
 * No component is drawn in a scope: what a theme does to one is the page root's alone. Each is
 * drawn again only when something it shows has changed, not with every choice on the page.
 */
import { memo, type CSSProperties } from "react";
import { cn } from "@prismshadow/penguin-kit";
import { INITIAL_THEME_ID } from "@prismshadow/penguin-kit/themes";
import type { ThemePaint } from "@prismshadow/penguin-kit/boot";
import {
  accentSwatches,
  effectiveAccent,
  type ThemeEntry,
} from "@prismshadow/penguin-web/internal";
import { terminalChrome } from "@prismshadow/penguin-library-terminal/web";

type AccentChoice = Parameters<typeof effectiveAccent>[1];

interface Look {
  theme: ThemeEntry;
  dark: boolean;
  /** Shown where the theme lists it, and as the theme's own where it does not. */
  accent: AccentChoice;
  /** What a theme of the reader's own changes of `theme`, by mode. */
  own?: Pick<ThemePaint, "light" | "dark"> | undefined;
}

/** An imported pack's three colours, over Frost's values. */
function packValues({ theme, dark, accent }: Look): CSSProperties {
  const { canvas, ink, accent: own } = theme.swatches[dark ? "dark" : "light"];
  const shown = effectiveAccent(theme, accent);
  const fill = accentSwatches(theme, dark).find((swatch) => swatch.value === shown)?.color ?? own;
  const between = (share: number) => `color-mix(in srgb, ${ink} ${share}%, ${canvas})`;
  return {
    "--ui-shell-main-bg": canvas,
    "--ui-shell-field": between(9),
    "--ui-surface": canvas,
    "--ui-surface-muted": between(6),
    "--ui-fg": ink,
    "--ui-fg-muted": between(65),
    "--ui-line-emphasis": between(25),
    "--ui-accent": fill,
  } as CSSProperties;
}

/** What makes an element resolve `look`'s values, for its own subtree. */
function scope(look: Look) {
  const { theme, dark, accent } = look;
  const preset = effectiveAccent(theme, accent);
  const own = look.own?.[dark ? "dark" : "light"];
  return {
    "data-theme-scope": "",
    "data-theme": theme.builtin ? theme.id : INITIAL_THEME_ID,
    ...(theme.builtin && preset !== "neutral" ? { "data-accent": preset } : {}),
    className: dark ? "dark" : "",
    ...(theme.builtin && own === undefined
      ? {}
      : { style: { ...(theme.builtin ? {} : packValues(look)), ...own } as CSSProperties }),
  };
}

/** The window: the sidebar with a chosen row, a message, two lines of text, the message box. */
export const WindowPicture = memo(function WindowPicture({
  small = false,
  ...look
}: Look & { small?: boolean }) {
  const { className, ...scoped } = scope(look);
  // ui-allow hand-box: a line of text drawn small
  const bar = "block rounded-(--ui-radius-pill) bg-(--ui-fg-muted) opacity-40";
  return (
    <span
      {...scoped}
      className={cn(
        "flex size-full bg-(--ui-shell-field) font-(family-name:--ui-font-sans) text-(--ui-fg)",
        className,
      )}
    >
      {/* ui-allow hand-size: the sidebar's part of a window of any width */}
      <span className={cn("flex w-[27%] flex-col px-[5%]", small ? "gap-1 pt-2" : "gap-1.5 pt-3")}>
        <span className={cn(bar, small ? "h-0.75" : "h-1")} />
        {/* ui-allow hand-box: the chosen row, as round as the theme draws it */}
        <span
          className={cn(
            "-mx-0.75 block rounded-[calc(var(--ui-radius-md)*0.4)]",
            "bg-(--ui-fg)/10",
            small ? "h-1.75" : "h-2.75",
          )}
        />
        <span className={cn(bar, small ? "h-0.75" : "h-1")} />
      </span>
      <span
        className={cn(
          "flex min-w-0 flex-1 flex-col border-s border-(--ui-fg)/10 bg-(--ui-shell-main-bg)",
          small ? "gap-1 p-1.5" : "gap-1.5 p-2",
        )}
      >
        {/* ui-allow hand-box, hand-color: a message, in the theme's own values */}
        <span
          className={cn(
            "block w-1/2 self-end rounded-[min(var(--ui-radius-md),0.5rem)] bg-[color-mix(in_srgb,var(--ui-surface-muted),var(--ui-fg)_5%)]",
            small ? "h-2" : "h-3",
          )}
        />
        {!small && (
          // One line high: where there is no room for the second character, it wraps out of sight.
          <span className="-my-[0.25em] flex h-[1.5em] shrink-0 flex-wrap gap-x-1 overflow-hidden text-lg leading-normal">
            <span>Aa</span>
            <span>永</span>
          </span>
        )}
        {/* ui-allow hand-box: a line of text, in the theme's own ink */}
        <span className={cn(small ? "h-0.5" : "h-0.75", "block w-5/6 bg-(--ui-fg)/25")} />
        {/* ui-allow hand-box: a line of text, in the theme's own ink */}
        <span className={cn(small ? "h-0.5" : "h-0.75", "block w-3/5 bg-(--ui-fg)/25")} />
        {/* ui-allow hand-box: the message box, in the theme's own values */}
        <span
          className={cn(
            "mt-auto flex items-center rounded-[min(var(--ui-radius-md),0.5rem)] border border-(--ui-line-emphasis) bg-(--ui-surface)",
            small ? "gap-1 p-px ps-1" : "gap-1.5 p-1 ps-1.5",
          )}
        >
          <span className={cn(bar, "flex-1", small ? "h-0.5" : "h-0.75")} />
          {/* ui-allow hand-box: the button that sends, in the theme's accent */}
          <span
            className={cn(
              "block rounded-(--ui-radius-control) bg-(--ui-accent)",
              small ? "size-2" : "size-2.75",
            )}
          />
        </span>
      </span>
    </span>
  );
});

/** Light, dark, or both halves of one window for the mode the system decides. */
export const ModePicture = memo(function ModePicture({
  mode,
  ...look
}: Omit<Look, "dark"> & { mode: "light" | "dark" | "system" }) {
  if (mode !== "system") return <WindowPicture {...look} dark={mode === "dark"} small />;
  return (
    <>
      {/* Each half ends where the other begins, so neither shines through at the other's corners. */}
      <span className="absolute inset-0 [clip-path:inset(0_49%_0_0)]">
        <WindowPicture {...look} dark={false} small />
      </span>
      <span className="absolute inset-0 [clip-path:inset(0_0_0_50%)]">
        <WindowPicture {...look} dark small />
      </span>
    </>
  );
});

/** A terminal in the page's theme, in its light or dark colours as the terminal itself takes them. */
export const TerminalPicture = memo(function TerminalPicture({
  appDark,
  dark,
}: {
  appDark: boolean;
  dark: boolean;
}) {
  const { root } = terminalChrome(appDark, dark);
  return (
    <span
      {...(root.style !== undefined ? { style: root.style } : {})}
      className={cn("block size-full", root.className)}
    >
      <span className="flex size-full flex-col gap-px bg-background p-2 text-start font-mono text-foreground">
        {/* ui-allow hand-box: words of a terminal, drawn small */}
        <TerminalLine words={["w-2 bg-success", "w-8 bg-foreground/70"]} />
        <TerminalLine words={["w-12 bg-muted-foreground/60"]} />
        {/* ui-allow hand-box: words of a terminal, drawn small */}
        <TerminalLine words={["w-2 bg-success", "w-1.5 bg-foreground/70"]} />
      </span>
    </span>
  );
});

function TerminalLine({ words }: { words: readonly string[] }) {
  return (
    <span className="flex h-2.5 items-center gap-1">
      {words.map((word) => (
        <span key={word} className={cn("block h-0.75", word)} />
      ))}
    </span>
  );
}
