import type {
  WorkbenchPackage,
  WorkbenchRequest,
  WorkbenchResponse,
} from "@prismshadow/penguin-server/plugin";

/** Standard Workbench backend: exposes progress and retry over the host's state document. */
export default {
  modules: {
    Workbench: {
      create({ use }) {
        const host = use.host;
        return {
          api: {
            main: {
              async handle(req: WorkbenchRequest): Promise<WorkbenchResponse> {
                if (req.method === "GET" && req.path === "/status") {
                  return {
                    status: 200,
                    headers: { "cache-control": "no-store" },
                    body: host.getState() ?? {
                      phase: "installing",
                      fetched: 0,
                      total: 0,
                      name: "",
                      registry: "",
                      homePath: "",
                    },
                  };
                }
                if (req.method === "POST" && req.path === "/retry") {
                  const state = host.getState() as { phase?: string } | null;
                  if (state?.phase !== "error") {
                    return { status: 409, body: { error: "not_in_error_state" } };
                  }
                  try {
                    await host.setState({ action: "retry" });
                  } catch (err) {
                    if (
                      typeof err === "object" &&
                      err !== null &&
                      "code" in err &&
                      (err as { code?: unknown }).code === "retry_unavailable"
                    ) {
                      return { status: 409, body: { error: "retry_unavailable" } };
                    }
                    throw err;
                  }
                  return { status: 202, body: { ok: true } };
                }
                return { status: 404, body: { error: "not_found" } };
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
