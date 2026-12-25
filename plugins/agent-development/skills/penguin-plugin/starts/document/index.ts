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
                if (req.path === "/quote" && req.method === "GET")
                  return { body: { quote: host.getState() } };
                if (req.path === "/quote" && req.method === "PUT") {
                  const quote = req.body as { lines?: unknown } | null;
                  if (!Array.isArray(quote?.lines))
                    return { status: 400, body: { error: "The quote has no lines." } };
                  await host.setState(quote);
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
