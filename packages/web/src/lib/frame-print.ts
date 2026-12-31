/**
 * `window.print()` of a page in the app's frame. Its own print window takes `allow-modals`, and with
 * that an `alert()` in the page would stop the whole app, and a page could hold the app's reload. So
 * a copy of the page as it stands is printed from a hidden frame that may, and runs no script.
 */
import { applyWorkbenchTheme, readDocumentTheme, type WorkbenchTheme } from "./workbench-theme";

/** How long a stylesheet or a picture may keep the print window waiting. */
const LOAD_LIMIT_MS = 5000;

/** Paper doesn't scroll, and an entrance would be printed at its first frame, which is often empty. */
const PAPER_CSS = `
/* ui-allow hand-css: for the page's copy on paper, never on a part in the app */
[data-on-paper] { position: relative !important; inset: auto !important; height: auto !important;
  max-height: none !important; overflow: visible !important }
/* ui-allow hand-css: for the page's copy on paper, never on a part in the app */
*, ::before, ::after { animation-duration: 0s !important; animation-delay: 0s !important;
  transition: none !important }`;

/** The app's light look, also while it is dark: the class is back before anything is drawn. */
function lightTheme(): WorkbenchTheme {
  const { classList } = document.documentElement;
  const dark = classList.contains("dark");
  classList.remove("dark");
  try {
    return readDocumentTheme(document);
  } finally {
    classList.toggle("dark", dark);
  }
}

/** The page as HTML, with what no attribute says: what was typed, chosen, drawn and scrolled away. */
export function paperOf(source: Document): string {
  const paper = document.implementation.createHTMLDocument();
  const root = paper.importNode(source.documentElement, true);
  paper.replaceChild(root, paper.documentElement);
  const copies = root.querySelectorAll<HTMLElement>("*");
  source.documentElement.querySelectorAll<HTMLElement>("*").forEach((el, i) => {
    const copy = copies[i]!;
    if (el.nodeName === "INPUT") {
      const { value, checked } = el as HTMLInputElement;
      copy.setAttribute("value", value);
      copy.toggleAttribute("checked", checked);
    } else if (el.nodeName === "OPTION") {
      copy.toggleAttribute("selected", (el as HTMLOptionElement).selected);
    } else if (el.nodeName === "TEXTAREA") {
      copy.textContent = (el as HTMLTextAreaElement).value;
    } else if (el.nodeName === "IMG") {
      copy.removeAttribute("loading");
    } else if (el.nodeName === "NOSCRIPT") {
      copy.remove();
    } else if (el.nodeName === "CANVAS") {
      const img = paper.createElement("img");
      for (const { name, value } of copy.attributes) img.setAttribute(name, value);
      img.style.cssText += `;width:${el.getBoundingClientRect().width}px;height:auto;max-width:100%`;
      try {
        img.src = (el as HTMLCanvasElement).toDataURL();
        copy.replaceWith(img);
      } catch {
        // It holds another site's picture, which can't be read.
      }
    }
    if (el.clientHeight === 0 || el.scrollHeight <= el.clientHeight + 1) return;
    if (!/auto|scroll/.test(source.defaultView!.getComputedStyle(el).overflowY)) return;
    // What scrolls shows all it holds, and what holds it grows along.
    for (let up: Element | null = copy; up !== null; up = up.parentElement)
      up.setAttribute("data-on-paper", "");
    if (el.nodeName === "TEXTAREA")
      copy.style.setProperty("height", `${el.scrollHeight + 4}px`, "important");
  });
  // Rules a script wrote stand in the sheet and not in the text.
  const written = Array.from(source.styleSheets).filter(
    ({ ownerNode }) => ownerNode?.nodeName === "STYLE" && !ownerNode.textContent?.trim(),
  );
  const style = paper.createElement("style");
  style.textContent = [...written, ...source.adoptedStyleSheets]
    .flatMap((sheet) => Array.from(sheet.cssRules, (rule) => rule.cssText))
    .concat(PAPER_CSS)
    .join("\n");
  paper.head.append(style);
  // Written into the hidden frame, the copy would take the app's address for its own.
  const base = paper.createElement("base");
  base.href = source.baseURI;
  paper.head.prepend(base);
  applyWorkbenchTheme(paper, lightTheme());
  return (source.compatMode === "CSS1Compat" ? "<!doctype html>" : "") + root.outerHTML;
}

/** The frame being printed; a second call meanwhile does nothing. */
let printing: HTMLIFrameElement | null = null;

async function printPage(source: Document): Promise<void> {
  if (printing !== null) return;
  const frame = (printing = document.createElement("iframe"));
  const load = (begin: () => void) =>
    new Promise((done) => {
      frame.addEventListener("load", done, { once: true });
      setTimeout(done, LOAD_LIMIT_MS);
      begin();
    });
  try {
    // Taken now: a page may undo what it changed for the paper as soon as print() returns.
    source.defaultView!.dispatchEvent(new Event("beforeprint"));
    const html = paperOf(source);
    source.defaultView!.dispatchEvent(new Event("afterprint"));
    frame.setAttribute("sandbox", "allow-same-origin allow-modals");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
    // Loaded from the page's own address, for the policy its server sends with it.
    frame.src = source.URL;
    await load(() => document.body.append(frame));
    const doc = frame.contentDocument!;
    await load(() => {
      doc.open();
      doc.write(html);
      doc.close();
    });
    await doc.fonts.ready;
    // A frame still loading would print later, when it is gone. print() returns once its window is closed.
    frame.contentWindow!.stop();
    frame.contentWindow!.print();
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
