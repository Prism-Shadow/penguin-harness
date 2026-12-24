/**
 * Printing from a page in the app's frame. The frame may not open the browser's own windows
 * (PAGE_FRAME_SANDBOX has no `allow-modals`), since `alert()` and `confirm()` would stop the whole
 * app, and `print()` is one of them. So the page's `window.print` is answered here: a copy of the
 * page as it stands goes into a hidden frame that may print and can't run a script.
 *
 * The copy is the page's own address, so its styles, pictures and policy are the page's, with the
 * page's elements put in place of what the address sends. Paper is light: an app in dark mode has
 * written dark colours into the page, and the copy is given the light ones.
 */
import { applyWorkbenchTheme, readDocumentTheme } from "./workbench-theme";

const PRINT_FRAME_SANDBOX = "allow-same-origin allow-modals";

/** How long a stylesheet or a picture may keep the print window waiting. */
const LOAD_LIMIT_MS = 5000;

/** The frame being printed; a second call meanwhile does nothing. */
let printing: HTMLIFrameElement | null = null;

const atMost = (work: Promise<unknown>) =>
  Promise.race([work, new Promise((done) => setTimeout(done, LOAD_LIMIT_MS))]);

const settled = (el: Element) =>
  new Promise<void>((done) => {
    for (const type of ["load", "error"]) el.addEventListener(type, () => done(), { once: true });
  });

/** A drawing or a picture held in memory, as a picture that lasts; null when it can't be read. */
function pictureOf(el: HTMLCanvasElement | HTMLImageElement): string | null {
  try {
    if (el.nodeName === "CANVAS") return (el as HTMLCanvasElement).toDataURL();
    const canvas = document.createElement("canvas");
    canvas.width = (el as HTMLImageElement).naturalWidth;
    canvas.height = (el as HTMLImageElement).naturalHeight;
    canvas.getContext("2d")?.drawImage(el, 0, 0);
    return canvas.toDataURL();
  } catch {
    return null;
  }
}

/** The page's elements as they stand, with what is typed, drawn and scrolled away. */
export function copyForPrint(source: Document): HTMLElement {
  const root = source.documentElement.cloneNode(true) as HTMLElement;
  const from = [source.documentElement, ...source.documentElement.querySelectorAll("*")];
  const to = [root, ...root.querySelectorAll("*")];
  const important = (el: Element, styles: Record<string, string>) => {
    for (const [name, value] of Object.entries(styles))
      (el as HTMLElement).style?.setProperty(name, value, "important");
  };
  const unroll = new Set<number>();
  const indexOf = new Map(from.map((el, i) => [el, i]));

  from.forEach((el, i) => {
    const copy = to[i]!;
    switch (el.nodeName) {
      case "SCRIPT":
      case "NOSCRIPT":
        return copy.remove();
      case "META":
        if (/refresh/i.test(el.getAttribute("http-equiv") ?? "")) copy.remove();
        return;
      case "STYLE": {
        // Rules a script wrote stand in the sheet and not in the text.
        const rules = (el as HTMLStyleElement).sheet?.cssRules;
        if (rules?.length && !el.textContent?.trim())
          copy.textContent = Array.from(rules, (rule) => rule.cssText).join("\n");
        return;
      }
      case "INPUT": {
        const { value, checked, type } = el as HTMLInputElement;
        if (type === "file") return;
        copy.setAttribute("value", value);
        (copy as HTMLInputElement).value = value;
        (copy as HTMLInputElement).checked = checked;
        return;
      }
      case "SELECT":
        Array.from((el as HTMLSelectElement).options, (option, n) => {
          (copy as HTMLSelectElement).options[n]!.selected = option.selected;
        });
        return;
      case "TEXTAREA":
        (copy as HTMLTextAreaElement).value = (el as HTMLTextAreaElement).value;
        if (el.scrollHeight > el.clientHeight)
          important(copy, { height: `${el.scrollHeight + 4}px`, "max-height": "none" });
        return;
      case "IMG":
        copy.setAttribute("loading", "eager");
        if ((el as HTMLImageElement).currentSrc.startsWith("blob:")) {
          const src = pictureOf(el as HTMLImageElement);
          if (src !== null) copy.setAttribute("src", src);
        }
        return;
      case "CANVAS": {
        // Without scripts a canvas shows its fallback text.
        const src = pictureOf(el as HTMLCanvasElement);
        if (src === null) return;
        const img = source.createElement("img");
        for (const { name, value } of Array.from(copy.attributes))
          if (name !== "width" && name !== "height") img.setAttribute(name, value);
        img.src = src;
        const style = source.defaultView!.getComputedStyle(el);
        important(img, {
          display: style.display === "inline" ? "inline-block" : style.display,
          width: `${el.getBoundingClientRect().width}px`,
          height: "auto",
          "max-width": "100%",
        });
        return copy.replaceWith(img);
      }
    }
    // Paper doesn't scroll: whatever does shows all it holds, and what holds it grows along.
    if (el.scrollHeight <= el.clientHeight + 1 || el.clientHeight === 0) return;
    const { overflowY } = source.defaultView!.getComputedStyle(el);
    if (!/auto|scroll/.test(overflowY) && el !== source.scrollingElement) return;
    for (let up: Element | null = el; up !== null; up = up.parentElement)
      unroll.add(indexOf.get(up)!);
  });

  for (const i of unroll) {
    const { position } = source.defaultView!.getComputedStyle(from[i]!);
    important(to[i]!, {
      height: "auto",
      "max-height": "none",
      overflow: "visible",
      ...(position === "fixed" || position === "absolute" ? { position: "static" } : {}),
    });
  }
  const sheets = source.adoptedStyleSheets ?? [];
  if (sheets.length > 0) {
    const style = source.createElement("style");
    style.textContent = sheets
      .flatMap((sheet) => Array.from(sheet.cssRules, (rule) => rule.cssText))
      .join("\n");
    root.querySelector("head")?.append(style);
  }
  return root;
}

/** Puts `root` in place of what `doc` holds, once the styles and pictures in it have loaded. */
async function show(doc: Document, root: HTMLElement): Promise<void> {
  const sheets = Array.from(
    root.querySelectorAll('link[rel~="stylesheet"][href]:not([media="print"]):not([disabled])'),
    settled,
  );
  doc.replaceChild(doc.adoptNode(root), doc.documentElement);
  // Decoded and not loaded: a picture the browser still holds may fire no event here.
  const pictures = Array.from(doc.images, (img) => img.decode().catch(() => undefined));
  await atMost(Promise.all([...sheets, ...pictures]));
}

/** Answers a page's own question for the system's dark mode with no. */
function preferLight(sheet: CSSStyleSheet): void {
  const ask = (media: MediaList) => {
    if (!media.mediaText.includes("prefers-color-scheme")) return;
    media.mediaText = media.mediaText
      .replace(/\(prefers-color-scheme:\s*dark\)/g, "(max-width: 0px)")
      .replace(/\(prefers-color-scheme:\s*light\)/g, "(min-width: 0px)");
  };
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules) as (CSSGroupingRule &
      Partial<CSSMediaRule & CSSImportRule>)[]) {
      if (rule.media) ask(rule.media);
      if (rule.styleSheet) preferLight(rule.styleSheet);
      else if (rule.cssRules?.length) walk(rule.cssRules);
    }
  };
  try {
    ask(sheet.media);
    walk(sheet.cssRules);
  } catch {
    // Another site's stylesheet can't be read.
  }
}

/** The light look of the app, read in `doc` from the app's own styles. */
async function lightTheme(doc: Document) {
  const root = document.documentElement.cloneNode(false) as HTMLElement;
  root.classList.remove("dark");
  root.style.colorScheme = "light";
  // A theme of the reader's own is written on the root for the mode that shows.
  for (const name of Array.from(root.style))
    if (name.startsWith("--ui-")) root.style.removeProperty(name);
  const head = document.createElement("head");
  for (const el of document.head.querySelectorAll('style, link[rel~="stylesheet"]'))
    head.append(el.cloneNode(true));
  root.append(head);
  await show(doc, root);
  return readDocumentTheme(doc);
}

async function printPage(source: Document): Promise<void> {
  if (printing !== null) return;
  const view = source.defaultView;
  if (view === null) return;
  const frame = document.createElement("iframe");
  printing = frame;
  try {
    view.dispatchEvent(new Event("beforeprint"));
    // Taken now: a page may undo what it changed for the paper as soon as print() returns.
    const copy = copyForPrint(source);
    view.dispatchEvent(new Event("afterprint"));
    const box = view.frameElement?.getBoundingClientRect();
    frame.setAttribute("sandbox", PRINT_FRAME_SANDBOX);
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = `position:fixed;left:-20000px;top:0;border:0;width:${box?.width ?? 800}px;height:${box?.height ?? 600}px`;
    frame.src = source.URL.split("#")[0]!;
    const loaded = settled(frame);
    document.body.append(frame);
    await atMost(loaded);
    const doc = frame.contentDocument;
    if (doc === null) return;
    const light = document.documentElement.classList.contains("dark")
      ? await lightTheme(doc)
      : null;
    await show(doc, copy);
    if (light !== null) applyWorkbenchTheme(doc, light);
    if (view.matchMedia("(prefers-color-scheme: dark)").matches)
      Array.from(doc.styleSheets).forEach(preferLight);
    await atMost(doc.fonts.ready);
    // An entrance would be printed at its first frame, which is often empty.
    for (const animation of doc.getAnimations()) {
      try {
        animation.finish();
      } catch {
        animation.cancel(); // One without an end.
      }
    }
    // A frame still loading would print later, when it is gone.
    frame.contentWindow?.stop();
    // Returns when the print window has been closed.
    frame.contentWindow?.print();
  } finally {
    frame.remove();
    printing = null;
  }
}

/** Lets the page in `frame` print with `window.print()`. Called on every load. */
export function letFramePrint(frame: HTMLIFrameElement | null): void {
  try {
    const view = frame?.contentWindow;
    const doc = frame?.contentDocument;
    if (view && doc)
      view.print = () =>
        void printPage(doc).catch((error: unknown) => console.error("print:", error));
  } catch {
    // Not our document to answer for.
  }
}
