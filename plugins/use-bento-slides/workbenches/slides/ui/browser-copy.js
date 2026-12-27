// A deck can contain tens of MB of inline media. Keep the normal Bento file in
// IndexedDB, outside the opaque editor frame, and report success only on commit.
import { formatDeck, parseDeck } from "./sync.js";

function access(key, base, text) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("penguin.bento", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("copies");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const reading = text === undefined;
        const tx = db.transaction("copies", reading ? "readonly" : "readwrite");
        const copies = tx.objectStore("copies");
        // Compare and write in one transaction. Two first saves also share a base: undefined.
        const operation = copies.get(key);
        operation.onsuccess = () => {
          if (!reading && operation.result === base) copies.put(text, key);
        };
        tx.oncomplete = () => resolve(operation.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export function browserCopy(deckUrl) {
  // Resolve against the published directory, not the visitor's query string or slide fragment.
  const key = new URL(deckUrl, document.baseURI).href;
  let base;
  return {
    get active() {
      return base !== undefined;
    },
    async read() {
      try {
        const text = await access(key);
        if (text === undefined) return null;
        const doc = parseDeck(text);
        base = text;
        return doc;
      } catch {
        // Storage can be disabled. The visitor can still open and export the published deck.
        return null;
      }
    },
    async write(doc) {
      const text = formatDeck(doc);
      if ((await access(key, base, text)) !== base) return false;
      base = text;
      return true;
    },
  };
}
