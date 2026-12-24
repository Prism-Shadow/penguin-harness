/**
 * Standalone `PlatformBundle` entry that boots the Onboarding Workbench
 * (`plugins/onboarding/workbenches/onboarding`) via `library/workbench/standalone`
 * and drives `completeRelease` -> `activateInstalledHome` -> `hmr.reload()`.
 */
import { randomBytes } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import type { Hmr } from "@prismshadow/penguin-hmr";
import type { WorkbenchHost } from "@prismshadow/penguin-library-workbench/mechanism";
import { workbenchAsPlatformBundle } from "@prismshadow/penguin-library-workbench/standalone";
import { activateInstalledHome } from "./commit.js";
import {
  ensureVerifiedBlob,
  ONBOARDING_WORKBENCH_DIR,
  readManifestBytes,
  validateRegistryBase,
} from "./download.js";
import { parseManifest } from "./manifest.js";
import { completeRelease } from "./stage.js";

const CONFIG_RESOURCE_ID = "platform.config";
const HMR_CONTROL_RESOURCE_ID = "platform.hmrControl";

interface HostConfig {
  root: string;
  port: number;
}

interface OnboardingSpec {
  manifest: string;
  registry: string;
  installDir: string;
  cacheDir: string;
  binLink?: string;
  journalDir?: string;
  runtimeVersion?: string;
  runtimeIntegrity?: string;
}

function unsupported(name: string): never {
  throw new Error(`Onboarding standalone WorkbenchHost does not provide ${name}`);
}

export const hotPlatform = workbenchAsPlatformBundle({
  id: "onboarding",
  async setup(resources) {
    const config = resources.claim<HostConfig>(CONFIG_RESOURCE_ID);
    const hmr = resources.claim<Hmr<never>>(HMR_CONTROL_RESOURCE_ID);
    if (!config || !hmr) {
      throw new Error("Onboarding workbench requires Host config and HMR control resources.");
    }

    const specPath = path.join(config.root, "hmr", "store", "onboarding.json");
    const spec = JSON.parse(await fsp.readFile(specPath, "utf8")) as OnboardingSpec;
    const registry = validateRegistryBase(spec.registry);
    const release = parseManifest(await readManifestBytes(spec.manifest), {
      expectedTarget: `${process.platform}-${process.arch}`,
    });
    if (
      spec.runtimeVersion &&
      spec.runtimeIntegrity &&
      (release.runtime.version !== spec.runtimeVersion ||
        release.runtime.integrity !== spec.runtimeIntegrity)
    ) {
      throw new Error("manifest runtime does not match bootstrap runtime pin");
    }

    const token = randomBytes(32).toString("base64url");
    const authority = `localhost:${config.port}`;
    const status = {
      phase: "installing" as "installing" | "error" | "booting",
      fetched: 2,
      total: release.nonRuntime.length + 1,
      name: "",
    };

    const abort = new AbortController();
    let retryResolve: (() => void) | null = null;
    const waitForRetry = () =>
      new Promise<void>((resolve, reject) => {
        if (abort.signal.aborted) return reject(new Error("Onboarding interrupted."));
        const onAbort = () => {
          retryResolve = null;
          reject(new Error("Onboarding interrupted."));
        };
        abort.signal.addEventListener("abort", onAbort, { once: true });
        retryResolve = () => {
          abort.signal.removeEventListener("abort", onAbort);
          retryResolve = null;
          resolve();
        };
      });

    console.log(`Onboarding: http://${authority}/#token=${token}`);

    void (async () => {
      try {
        await completeRelease(spec.installDir, release, registry, spec.cacheDir, {
          async fetchItem(item, fetchedSoFar) {
            abort.signal.throwIfAborted();
            status.name = item.name;
            status.fetched = fetchedSoFar;
            for (;;) {
              try {
                return await ensureVerifiedBlob(item, registry, spec.cacheDir, abort.signal);
              } catch (error) {
                if (abort.signal.aborted) throw error;
                console.error(`Download failed: ${item.name}. Retry from Onboarding.`);
                status.phase = "error";
                await waitForRetry();
              }
            }
          },
        });
        status.phase = "booting";
        status.fetched = status.total;
        status.name = "";
        await activateInstalledHome({
          installDir: spec.installDir,
          home: config.root,
          journalDir: spec.journalDir,
          binLink: spec.binLink,
        });
        await fsp.rm(specPath, { force: true }).catch(() => {});
        console.log(`PenguinHarness ${release.version} installed to ${spec.installDir}`);
        await hmr.reload();
      } catch (err) {
        if (!abort.signal.aborted) {
          console.error(`Onboarding failed: ${err instanceof Error ? err.message : String(err)}`);
          status.phase = "error";
        }
      }
    })();

    const host: WorkbenchHost = {
      pageId: "onboarding",
      listAgents: () => [],
      createSession: () => unsupported("createSession"),
      run: () => unsupported("run"),
      sessionStatus: () => unsupported("sessionStatus"),
      sessionTitle: () => null,
      sessionResult: () => unsupported("sessionResult"),
      subscribe: () => () => {},
      dataPaths: () => unsupported("dataPaths"),
      socketPath: () => unsupported("socketPath"),
      getState: () => ({ ...status }),
      async setState(next: unknown) {
        const action = (next as { action?: unknown } | null)?.action;
        if (action === "retry" && status.phase === "error" && retryResolve !== null) {
          status.phase = "installing";
          retryResolve();
        }
      },
      log(message: string) {
        console.log(`[onboarding] ${message}`);
      },
    };

    return {
      workbenchDir: path.join(spec.installDir, ONBOARDING_WORKBENCH_DIR),
      host,
      guardApi(request: Request) {
        if (request.headers.get("host") !== authority) return new Response(null, { status: 403 });
        const origin = request.headers.get("origin");
        if (origin && origin !== `http://${authority}`) return new Response(null, { status: 403 });
        if (request.headers.get("x-penguin-bootstrap-token") !== token) {
          return new Response(null, { status: 401 });
        }
        return null;
      },
      onDispose() {
        abort.abort();
      },
    };
  },
});
