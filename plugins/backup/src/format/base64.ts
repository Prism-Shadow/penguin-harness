/**
 * Bytes to base64 in pieces, for the restore's Agent packages (up to the host's 64 MiB package
 * cap) in a browser as in Node: one `String.fromCharCode` over the whole buffer would overflow the
 * argument limit. Each piece is a multiple of three bytes, so the pieces' encodings join.
 */
const PIECE = 3 * 8192;

export function toBase64(bytes: Uint8Array): string {
  const out: string[] = [];
  for (let at = 0; at < bytes.length; at += PIECE) {
    const piece = bytes.subarray(at, at + PIECE);
    let binary = "";
    for (let i = 0; i < piece.length; i += 4096) {
      binary += String.fromCharCode(...piece.subarray(i, i + 4096));
    }
    out.push(btoa(binary));
  }
  return out.join("");
}
