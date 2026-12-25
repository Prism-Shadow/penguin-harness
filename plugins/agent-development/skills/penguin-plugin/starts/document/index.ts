import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

export default {
  modules: {
    Workbench: {
      create({ use }) {
        const host = use.host;
        return {
          api: {
            main: {
              async handle(req): Promise<WorkbenchResponse> {
                if (req.path === "/book" && req.method === "GET")
                  return { body: { book: host.getState() } };
                if (req.path === "/book" && req.method === "PUT") {
                  const book = req.body as {
                    products?: unknown;
                    quote?: { lines?: unknown };
                    earlier?: unknown;
                  };
                  if (![book?.products, book?.quote?.lines, book?.earlier].every(Array.isArray))
                    return { status: 400, body: { error: "Send products, quote and earlier." } };
                  await host.setState(book);
                  return { body: {} };
                }
                // Back to the first look, with the example: after a trial, before you hand it over.
                if (req.path === "/book" && req.method === "DELETE") {
                  await host.setState(null);
                  return { body: {} };
                }
                return { status: 404, body: { error: "no such route" } };
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
