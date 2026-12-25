/**
 * The look of the old library's parts (older-plugins.css), in the page only while a plugin from
 * elsewhere that draws with them runs. The app's own screens draw none of them. It goes once #2088
 * is merged and those plugins draw with the kit.
 */
import href from "../older-plugins.css?url";

export const OLDER_PLUGIN_STYLES_ATTR = "data-older-plugin-styles";

let sheet: { link: HTMLLinkElement; ready: Promise<void> } | undefined;

/** Resolves when the sheet is there, or could not be read: a plugin then draws without it. */
export function ensureOlderPluginStyles(): Promise<void> {
  if (sheet !== undefined) return sheet.ready;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  link.setAttribute(OLDER_PLUGIN_STYLES_ATTR, "");
  const ready = new Promise<void>((resolve) => {
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener(
      "error",
      () => {
        // The next plugin asks again.
        dropOlderPluginStyles();
        console.warn(`The old library's styles could not be loaded: ${href}`);
        resolve();
      },
      { once: true },
    );
  });
  sheet = { link, ready };
  // Before every other sheet: for what both name, the app's rule wins.
  document.head.prepend(link);
  return ready;
}

/** No such plugin runs any more. */
export function dropOlderPluginStyles(): void {
  sheet?.link.remove();
  sheet = undefined;
}
