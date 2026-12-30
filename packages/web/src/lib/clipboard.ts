/**
 * Clipboard writes for the whole Web App — the one place that knows the async Clipboard
 * API is not always there.
 *
 * `navigator.clipboard` is secure-context-only: it is `undefined` on a plain-HTTP origin
 * that is not localhost, which is exactly the shape a non-loopback `HOST` bind serves (a
 * LAN address, a remote install reached at `http://<host>:7364`). Reaching straight for
 * it there writes nothing at all, so every copy affordance goes through this entry.
 *
 * The write itself is `copy-to-clipboard`'s: the Clipboard API in a secure context, and
 * otherwise (or when the API refuses) a hidden, out-of-layout element selected and copied
 * with the document's own copy command — reached without suspending, inside the click's
 * own task, because that command is only honoured while a user gesture is in progress —
 * with the page's selection and focused input handed back afterwards. The module stays so
 * callers never name the package or its options, and a later change of implementation
 * touches this file alone.
 *
 * Every write is plain text alone, on both paths. That is the reason for `format`: the copy
 * command copies the hidden element as the browser copies any selection, adding a `text/html`
 * flavour that carries the page's inherited ink and font — the dark theme's light text on a
 * pasted page — unless its copy event is cancelled and handed the text, which `format` makes
 * the library do. On the Clipboard API path it writes one ClipboardItem holding `text/plain`
 * instead of `writeText`; where ClipboardItem does not exist the library falls through to the
 * command, still plain text alone.
 */
import copy from "copy-to-clipboard";

/** The kit's copy buttons raise it on the document: they write by themselves. */
const KIT_WRITES = "penguin:clipboard-write";

let turn = new AbortController();
/** Something goes on the clipboard: what is still being put together for it would come too late. */
function takeTurn(): AbortSignal {
  turn.abort();
  turn = new AbortController();
  return turn.signal;
}

/** Hears of each copy that doesn't go through here. Returns the uninstall. */
export function watchClipboard(doc: Document): () => void {
  const types = ["copy", "cut", KIT_WRITES];
  // Before whoever answers the event, and may take the turn for it.
  for (const type of types) doc.defaultView!.addEventListener(type, takeTurn, true);
  return () => {
    for (const type of types) doc.defaultView!.removeEventListener(type, takeTurn, true);
  };
}

/**
 * Copies `text`, resolving to whether it actually reached the clipboard. Never rejects, and
 * never reports a write it did not make — the callers show their "copied" feedback on this
 * result. The library's `window.prompt` last resort stays off (its default): a copy that
 * failed shows no check, not an unexpected dialog.
 */
export function writeClipboard(text: string): Promise<boolean> {
  takeTurn();
  return copy(text, { format: "text/plain" });
}

/** Whether this page can start a copy now and give what is copied later. */
export const canCopyLater = (): boolean =>
  typeof ClipboardItem !== "undefined" && navigator.clipboard?.write !== undefined;

/**
 * Copies text that isn't there yet, for a call in the gesture's own task (`canCopyLater`). Null where
 * something else was copied meanwhile, which stays: `read` is told of it and gives up.
 */
export async function writeClipboardLater(
  read: (signal: AbortSignal) => Promise<string>,
): Promise<boolean | null> {
  const signal = takeTurn();
  const text = read(signal).then((text) => {
    signal.throwIfAborted();
    return new Blob([text], { type: "text/plain" });
  });
  try {
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
    return true;
  } catch {
    return signal.aborted ? null : false;
  }
}

/** Whether this page can put a picture on the clipboard: the copy command has no way to. */
export const canCopyImage = canCopyLater;

/**
 * Copies the picture at `src`, resolving to whether it reached the clipboard. It goes as a PNG,
 * the one picture every clipboard takes, and is read inside the item, so the write itself starts
 * in the click's own task.
 */
export function writeClipboardImage(src: string): Promise<boolean> {
  if (!canCopyImage()) return Promise.resolve(false);
  takeTurn();
  return navigator.clipboard.write([new ClipboardItem({ "image/png": pngOf(src) })]).then(
    () => true,
    () => false,
  );
}

async function pngOf(src: string): Promise<Blob> {
  const blob = await (await fetch(src)).blob();
  if (blob.type === "image/png") return blob;
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    return await new Promise((resolve, reject) =>
      canvas.toBlob(
        (png) => (png ? resolve(png) : reject(new Error("not a picture"))),
        "image/png",
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
