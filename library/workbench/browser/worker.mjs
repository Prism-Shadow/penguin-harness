// One trusted static site per origin. The module worker owns the live tree;
// the App UI keeps using its ordinary relative api/ URLs.
import { respond } from "../src/respond.ts";
import { bootWorkbenchPage, parseWorkbenchPackage, workbenchDefs } from "../src/runtime.ts";

export function serve(pkg, entry, table) {
  const scope = self.registration.scope;
  const api = new URL("api/", scope).href;
  async function open() {
    const pageId = "page-" + crypto.randomUUID();
    const { manifests } = parseWorkbenchPackage(pkg);
    const root = workbenchDefs(manifests, entry, pageId, { requireMain: true });
    const cache = await caches.open(scope);
    const key = new URL("state/" + encodeURIComponent(pkg.name), scope);
    const saved = await cache.match(key);
    let value = saved ? await saved.json() : null;
    return bootWorkbenchPage(
      root,
      manifests,
      table,
      {
        id: pkg.name,
        dir: scope,
        pageId,
        log: console.log,
        isDisposed: () => false,
        state: {
          get: () => structuredClone(value),
          async set(next) {
            await cache.put(key, Response.json(next));
            value = structuredClone(next);
          },
        },
      },
      pkg.version,
    );
  }
  let page;
  async function handle(req) {
    const url = new URL(req.url);
    if (req.headers.get("origin") && req.headers.get("origin") !== url.origin)
      return new Response(null, { status: 403 });
    if (req.body && !req.headers.get("content-type")?.startsWith("application/json"))
      return new Response(null, { status: 415 });
    const current = await (page ??= open());
    const headers = { "x-penguin-page-id": current.pageId };
    try {
      const response = await current.main.handle({
        method: req.method,
        path: "/" + url.pathname.slice(new URL(api).pathname.length),
        query: Object.fromEntries(url.searchParams),
        headers: {},
        body: req.body ? await req.json() : null,
      });
      return respond(response, headers);
    } catch (err) {
      return Response.json({ error: err.message }, { status: 500, headers });
    }
  }
  self.addEventListener("fetch", (event) => {
    const url = event.request.url;
    if (url.startsWith(api)) event.respondWith(handle(event.request));
    // The shared Workbench stylesheet is traditionally requested from the origin root.
    if (url === new URL("/workbench-ui.css", scope).href)
      event.respondWith(fetch(new URL("workbench-ui.css", scope)));
  });
}
