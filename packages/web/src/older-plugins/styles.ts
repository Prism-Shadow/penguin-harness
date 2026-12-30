/**
 * The look of the old library's parts (older-plugins.css), and the utilities that they and a plugin's
 * own elements are written with (older-utilities.css), in the page only while a plugin from elsewhere
 * that draws something runs. The app's own screens need neither.
 */
import plain from "./older-plugins.css?url";
import utilities from "./older-utilities.css?url";

export const OLDER_PLUGIN_STYLES_ATTR = "data-older-plugin-styles";

let sheets: { links: HTMLLinkElement[]; ready: Promise<void> } | undefined;

/** Resolves when the sheets are there, or one could not be read: a plugin then draws without them. */
export function ensureOlderPluginStyles(): Promise<void> {
  if (sheets !== undefined) return sheets.ready;
  const links = [plain, utilities].map((href) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.setAttribute(OLDER_PLUGIN_STYLES_ATTR, "");
    return link;
  });
  const ready = new Promise<void>((resolve) => {
    const waiting = new Set(links);
    for (const link of links) {
      const loaded = () => {
        waiting.delete(link);
        if (waiting.size === 0) resolve();
      };
      const failed = () => {
        // The next plugin asks again.
        dropOlderPluginStyles();
        console.warn(`The old library's styles could not be loaded: ${link.href}`);
        resolve();
      };
      link.addEventListener("load", loaded, { once: true });
      link.addEventListener("error", failed, { once: true });
    }
  });
  sheets = { links, ready };
  // Before every other sheet: the first one names the layers, and for what both name in a layer the
  // app's rule wins.
  document.head.prepend(...links);
  return ready;
}

/** No such plugin runs any more. */
export function dropOlderPluginStyles(): void {
  for (const link of sheets?.links ?? []) link.remove();
  sheets = undefined;
}
