import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

type Sale = { day: string; product: string; amount: number };

export default {
  modules: {
    Workbench: {
      create({ use }) {
        const host = use.host;
        return {
          api: {
            main: {
              async handle(req): Promise<WorkbenchResponse> {
                // Replace this with where your figures come from: a file, an API, the Agent.
                if (req.path === "/sales" && req.method === "GET")
                  return {
                    body: { sales: (host.getState() as { sales: Sale[] } | null)?.sales ?? [] },
                  };
                if (req.path === "/sales" && req.method === "PUT") {
                  const sales = (req.body as { sales?: Sale[] } | null)?.sales;
                  if (!Array.isArray(sales))
                    return { status: 400, body: { error: "Send a list of sales." } };
                  await host.setState({ sales });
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
