/**
 * The macOS material behind the sidebar, as the app window asks the desktop shell for it.
 *
 * A theme pack opts in through the kit's `--sidebar-vibrant` token: the sidebar's fill laid over
 * the material, translucent, or `none` (the kit's default) for a pack whose sidebar stays opaque.
 * The window asks the shell (lib/window-bridge.ts) for the material while the shown pack has one,
 * and marks <html> `data-vibrancy` only once the shell says the material is there: that mark is
 * what clears the window down to the sidebar (styles.css), so a browser, Windows, Linux, an older
 * shell, or a Mac with "Reduce transparency" set never turns anything see-through.
 *
 * It also stays off where the material could not match the page: under a wallpaper (the image is
 * the window then). macOS draws the material in the window's appearance, which a shell with
 * `setAppearance` sets from the app's mode (state/theme.tsx); an older shell leaves it on the
 * system's, so there it also stays off while the app is in the other mode from the system's, or a
 * dark sidebar would sit on a light material.
 */
import { useEffect, useLayoutEffect, useState } from "react";
import { useWindowVibrant, windowBridge } from "../lib/window-bridge";
import { followSidebarClarity } from "../state/sidebar-clarity";

const SYSTEM_DARK = "(prefers-color-scheme: dark)";
const REDUCED_TRANSPARENCY = "(prefers-reduced-transparency: reduce)";

/** Whether the page as it is painted now wants the material. */
function wantsMaterial(followsApp: boolean): boolean {
  const root = document.documentElement;
  const fill = getComputedStyle(root).getPropertyValue("--sidebar-vibrant").trim();
  if (fill === "" || fill === "none") return false;
  const media = (query: string) =>
    typeof window.matchMedia === "function" && window.matchMedia(query).matches;
  if (media(REDUCED_TRANSPARENCY)) return false;
  return followsApp || root.classList.contains("dark") === media(SYSTEM_DARK);
}

/** Asks for the material while `allowed` and the page wants it, and marks <html> while it is on. */
export function useWindowMaterial(allowed: boolean): void {
  const bridge = windowBridge();
  const vibrant = useWindowVibrant(bridge);
  const capable = bridge?.setVibrancy !== undefined;
  const followsApp = bridge?.setAppearance !== undefined;
  // Read at once, so the first thing the shell hears is what the page wants: an opening "no" would
  // take away the material the window was built with, only to ask for it back a frame later.
  const [wanted, setWanted] = useState(() => capable && allowed && wantsMaterial(followsApp));

  // What the page wants follows the theme pack, the mode and the system's appearance.
  useLayoutEffect(() => {
    if (!capable || !allowed) {
      setWanted(false);
      return;
    }
    const read = () => setWanted(wantsMaterial(followsApp));
    read();
    const root = document.documentElement;
    const observer = new MutationObserver(read);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["class", "data-theme", "data-theme-base", "data-accent"],
    });
    const queries =
      typeof window.matchMedia === "function"
        ? [SYSTEM_DARK, REDUCED_TRANSPARENCY].map((query) => window.matchMedia(query))
        : [];
    for (const query of queries) query.addEventListener("change", read);
    return () => {
      observer.disconnect();
      for (const query of queries) query.removeEventListener("change", read);
    };
  }, [capable, allowed, followsApp]);

  // How much of it shows is one value for every window of the app.
  useEffect(followSidebarClarity, []);

  // The shell is asked on every change, and told the page no longer needs it on the way out.
  useEffect(() => {
    if (!capable) return;
    bridge.setVibrancy!(wanted);
  }, [bridge, capable, wanted]);
  useEffect(() => {
    if (!capable) return;
    return () => bridge.setVibrancy!(false);
  }, [bridge, capable]);

  const on = wanted && vibrant;
  useLayoutEffect(() => {
    if (!on) return;
    const root = document.documentElement;
    root.setAttribute("data-vibrancy", "");
    return () => root.removeAttribute("data-vibrancy");
  }, [on]);
}
