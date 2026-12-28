import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

type Visit = { day: string; door: string; amount: number };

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
                if (req.path === "/visits" && req.method === "GET")
                  return {
                    body: { visits: (host.getState() as { visits: Visit[] } | null)?.visits ?? [] },
                  };
                if (req.path === "/visits" && req.method === "PUT") {
                  const visits = (req.body as { visits?: Visit[] } | null)?.visits;
                  if (!Array.isArray(visits))
                    return { status: 400, body: { error: "Send a list of visits." } };
                  await host.setState({ visits });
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
