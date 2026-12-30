/**
 * What this process answers when there is no App to answer with: the entry binds the port
 * before `start` has built one, and the seam can find no generation current. Both are 503
 * with the reason. Only the first ends by itself, so only it asks for a retry — and only it
 * has a socket counterpart, since an upgrade never reaches the fetch handler that answers it.
 * A browser opening a page while the server starts gets the reason as a page that reloads itself.
 */
import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer } from "ws";
import { STARTING_BODY, STARTING_STYLE } from "./starting-page.generated.js";

/** RFC 6455's "Try Again Later": what a socket hears where a request hears the starting 503. */
export const TRY_AGAIN_LATER = 1013;

const STARTING = "penguin-server is starting";

export function startingResponse(request?: Request): Response {
  // Other clients read the plain words (library/cli/src/client.ts).
  return request?.method === "GET" && request.headers.get("accept")?.includes("text/html")
    ? unavailable(startingPage(request), true, "text/html")
    : unavailable(STARTING, true);
}

/** Whole in itself, since the Web App can't be served yet; packages/outer-pages draws it. A refresh adds no history entry. */
function startingPage(request: Request): string {
  const { pathname, search } = new URL(request.url);
  // Named, or an address with a #fragment would only jump to it and never ask again. Relative, so
  // that it holds behind a proxy's prefix; of HTML's marks, URL leaves only "&" to escape.
  const address = `./${pathname.split("/").at(-1)}${search}`.replaceAll("&", "&amp;");
  const [lang, title, sentence] = /^zh\b/i.test(request.headers.get("accept-language") ?? "")
    ? ["zh-CN", "正在启动 PenguinHarness…", "页面稍后会自动打开。"]
    : ["en", "Starting PenguinHarness…", "The page opens by itself in a moment."];
  return `<!doctype html>
<html lang="${lang}" data-theme="modern" data-theme-base="modern">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta http-equiv="refresh" content="2;url=${address}">
<title>PenguinHarness</title>
<style>${STARTING_STYLE}</style>
</head>
<body class="style-penguin">${STARTING_BODY.replace("{{heading}}", title).replace("{{wait}}", sentence)}</body>
</html>
`;
}

export function noPlatformResponse(reason: string): Response {
  return unavailable(`penguin-server has no running platform: ${reason}`, false);
}

/**
 * The starting answer for an upgrade: until `serving()` says the App answers, every WebSocket
 * handshake is completed and closed at once with 1013, the socket's own word for "starting".
 * Refused with a status instead, the client could not tell a server that is starting from one
 * without a socket — a browser sees only 1006, and a hub dialling a machine reads any answered
 * refusal as a build with no socket and stops asking for a while. Nothing is read from the
 * platform meanwhile: this is the one listener that acts until the App's own are attached (the
 * entry attaches them once its startup has finished), and from then on it stands aside.
 */
export function answerStartingUpgrades(server: HttpServer, serving: () => boolean): void {
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (serving()) return;
    try {
      wss.handleUpgrade(req, socket, head, (ws) => ws.close(TRY_AGAIN_LATER, STARTING));
    } catch {
      // Nothing a handshake can be completed on: there is nobody to tell, and nothing to keep.
      socket.destroy();
    }
  });
}

function unavailable(text: string, retry: boolean, type = "text/plain"): Response {
  return new Response(text, {
    status: 503,
    headers: {
      ...(retry ? { "retry-after": "1" } : {}),
      "cache-control": "no-store",
      "content-type": `${type}; charset=utf-8`,
    },
  });
}
