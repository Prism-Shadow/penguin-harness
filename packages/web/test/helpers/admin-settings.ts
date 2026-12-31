/**
 * A server behind the package's fetch fake ({@link stubFetch}) for the suites of Settings:
 * the signed-in admin (`/api/me`) and the server-global settings (`/api/admin/settings`), which
 * a PUT merges into and echoes, the way the real route does. A test can refuse the next PUT
 * with {@link AdminSettingsServer.refuseNext}, or keep writes in flight with
 * {@link AdminSettingsServer.hold}.
 */
import type {
  MeResponse,
  ProxyProbeDto,
  ProxyProbeTargetDto,
  ServerSettings,
} from "@prismshadow/penguin-server/api";
import { apiError, json, stubFetch, type FakeFetch, type FetchRequest } from "./fetch";
import { adminGetSettings } from "../../src/api/endpoints";

export const ADMIN_ME: MeResponse = {
  user: {
    userId: "admin",
    isAdmin: true,
    passwordIsInitial: false,
    createdAt: "2026-01-01T00:00:00Z",
  },
  previewIsolated: true,
  sessionVia: "password",
  uploadLimits: {
    attachmentMaxMb: 100,
    attachmentTotalMb: 120,
    attachmentMaxCount: 10,
    imageMaxMb: 5,
    imageMaxCount: 20,
    attachmentLimitMinMb: 1,
    attachmentLimitMaxMb: 1024,
  },
  companyMode: true,
};

export const STORED_SETTINGS: ServerSettings = {
  proxyForApp: true,
  proxyForAgent: false,
  proxyUrl: "http://proxy.local:8080",
  attachmentMaxMb: 100,
  attachmentTotalMb: 120,
  terminalMaxOpen: 12,
  browserMaxOpen: 20,
  companyMode: true,
  browserExtensionsEnabled: true,
  agentApiEnabled: true,
};

/** What a page hands to its cards: the settings, asked for (server-settings.tsx). */
export const readSettings = () => adminGetSettings().then(({ settings }) => settings);

export interface AdminSettingsServer {
  fetch: FakeFetch;
  /** What the server holds now. */
  stored(): ServerSettings;
  /** The bodies of every settings PUT, oldest first. */
  puts(): unknown[];
  /** The next settings PUT answers this error instead of storing. */
  refuseNext(status: number, code: string): void;
  /** Writes wait until {@link AdminSettingsServer.release} is called (a save in flight). */
  hold(): void;
  release(): void;
}

export function adminSettingsServer(
  initial: ServerSettings = STORED_SETTINGS,
  /** The proxy's test: whom it asks, and what each of them answers. Without it there is nobody. */
  probe: {
    targets: readonly ProxyProbeTargetDto[];
    answer: (provider: string) => ProxyProbeDto | Promise<ProxyProbeDto>;
  } | null = null,
): AdminSettingsServer {
  let settings = { ...initial };
  let refusal: { status: number; code: string } | null = null;
  let held: Array<() => void> | null = null;
  const answer = (request: FetchRequest): Response | Promise<Response> => {
    if (request.path === "/api/me") return json(ADMIN_ME);
    if (request.path === "/api/admin/settings/proxy-probe") {
      return json({ targets: probe?.targets ?? [] });
    }
    const probed = /^\/api\/admin\/settings\/proxy-probe\/(.+)$/.exec(request.path)?.[1];
    if (probed !== undefined && probe !== null) {
      return Promise.resolve(probe.answer(probed)).then((result) => json({ probe: result }));
    }
    if (request.path === "/api/admin/settings" && request.method === "GET") {
      return json({ settings });
    }
    if (request.path === "/api/admin/settings" && request.method === "PUT") {
      if (refusal !== null) {
        const { status, code } = refusal;
        refusal = null;
        return apiError(status, code);
      }
      const body = request.body as Partial<ServerSettings>;
      settings = {
        ...settings,
        ...body,
        // The server stores an address in its canonical form.
        ...(typeof body.proxyUrl === "string"
          ? {
              proxyUrl:
                body.proxyUrl.trim() === ""
                  ? null
                  : /^[a-z0-9]+:\/\//.test(body.proxyUrl.trim())
                    ? body.proxyUrl.trim()
                    : `http://${body.proxyUrl.trim()}`,
            }
          : {}),
      };
      return json({ settings });
    }
    return apiError(404, "not_found");
  };
  const fetch = stubFetch(async (request) => {
    if (held !== null && request.method !== "GET") {
      await new Promise<void>((resolve) => held!.push(resolve));
    }
    return answer(request);
  });
  return {
    fetch,
    stored: () => settings,
    puts: () =>
      fetch.requests
        .filter((r) => r.path === "/api/admin/settings" && r.method === "PUT")
        .map((r) => r.body),
    refuseNext: (status, code) => {
      refusal = { status, code };
    },
    hold: () => {
      held = [];
    },
    release: () => {
      const waiting = held ?? [];
      held = null;
      for (const resume of waiting) resume();
    },
  };
}
