/**
 * `penguin update`'s pure pieces: install-kind detection over the three real layouts, package-
 * manager identification for global installs, version normalisation/comparison, the installer
 * argv/env built for each combination of install dir and bundled runtime, and the decision the
 * command makes before it touches anything (planUpdate) plus its confirmation gate.
 *
 * No real network and no filesystem mutation — every I/O helper takes its inputs as arguments.
 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { parseManifest } from "@prismshadow/penguin-library-bootstrap/manifest";
import {
  applyManifestUpdate,
  buildInstallerInvocation,
  compareVersions,
  confirmationMode,
  configuredInstallerCandidate,
  detectInstall,
  detectPackageManager,
  downloadInstaller,
  formatManifestPreflight,
  globalInstallCommand,
  installerCandidates,
  installerUrl,
  normalizeVersion,
  normalizeHttpsBaseUrl,
  parseDownloadSource,
  parseOssLatestManifest,
  payloadSourceEnv,
  planUpdate,
  readResidentStamp,
  registerUpdateCommand,
  resolveRelease,
} from "../src/commands/update.js";
import { getMessages } from "../src/messages/index.js";

// POSIX-only: the fixtures are POSIX install layouts and detectInstall normalizes through
// path.* (backslashes on Windows) — where in-place `penguin update` is refused anyway
// (the documented Windows upgrade path is re-running install.ps1).
describe.skipIf(process.platform === "win32")(
  "detectInstall (how this CLI was installed, from its own real path)",
  () => {
    it("tarball: <installDir>/lib/dist/index.js, the layout install.sh unpacks", () => {
      expect(detectInstall("/home/me/.penguin/lib/dist/index.js")).toEqual({
        kind: "tarball",
        installDir: "/home/me/.penguin",
      });
    });

    it("tarball: a non-default PENGUIN_INSTALL_DIR is read off the path, not the environment", () => {
      expect(detectInstall("/opt/tools/penguin/lib/dist/index.js")).toEqual({
        kind: "tarball",
        installDir: "/opt/tools/penguin",
      });
    });

    it("npm global: npm's own prefix layout", () => {
      expect(
        detectInstall("/usr/local/lib/node_modules/@prismshadow/penguin-cli/dist/index.js"),
      ).toEqual({ kind: "npm", globalRoot: "/usr/local/lib/node_modules" });
    });

    it("npm global: pnpm's global store, through the .pnpm virtual dir", () => {
      const p =
        "/home/me/.local/share/pnpm/global/5/node_modules/.pnpm/@prismshadow+penguin-cli@0.1.1/node_modules/@prismshadow/penguin-cli/dist/index.js";
      const info = detectInstall(p);
      expect(info.kind).toBe("npm");
      expect(info.globalRoot).toContain(".pnpm");
    });

    it("source checkout: the built dist inside the monorepo", () => {
      expect(detectInstall("/home/me/code/penguin-harness/packages/cli/dist/index.js")).toEqual({
        kind: "source",
      });
    });

    it("source checkout: tsx running src directly", () => {
      expect(detectInstall("/home/me/code/penguin-harness/packages/cli/src/index.ts")).toEqual({
        kind: "source",
      });
    });

    it("a checkout wins over the tarball shape, so a repo under a lib/ dir is never mistaken for an install", () => {
      expect(detectInstall("/srv/lib/penguin-harness/packages/cli/dist/index.js")).toEqual({
        kind: "source",
      });
    });

    it("anything else is unknown rather than guessed", () => {
      expect(detectInstall("/random/place/index.js").kind).toBe("unknown");
      expect(detectInstall("/home/me/.penguin/bin/penguin").kind).toBe("unknown");
    });
  },
);

describe("detectPackageManager (which manager owns a global node_modules root)", () => {
  it("pnpm: the global store or the .pnpm virtual dir", () => {
    expect(detectPackageManager("/home/me/.local/share/pnpm/global/5/node_modules")).toBe("pnpm");
    expect(
      detectPackageManager("/home/me/.local/share/pnpm/global/5/node_modules/.pnpm/x/node_modules"),
    ).toBe("pnpm");
  });
  it("npm: the usual prefixes", () => {
    expect(detectPackageManager("/usr/local/lib/node_modules")).toBe("npm");
    expect(detectPackageManager("/home/me/.npm-global/lib/node_modules")).toBe("npm");
  });
  it("yarn and bun", () => {
    expect(detectPackageManager("/home/me/.config/yarn/global/node_modules")).toBe("yarn");
    expect(detectPackageManager("/home/me/.bun/install/global/node_modules")).toBe("bun");
  });
  it("returns null when unrecognizable, so the caller prints a command instead of guessing", () => {
    expect(detectPackageManager("/weird/place")).toBeNull();
    expect(detectPackageManager("")).toBeNull();
  });
});

describe("globalInstallCommand", () => {
  it("uses each manager's own global-install spelling", () => {
    expect(globalInstallCommand("pnpm", "0.1.2")).toEqual({
      command: "pnpm",
      args: ["add", "-g", "@prismshadow/penguin-cli@0.1.2"],
    });
    expect(globalInstallCommand("npm", "0.1.2")).toEqual({
      command: "npm",
      args: ["install", "-g", "@prismshadow/penguin-cli@0.1.2"],
    });
    expect(globalInstallCommand("yarn", "0.1.2")).toEqual({
      command: "yarn",
      args: ["global", "add", "@prismshadow/penguin-cli@0.1.2"],
    });
    expect(globalInstallCommand("bun", "0.1.2")).toEqual({
      command: "bun",
      args: ["add", "-g", "@prismshadow/penguin-cli@0.1.2"],
    });
  });
});

describe("normalizeVersion / compareVersions", () => {
  it("accepts both v-prefixed and bare tags", () => {
    expect(normalizeVersion("v0.1.2")).toBe("0.1.2");
    expect(normalizeVersion("0.1.2")).toBe("0.1.2");
    expect(normalizeVersion("  V0.1.2 ")).toBe("0.1.2");
  });
  it("equal versions compare equal regardless of the v prefix", () => {
    expect(compareVersions("v0.1.1", "0.1.1")).toBe(0);
  });
  it("orders newer above older, including across component widths", () => {
    expect(compareVersions("0.1.2", "0.1.1")).toBe(1);
    expect(compareVersions("0.1.1", "0.1.2")).toBe(-1);
    expect(compareVersions("0.2.0", "0.1.9")).toBe(1);
    expect(compareVersions("1.0.0", "0.99.99")).toBe(1);
    expect(compareVersions("0.1.10", "0.1.9")).toBe(1);
  });
  it("treats a missing component as 0", () => {
    expect(compareVersions("1", "1.0.0")).toBe(0);
    expect(compareVersions("1.1", "1.0.9")).toBe(1);
  });
  it("a malformed tag can never look like an available upgrade", () => {
    expect(compareVersions("not-a-version", "0.1.1")).toBe(-1);
    expect(compareVersions("", "0.1.1")).toBe(-1);
  });
  it("reads each component as far as it is numeric, which is what the docblock promises", () => {
    // parseInt semantics, pinned so the comment and the behaviour cannot drift apart again:
    // leading digits win, and a component with none counts as 0.
    expect(compareVersions("0.1.2abc", "0.1.2")).toBe(0);
    expect(compareVersions("0.1.x", "0.1.0")).toBe(0);
    expect(compareVersions("0.1.x", "0.1.1")).toBe(-1);
  });
  it("suffixes are invisible, so a pre-release compares equal to its release", () => {
    // Documented limitation rather than a bug: this project publishes plain vX.Y.Z tags only.
    expect(compareVersions("0.1.2-rc1", "0.1.2")).toBe(0);
    expect(compareVersions("0.1.2-rc1", "0.1.1")).toBe(1);
  });
});

describe("installerUrl", () => {
  it("resolves the latest release when no version is pinned", () => {
    expect(installerUrl()).toBe(
      "https://github.com/Prism-Shadow/penguin-harness/releases/latest/download/install.sh",
    );
  });
  it("pins a tag, normalising the v prefix", () => {
    const expected =
      "https://github.com/Prism-Shadow/penguin-harness/releases/download/v0.1.2/install.sh";
    expect(installerUrl("0.1.2")).toBe(expected);
    expect(installerUrl("v0.1.2")).toBe(expected);
  });
});

describe("release source selection", () => {
  const ossOrigin = "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com";
  const githubApi = "https://api.github.com/repos/Prism-Shadow/penguin-harness/releases/latest";
  const manifest = {
    schemaVersion: 1,
    tag: "v0.2.1",
    version: "0.2.1",
    releaseBaseUrl: `${ossOrigin}/releases/v0.2.1`,
  };
  const t = getMessages("en");

  it("accepts the same auto/oss/github environment contract as the installers", () => {
    expect(parseDownloadSource(undefined)).toBe("auto");
    expect(parseDownloadSource("auto")).toBe("auto");
    expect(parseDownloadSource("oss")).toBe("oss");
    expect(parseDownloadSource("github")).toBe("github");
    expect(parseDownloadSource("OSS")).toBeNull();
    expect(parseDownloadSource("mirror")).toBeNull();
  });

  it("accepts only absolute HTTPS mirror bases and removes trailing slashes", () => {
    expect(normalizeHttpsBaseUrl("https://mirror.example/releases/v0.2.1/")).toBe(
      "https://mirror.example/releases/v0.2.1",
    );
    expect(normalizeHttpsBaseUrl("http://mirror.example/releases/v0.2.1")).toBeNull();
    expect(normalizeHttpsBaseUrl("/releases/v0.2.1")).toBeNull();
    expect(normalizeHttpsBaseUrl(undefined)).toBeNull();
  });

  it("an explicit mirror is one strict installer candidate with its configured fallback", () => {
    expect(
      configuredInstallerCandidate(
        "https://mirror.example/releases/v0.2.1",
        "https://backup.example/releases/v0.2.1",
      ),
    ).toEqual({
      source: "configured",
      baseUrl: "https://mirror.example/releases/v0.2.1",
      url: "https://mirror.example/releases/v0.2.1/install.sh",
      fallbackBaseUrl: "https://backup.example/releases/v0.2.1",
    });
  });

  it("validates latest.json's schema, tag, and fixed OSS release base", () => {
    expect(parseOssLatestManifest(manifest)).toEqual({
      version: "0.2.1",
      tag: "v0.2.1",
      discoveredFrom: "oss",
    });
    expect(parseOssLatestManifest({ ...manifest, schemaVersion: 2 })).toBeNull();
    expect(parseOssLatestManifest({ ...manifest, tag: "../bad" })).toBeNull();
    expect(
      parseOssLatestManifest({ ...manifest, releaseBaseUrl: "https://example.com/v0.2.1" }),
    ).toBeNull();
  });

  it("auto discovers latest through OSS without touching GitHub when metadata is valid", async () => {
    const calls: string[] = [];
    const fetcher = async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify(manifest), { status: 200 });
    };
    await expect(resolveRelease("auto", undefined, t, fetcher)).resolves.toMatchObject({
      tag: "v0.2.1",
      discoveredFrom: "oss",
    });
    expect(calls).toEqual([`${ossOrigin}/latest.json`]);
  });

  it("auto falls back to GitHub discovery when OSS metadata is unavailable", async () => {
    const calls: string[] = [];
    const fetcher = async (url: string) => {
      calls.push(url);
      if (url === `${ossOrigin}/latest.json`) return new Response("unavailable", { status: 503 });
      return new Response(JSON.stringify({ tag_name: "v0.2.2" }), { status: 200 });
    };
    await expect(resolveRelease("auto", undefined, t, fetcher)).resolves.toEqual({
      version: "0.2.2",
      tag: "v0.2.2",
      discoveredFrom: "github",
    });
    expect(calls).toEqual([`${ossOrigin}/latest.json`, githubApi]);
  });

  it("forced oss is strict, while forced github skips OSS", async () => {
    const ossCalls: string[] = [];
    const unavailable = async (url: string) => {
      ossCalls.push(url);
      return new Response("unavailable", { status: 503 });
    };
    await expect(resolveRelease("oss", undefined, t, unavailable)).rejects.toThrow(
      t.update.ossUnavailable(),
    );
    expect(ossCalls).toEqual([`${ossOrigin}/latest.json`]);

    const githubCalls: string[] = [];
    const github = async (url: string) => {
      githubCalls.push(url);
      return new Response(JSON.stringify({ tag_name: "v0.2.2" }), { status: 200 });
    };
    await expect(resolveRelease("github", undefined, t, github)).resolves.toMatchObject({
      tag: "v0.2.2",
      discoveredFrom: "github",
    });
    expect(githubCalls).toEqual([githubApi]);
  });

  it("a requested release skips discovery and produces same-tag source candidates", async () => {
    let fetched = false;
    const shouldNotFetch = async () => {
      fetched = true;
      throw new Error("unexpected fetch");
    };
    const release = await resolveRelease("auto", "0.2.0", t, shouldNotFetch);
    expect(fetched).toBe(false);
    expect(installerCandidates("auto", release)).toEqual([
      {
        source: "oss",
        baseUrl: `${ossOrigin}/releases/v0.2.0`,
        url: `${ossOrigin}/releases/v0.2.0/install.sh`,
      },
      {
        source: "github",
        baseUrl: "https://github.com/Prism-Shadow/penguin-harness/releases/download/v0.2.0",
        url: "https://github.com/Prism-Shadow/penguin-harness/releases/download/v0.2.0/install.sh",
      },
    ]);
  });

  it("auto stays on GitHub when OSS latest discovery failed", () => {
    const release = {
      version: "0.2.2",
      tag: "v0.2.2",
      discoveredFrom: "github" as const,
    };
    expect(installerCandidates("auto", release).map((candidate) => candidate.source)).toEqual([
      "github",
    ]);
    expect(installerCandidates("github", release).map((candidate) => candidate.source)).toEqual([
      "github",
    ]);
    expect(installerCandidates("oss", release).map((candidate) => candidate.source)).toEqual([
      "oss",
    ]);
  });

  it("installer transport failure falls back to the matching GitHub tag", async () => {
    const release = parseOssLatestManifest(manifest);
    expect(release).not.toBeNull();
    const candidates = installerCandidates("auto", release!);
    const calls: string[] = [];
    const fetcher = async (url: string) => {
      calls.push(url);
      return url.includes("aliyuncs.com")
        ? new Response("unavailable", { status: 503 })
        : new Response("#!/bin/sh\n", { status: 200 });
    };
    const downloaded = await downloadInstaller(candidates, fetcher);
    expect(downloaded?.candidate.source).toBe("github");
    expect(downloaded?.script).toBe("#!/bin/sh\n");
    expect(calls).toEqual(candidates.map((candidate) => candidate.url));
  });
});

describe("buildInstallerInvocation (preserves the shape of the install being upgraded)", () => {
  const base = {
    scriptPath: "/tmp/penguin-install-1.sh",
    defaultInstallDir: "/home/me/.penguin",
  };

  it("default dir + bundled runtime: no flags, no env", () => {
    expect(
      buildInstallerInvocation({
        ...base,
        installDir: "/home/me/.penguin",
        hasBundledNode: true,
      }),
    ).toEqual({ args: ["/tmp/penguin-install-1.sh"], env: {} });
  });

  it("no bundled node/ means the universal package: pass --universal so the runtime is not silently added", () => {
    expect(
      buildInstallerInvocation({
        ...base,
        installDir: "/home/me/.penguin",
        hasBundledNode: false,
      }),
    ).toEqual({ args: ["/tmp/penguin-install-1.sh", "--universal"], env: {} });
  });

  it("a non-default install dir is passed through, or the upgrade would relocate the install", () => {
    expect(
      buildInstallerInvocation({
        ...base,
        installDir: "/opt/penguin",
        hasBundledNode: true,
      }),
    ).toEqual({
      args: ["/tmp/penguin-install-1.sh"],
      env: { PENGUIN_INSTALL_DIR: "/opt/penguin" },
    });
  });

  it("a pinned version becomes PENGUIN_VERSION, always v-prefixed for the release tag", () => {
    expect(
      buildInstallerInvocation({
        ...base,
        installDir: "/home/me/.penguin",
        hasBundledNode: true,
        version: "0.1.2",
      }).env,
    ).toEqual({ PENGUIN_VERSION: "v0.1.2" });
    expect(
      buildInstallerInvocation({
        ...base,
        installDir: "/home/me/.penguin",
        hasBundledNode: true,
        version: "v0.1.2",
      }).env,
    ).toEqual({ PENGUIN_VERSION: "v0.1.2" });
  });

  it("all three at once: custom dir, universal package, pinned version", () => {
    expect(
      buildInstallerInvocation({
        ...base,
        installDir: "/opt/penguin",
        hasBundledNode: false,
        version: "v0.2.0",
      }),
    ).toEqual({
      args: ["/tmp/penguin-install-1.sh", "--universal"],
      env: { PENGUIN_INSTALL_DIR: "/opt/penguin", PENGUIN_VERSION: "v0.2.0" },
    });
  });

  it("passes an explicit mirror and same-version fallback through to the child installer", () => {
    expect(
      buildInstallerInvocation({
        ...base,
        installDir: "/home/me/.penguin",
        hasBundledNode: true,
        version: "0.2.0",
        downloadBaseUrl:
          "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.2.0",
        downloadFallbackBaseUrl:
          "https://github.com/Prism-Shadow/penguin-harness/releases/download/v0.2.0",
      }).env,
    ).toEqual({
      PENGUIN_VERSION: "v0.2.0",
      PENGUIN_DOWNLOAD_BASE_URL:
        "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.2.0",
      PENGUIN_DOWNLOAD_FALLBACK_BASE_URL:
        "https://github.com/Prism-Shadow/penguin-harness/releases/download/v0.2.0",
    });
  });

  it("explicitly clears inherited payload source locks for delegated auto selection", () => {
    expect(
      buildInstallerInvocation({
        ...base,
        installDir: "/home/me/.penguin",
        hasBundledNode: true,
        version: "0.2.0",
        downloadBaseUrl: "",
        downloadFallbackBaseUrl: "",
      }).env,
    ).toEqual({
      PENGUIN_VERSION: "v0.2.0",
      PENGUIN_DOWNLOAD_BASE_URL: "",
      PENGUIN_DOWNLOAD_FALLBACK_BASE_URL: "",
    });
  });

  it("keeps explicit mirrors strict but delegates non-explicit payload source selection", () => {
    const candidate = {
      source: "oss" as const,
      baseUrl: "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.2.0",
      url: "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.2.0/install.sh",
      fallbackBaseUrl: "https://github.com/Prism-Shadow/penguin-harness/releases/download/v0.2.0",
    };
    expect(payloadSourceEnv(candidate, true)).toEqual({
      downloadBaseUrl:
        "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.2.0",
      downloadFallbackBaseUrl:
        "https://github.com/Prism-Shadow/penguin-harness/releases/download/v0.2.0",
    });
    expect(payloadSourceEnv(candidate, false)).toEqual({
      downloadBaseUrl: "",
      downloadFallbackBaseUrl: "",
    });
  });

  it("localizes the source list and connector in installer download failures", () => {
    expect(getMessages("en").update.installerFetchFailed(["oss", "github"])).toBe(
      "Could not download the installer from the OSS mirror or GitHub. Check your network and retry.",
    );
    expect(getMessages("zh").update.installerFetchFailed(["oss"])).toBe(
      "无法从 OSS 镜像下载安装脚本。请检查网络后重试。",
    );
    expect(getMessages("zh").update.installerFetchFailed(["github"])).toBe(
      "无法从 GitHub 下载安装脚本。请检查网络后重试。",
    );
    expect(getMessages("zh").update.installerFetchFailed(["oss", "github"])).toBe(
      "无法从 OSS 镜像或 GitHub 下载安装脚本。请检查网络后重试。",
    );
    expect(getMessages("zh").update.installerFetchFailed(["configured"])).toBe(
      "无法从配置的镜像下载安装脚本。请检查网络后重试。",
    );
  });
});

describe("planUpdate (what the command decides before it touches anything)", () => {
  const base = {
    current: "0.1.1",
    target: "0.1.2",
    modulePath: "/home/me/.penguin/lib/dist/index.js",
    platform: "linux",
    defaultInstallDir: "/home/me/.penguin",
  };
  const tarball = { kind: "tarball", installDir: "/home/me/.penguin" } as const;
  const npmGlobal = { kind: "npm", globalRoot: "/usr/local/lib/node_modules" } as const;

  it("--check reports the comparison and never upgrades, even when one is available", () => {
    expect(planUpdate({ ...base, check: true, install: tarball })).toEqual({
      action: "report",
      current: "0.1.1",
      target: "0.1.2",
      comparison: 1,
    });
  });

  it("--check reports a downgrade and an up-to-date install without upgrading either", () => {
    expect(planUpdate({ ...base, target: "0.1.0", check: true, install: tarball })).toMatchObject({
      action: "report",
      comparison: -1,
    });
    expect(planUpdate({ ...base, target: "0.1.1", check: true, install: tarball })).toMatchObject({
      action: "report",
      comparison: 0,
    });
  });

  it("--check reports even from a source checkout, where an upgrade would be refused", () => {
    // Reporting changes nothing, so the layout must not gate it.
    expect(planUpdate({ ...base, check: true, install: { kind: "source" } }).action).toBe("report");
  });

  it("an install already on the target exits without touching anything", () => {
    expect(planUpdate({ ...base, target: "0.1.1", install: tarball })).toEqual({
      action: "up-to-date",
      current: "0.1.1",
    });
    // Decided before the layout matters: even an unknown install is simply up to date.
    expect(planUpdate({ ...base, target: "v0.1.1", install: { kind: "unknown" } }).action).toBe(
      "up-to-date",
    );
  });

  it("a source checkout is refused, because overwriting a working tree destroys work", () => {
    expect(planUpdate({ ...base, install: { kind: "source" } })).toEqual({
      action: "refuse",
      reason: "source",
    });
  });

  it("an unrecognised layout is refused and names the path it was running from", () => {
    expect(
      planUpdate({ ...base, modulePath: "/random/place/index.js", install: { kind: "unknown" } }),
    ).toEqual({
      action: "refuse",
      reason: "unknown-install",
      modulePath: "/random/place/index.js",
    });
  });

  it("a global install upgrades through its own manager", () => {
    expect(planUpdate({ ...base, install: npmGlobal })).toEqual({
      action: "npm",
      manager: "npm",
      command: "npm",
      args: ["install", "-g", "@prismshadow/penguin-cli@0.1.2"],
    });
  });

  it("a global install with an unidentifiable manager is refused rather than guessed", () => {
    expect(planUpdate({ ...base, install: { kind: "npm", globalRoot: "/weird/place" } })).toEqual({
      action: "refuse",
      reason: "unknown-manager",
      globalRoot: "/weird/place",
      target: "0.1.2",
    });
  });

  it("a tarball install re-runs the installer at the dir it was detected in", () => {
    expect(planUpdate({ ...base, install: tarball })).toEqual({
      action: "tarball",
      installDir: "/home/me/.penguin",
    });
    expect(
      planUpdate({ ...base, install: { kind: "tarball", installDir: "/opt/penguin" } }),
    ).toEqual({ action: "tarball", installDir: "/opt/penguin" });
    // No installDir on the info (shouldn't happen, but the fallback is the default install dir).
    expect(planUpdate({ ...base, install: { kind: "tarball" } })).toEqual({
      action: "tarball",
      installDir: "/home/me/.penguin",
    });
  });

  it("Windows is refused on the tarball path: the installer is a POSIX shell script", () => {
    expect(planUpdate({ ...base, platform: "win32", install: tarball })).toEqual({
      action: "refuse",
      reason: "windows-installer",
    });
  });

  it("Windows is refused on the npm path too, handing over the exact command to run", () => {
    // spawn() cannot run a .cmd shim without a shell, so this must not reach the spawn and
    // fail with a generic message.
    expect(planUpdate({ ...base, platform: "win32", install: npmGlobal })).toEqual({
      action: "refuse",
      reason: "windows-global",
      command: "npm install -g @prismshadow/penguin-cli@0.1.2",
    });
  });

  it.each(["en", "zh"] as const)(
    "%s: a refusal names what the user acts on: the path, the global root, the command to run",
    (lang) => {
      const t = getMessages(lang);
      expect(t.update.unknownInstall("/random/place/index.js")).toContain("/random/place/index.js");
      expect(t.update.npmUnknownManager("/weird/place", "0.1.2")).toContain("/weird/place");
      // The Windows global-install message is only useful if it carries the command verbatim.
      expect(t.update.windowsGlobalInstall("pnpm add -g pkg@1")).toContain("pnpm add -g pkg@1");
    },
  );
});

describe("confirmationMode (the gate in front of every upgrade)", () => {
  it("--yes proceeds without a prompt, interactive or not", () => {
    expect(confirmationMode(true, true)).toBe("proceed");
    expect(confirmationMode(true, false)).toBe("proceed");
  });
  it("a non-TTY without --yes demands --yes instead of hanging on a prompt nobody can answer", () => {
    expect(confirmationMode(undefined, false)).toBe("needs-yes");
    expect(confirmationMode(false, false)).toBe("needs-yes");
    expect(getMessages("en").update.needsYes()).toContain("--yes");
    expect(getMessages("zh").update.needsYes()).toContain("--yes");
  });
  it("a terminal without --yes gets the interactive prompt", () => {
    expect(confirmationMode(undefined, true)).toBe("prompt");
  });
});

describe("command registration", () => {
  it("registers `update` options in both languages", () => {
    for (const lang of ["en", "zh"] as const) {
      const program = new Command();
      registerUpdateCommand(program.command("update"), getMessages(lang));
      const cmd = program.commands.find((c) => c.name() === "update");
      expect(cmd).toBeDefined();
      const flags = cmd?.options.map((o) => o.flags) ?? [];
      expect(flags).toContain("--check");
      expect(flags).toContain("--release <tag>");
      expect(flags).toContain("--manifest <file>");
      expect(flags).toContain("--registry <url>");
      expect(flags).toContain("-y, --yes");
    }
  });
});

describe("manifest preflight and hot activation (`--manifest`)", () => {
  const dirs: string[] = [];
  const sri = (seed: string) => `sha512-${createHash("sha512").update(seed).digest("base64")}`;
  const [rtA, rtB, hostA, hostB, webA, pluginA, pluginB] = [
    sri("rt-a"),
    sri("rt-b"),
    sri("host-a"),
    sri("host-b"),
    sri("web-a"),
    sri("plugin-a"),
    sri("plugin-b"),
  ];
  const makeDoc = (opts?: {
    main?: string;
    rt?: string;
    host?: string;
    extra?: Array<{ role: string; name: string; version: string; integrity: string }>;
  }) => ({
    schemaVersion: 1,
    version: "0.2.24",
    target: "linux-x64",
    main: opts?.main ?? "@prismshadow/penguin-server",
    packages: [
      {
        role: "runtime",
        name: "@prismshadow/penguin-runtime-node-linux-x64",
        version: "24.0.0",
        integrity: opts?.rt ?? rtA,
      },
      {
        role: "host",
        name: "@prismshadow/penguin-server",
        version: "0.2.24",
        integrity: opts?.host ?? hostA,
      },
      { role: "web", name: "@prismshadow/penguin-web", version: "0.2.24", integrity: webA },
      ...(opts?.extra ?? []),
    ],
  });
  const tmpDir = () => {
    const dir = mkdtempSync(path.join(tmpdir(), "penguin-update-manifest-"));
    dirs.push(dir);
    return dir;
  };
  const runUpdate = (args: string[]) => {
    const program = new Command();
    registerUpdateCommand(program.command("update"), getMessages("en"));
    return program.parseAsync(["node", "penguin", "update", ...args]);
  };

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("handles read-only --check preflight, flag guards, and rejects TSV or missing main", async () => {
    const dir = tmpDir();
    const jsonPath = path.join(dir, "manifest.json");
    writeFileSync(
      jsonPath,
      `${JSON.stringify(
        makeDoc({
          main: "@penguinharness/custom-app",
          extra: [
            {
              role: "plugin",
              name: "@penguinharness/custom-app",
              version: "1.0.0",
              integrity: pluginA,
            },
          ],
        }),
      )}\n`,
    );

    const out: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      out.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return true;
    });
    await runUpdate(["--check", "--manifest", jsonPath]);
    const printed = out.join("");
    expect(printed).toContain(getMessages("en").update.manifestCheckReport("0.2.24", "linux-x64"));
    expect(printed).toContain(`main: @penguinharness/custom-app@1.0.0 (plugin) ${pluginA}`);
    expect(printed).toContain("no hot activation performed");

    const t = getMessages("en");
    const prevReg = process.env.PENGUIN_REGISTRY;
    delete process.env.PENGUIN_REGISTRY;
    try {
      await expect(runUpdate(["--manifest", jsonPath])).rejects.toThrow(
        t.update.manifestRequiresRegistry(),
      );
      await expect(runUpdate(["--registry", "http://127.0.0.1:9"])).rejects.toThrow(
        t.update.registryRequiresManifest(),
      );
    } finally {
      if (prevReg !== undefined) process.env.PENGUIN_REGISTRY = prevReg;
    }
    await expect(
      runUpdate(["--check", "--manifest", jsonPath, "--release", "0.2.24"]),
    ).rejects.toThrow(t.update.manifestWithRelease());

    const tsvPath = path.join(dir, "manifest.tsv");
    writeFileSync(
      tsvPath,
      `penguin-harness\t1\t0.2.24\tlinux-x64\nruntime\t@prismshadow/penguin-runtime-node-linux-x64\t24.0.0\t${rtA}\nhost\t@prismshadow/penguin-server\t0.2.24\t${hostA}\nweb\t@prismshadow/penguin-web\t0.2.24\t${webA}\n`,
    );
    await expect(runUpdate(["--check", "--manifest", tsvPath])).rejects.toThrow();

    const badPath = path.join(dir, "no-main.json");
    const bad: Record<string, unknown> = { ...makeDoc() };
    delete bad.main;
    writeFileSync(badPath, `${JSON.stringify(bad)}\n`);
    await expect(runUpdate(["--check", "--manifest", badPath])).rejects.toThrow();
  });

  it("enforces resident/main preflight boundaries and fails closed on invalid stamps", () => {
    const hostMain = parseManifest(Buffer.from(JSON.stringify(makeDoc())));
    const pluginUpdated = parseManifest(
      Buffer.from(
        JSON.stringify(
          makeDoc({
            main: "@penguinharness/custom-app",
            extra: [
              {
                role: "plugin",
                name: "@penguinharness/custom-app",
                version: "1.1.0",
                integrity: pluginB,
              },
            ],
          }),
        ),
      ),
    );
    const sameName = formatManifestPreflight(pluginUpdated, "ok", {
      runtime: rtA,
      host: hostA,
      main: "@penguinharness/custom-app",
    });
    expect(sameName).not.toContain("cold install required");
    expect(sameName).toContain("main name matches (entry bytes not stamped)");
    expect(formatManifestPreflight(hostMain, "ok", { runtime: rtB, host: hostA })).toContain(
      "cold install required: resident runtime pin mismatch",
    );
    expect(formatManifestPreflight(hostMain, "ok", { runtime: rtA, host: hostB })).toContain(
      "cold install required: resident host pin mismatch",
    );
    expect(
      formatManifestPreflight(pluginUpdated, "ok", {
        runtime: rtA,
        host: hostA,
        main: "@prismshadow/penguin-server",
      }),
    ).toContain(
      "cold install required: main changed @prismshadow/penguin-server -> @penguinharness/custom-app",
    );
    expect(formatManifestPreflight(hostMain, "ok", null)).toContain("resident identity unverified");

    const dir = tmpDir();
    expect(readResidentStamp(dir)).toBeNull();
    mkdirSync(path.join(dir, "lib"), { recursive: true });
    const stampPath = path.join(dir, "lib", ".install-identity.json");
    writeFileSync(
      stampPath,
      `${JSON.stringify({ runtime: rtA, host: hostA, main: "@prismshadow/penguin-server" })}\n`,
    );
    expect(readResidentStamp(dir)).toEqual({
      runtime: rtA,
      host: hostA,
      main: "@prismshadow/penguin-server",
    });
    writeFileSync(stampPath, `${JSON.stringify({ runtime: "sha512-bad", host: hostA })}\n`);
    expect(readResidentStamp(dir)).toBeNull();
  });

  it("hot-activates Setting-only library update with unchanged host/platform via layCarriedStore and verified cache", async () => {
    const tarGz = (
      files: Array<{ name: string; body: string | Buffer; mode?: number }>,
    ): Buffer => {
      const blocks: Buffer[] = [];
      for (const f of files) {
        const data = typeof f.body === "string" ? Buffer.from(f.body, "utf8") : f.body;
        const hdr = Buffer.alloc(512);
        let name = f.name;
        let prefix = "";
        if (Buffer.byteLength(name) > 100) {
          const cut = name.lastIndexOf("/", 155);
          if (cut <= 0 || Buffer.byteLength(name.slice(cut + 1)) > 100) {
            throw new Error(`tar path too long: ${name}`);
          }
          prefix = name.slice(0, cut);
          name = name.slice(cut + 1);
        }
        hdr.write(name, 0, 100, "utf8");
        if (prefix) hdr.write(prefix, 345, 155, "utf8");
        hdr.write(`${(f.mode ?? 0o644).toString(8).padStart(7, "0")}\0`, 100, 8, "ascii");
        hdr.write("0000000\0", 108, 8, "ascii");
        hdr.write("0000000\0", 116, 8, "ascii");
        hdr.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124, 12, "ascii");
        hdr.write("00000000000\0", 136, 12, "ascii");
        hdr.fill(0x20, 148, 156);
        hdr.write("0", 156, 1, "ascii");
        hdr.write("ustar\0", 257, 6, "ascii");
        hdr.write("00", 263, 2, "ascii");
        let sum = 0;
        for (let i = 0; i < 512; i += 1) sum += hdr[i]!;
        hdr.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
        blocks.push(hdr, data);
        const rem = data.length % 512;
        if (rem !== 0) blocks.push(Buffer.alloc(512 - rem));
      }
      blocks.push(Buffer.alloc(1024));
      return zlib.gzipSync(Buffer.concat(blocks));
    };
    const digest = (buf: Buffer) => {
      const raw = createHash("sha512").update(buf).digest();
      return { sri: `sha512-${raw.toString("base64")}`, key: raw.toString("base64url") };
    };
    const appPluginsPrefix =
      "penguin/lib/node_modules/@prismshadow/penguin-server/dist/app-plugins";
    const webz = zlib.gzipSync(
      Buffer.from(
        JSON.stringify({
          files: { "index.html": Buffer.from("<html>vA</html>").toString("base64") },
        }),
      ),
    );
    const rtBuf = tarGz([
      { name: "package/bin/node", body: "#!/bin/sh\n", mode: 0o755 },
      {
        name: "package/package.json",
        body: JSON.stringify({
          name: "@prismshadow/penguin-runtime-node-linux-x64",
          version: "24.0.0",
          os: ["linux"],
          cpu: ["x64"],
          penguin: {
            kind: "runtime",
            runtime: "node",
            executable: "bin/node",
            os: ["linux"],
            arch: ["x64"],
          },
        }),
      },
    ]);
    const embeddedSettingA = tarGz([
      {
        name: "plugins/app-plugins/package.json",
        body: JSON.stringify({
          dependencies: { "@prismshadow/penguin-library-setting": "0.2.23" },
        }),
      },
      {
        name: "plugins/app-plugins/@prismshadow/penguin-library-setting/package.json",
        body: JSON.stringify({ name: "@prismshadow/penguin-library-setting", version: "0.2.23" }),
      },
      {
        name: "plugins/app-plugins/@prismshadow/penguin-library-setting/dist/index.js",
        body: 'export const settingMarker = "embedded-setting-vA";\n',
      },
    ]);
    // Unchanged host tarball: pins Setting 0.2.23, embeds stale Setting A in carried archives/loose assets
    // and in flat lib/dist/app-plugins, and carries an unchanged platform.mjs.
    const hostBuf = tarGz([
      { name: "penguin/bin/penguin", body: "#!/bin/sh\n", mode: 0o755 },
      {
        name: "penguin/lib/package.json",
        body: JSON.stringify({ name: "penguin-host", version: "0.2.23" }),
      },
      {
        name: "penguin/package-manifest.json",
        body: JSON.stringify({ schemaVersion: 1, target: "linux-x64" }),
      },
      {
        name: `${appPluginsPrefix}/package.json`,
        body: JSON.stringify({
          name: "penguin-app-plugins",
          dependencies: { "@prismshadow/penguin-library-setting": "0.2.23" },
        }),
      },
      {
        name: "penguin/lib/dist/app-plugins/package.json",
        body: JSON.stringify({
          dependencies: { "@prismshadow/penguin-library-setting": "0.2.23" },
        }),
      },
      {
        name: "penguin/lib/dist/app-plugins/@prismshadow/penguin-library-setting/dist/index.js",
        body: 'export const settingMarker = "flat-setting-vA";\n',
      },
      {
        name: "penguin/lib/dist/hmr/harness.json",
        body: JSON.stringify({
          platform: { bundle: "store/platform/p.mjs" },
          cli: { bundle: "store/cli/c.mjs" },
          web: { manifest: "store/web/w.webz" },
          assets: { dir: "store/assets/seed" },
        }),
      },
      {
        name: "penguin/lib/dist/hmr/store/platform/p.mjs",
        body: 'export const hostPlatform = "unchanged";\n',
      },
      { name: "penguin/lib/dist/hmr/store/cli/c.mjs", body: 'export const cli = "unchanged";\n' },
      { name: "penguin/lib/dist/hmr/store/web/w.webz", body: webz },
      {
        name: "penguin/lib/dist/hmr/store/assets/seed/archives/app-plugins.tgz",
        body: embeddedSettingA,
      },
      {
        name: "penguin/lib/dist/hmr/store/assets/seed/plugins/app-plugins/stale-a.js",
        body: 'export const settingMarker = "loose-setting-vA";\n',
      },
    ]);
    const webBuf = tarGz([{ name: "penguin/web/index.html", body: "<!doctype html>\n" }]);
    const settingPkg = (version: string, marker: string) =>
      tarGz([
        {
          name: `${appPluginsPrefix}/@prismshadow/penguin-library-setting/package.json`,
          body: JSON.stringify({ name: "@prismshadow/penguin-library-setting", version }),
        },
        {
          name: `${appPluginsPrefix}/@prismshadow/penguin-library-setting/dist/index.js`,
          body: `export const settingMarker = ${JSON.stringify(marker)};\n`,
        },
      ]);
    const settingB = settingPkg("0.2.24", "setting-vB");
    const settingMismatch = settingPkg("0.2.23", "wrong-version");
    const settingBad = settingPkg("0.2.25", "BAD_SETTING");

    const [rt, host, web, libB, libBadVer, libBad] = [
      rtBuf,
      hostBuf,
      webBuf,
      settingB,
      settingMismatch,
      settingBad,
    ].map(digest);
    const registryBlobs = new Map<string, Buffer>([
      [rt!.key, rtBuf],
      [host!.key, hostBuf],
      [web!.key, webBuf],
      [libB!.key, settingB],
      [libBadVer!.key, settingMismatch],
      [libBad!.key, settingBad],
    ]);
    const fetchedKeys: string[] = [];
    const registry = http.createServer((req, res) => {
      const m = /^\/blob\/v1\/sha512:(.+)$/.exec(req.url ?? "");
      const buf = m ? registryBlobs.get(m[1]!) : undefined;
      if (!buf) {
        res.statusCode = 404;
        res.end();
        return;
      }
      fetchedKeys.push(m![1]!);
      res.statusCode = 200;
      res.end(buf);
    });

    const token = "local-token";
    const storedBlobs = new Map<string, Buffer>();
    let activeArchiveText = "";
    let sawAssetKeys: string[] = [];
    let sawContentType = "";
    let sawResident: unknown;
    const hmrServer = http.createServer((req, res) => {
      if (req.headers.host !== "localhost" || req.headers.authorization !== `Bearer ${token}`) {
        res.statusCode = 401;
        res.end();
        return;
      }
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const body = Buffer.concat(chunks);
        if (req.method === "POST" && req.url === "/api/hmr/assets/probe") {
          const { hashes } = JSON.parse(body.toString("utf8")) as { hashes: string[] };
          res.end(JSON.stringify({ missing: hashes.filter((h) => !storedBlobs.has(h)) }));
          return;
        }
        if (req.method === "PUT" && req.url?.startsWith("/api/hmr/blobs/")) {
          const sha = req.url.slice("/api/hmr/blobs/".length);
          storedBlobs.set(sha, body);
          res.end(JSON.stringify({ sha }));
          return;
        }
        if (req.method === "POST" && req.url === "/api/hmr/upgrade") {
          sawContentType = req.headers["content-type"] ?? "";
          const payload = JSON.parse(zlib.gunzipSync(body).toString("utf8")) as {
            assets?: { files?: Record<string, { sha: string }> };
            resident?: { runtime: string; host: string };
          };
          sawResident = payload.resident;
          sawAssetKeys = Object.keys(payload.assets?.files ?? {}).sort();
          const tgzSha = payload.assets?.files?.["archives/app-plugins.tgz"]?.sha;
          const tarText = tgzSha ? zlib.gunzipSync(storedBlobs.get(tgzSha)!).toString("utf8") : "";
          if (tarText.includes("BAD_SETTING")) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: { message: "App plugin failed to load" } }));
            return;
          }
          activeArchiveText = tarText;
          res.end(
            JSON.stringify({
              status: "ok",
              mode: "silent",
              impl: "packaged",
              web: { rev: "revA" },
              persisted: true,
            }),
          );
          return;
        }
        res.statusCode = 404;
        res.end();
      });
    });

    const listen = (srv: http.Server) =>
      new Promise<number>((resolve) =>
        srv.listen(0, "127.0.0.1", () => resolve((srv.address() as { port: number }).port)),
      );
    const [regPort, hmrPort] = await Promise.all([listen(registry), listen(hmrServer)]);
    try {
      const dir = tmpDir();
      const installDir = path.join(dir, "install");
      const cacheDir = path.join(installDir, ".cache", "blobs");
      const dataRoot = path.join(dir, "data");
      mkdirSync(cacheDir, { recursive: true });
      mkdirSync(dataRoot, { recursive: true });
      for (const [k, b] of [
        [rt!.key, rtBuf],
        [host!.key, hostBuf],
        [web!.key, webBuf],
      ] as const) {
        writeFileSync(path.join(cacheDir, `sha512-${k}.tgz`), b);
      }
      writeFileSync(
        path.join(dataRoot, "server.lock"),
        JSON.stringify({ pid: process.pid, port: hmrPort }),
      );
      writeFileSync(path.join(dataRoot, "api-token"), `${token}\n`, { mode: 0o600 });

      const manifestBytes = (libVer: string, libSri: string) =>
        Buffer.from(
          `${JSON.stringify({
            schemaVersion: 1,
            version: libVer,
            target: "linux-x64",
            main: "@prismshadow/penguin-server",
            packages: [
              {
                role: "runtime",
                name: "@prismshadow/penguin-runtime-node-linux-x64",
                version: "24.0.0",
                integrity: rt!.sri,
              },
              {
                role: "host",
                name: "@prismshadow/penguin-server",
                version: "0.2.23",
                integrity: host!.sri,
              },
              {
                role: "web",
                name: "@prismshadow/penguin-web",
                version: "0.2.23",
                integrity: web!.sri,
              },
              {
                role: "library",
                name: "@prismshadow/penguin-library-setting",
                version: libVer,
                integrity: libSri,
              },
            ],
          })}\n`,
        );

      const installed = { runtime: rt!.sri, host: host!.sri, main: "@prismshadow/penguin-server" };
      const regUrl = `http://127.0.0.1:${regPort}`;

      await expect(
        applyManifestUpdate({
          manifestBytes: manifestBytes("0.2.24", libB!.sri),
          registryBase: regUrl,
          dataRoot,
          installDir,
          installed: null,
        }),
      ).rejects.toThrow("resident identity unverified");
      expect(fetchedKeys).toEqual([]);

      const applied = await applyManifestUpdate({
        manifestBytes: manifestBytes("0.2.24", libB!.sri),
        registryBase: regUrl,
        dataRoot,
        installDir,
        installed,
      });
      expect(applied.outcome.status).toBe("ok");
      expect(fetchedKeys).toEqual([libB!.key]);
      expect(sawContentType).toBe("application/vnd.penguin.hmr-manifest-upgrade+gzip");
      expect(sawResident).toEqual({ runtime: rt!.sri, host: host!.sri });
      // Real staged Setting library bytes + manifest-derived app-plugins/package.json beat embedded/flat A.
      expect(activeArchiveText).toContain('"@prismshadow/penguin-library-setting": "0.2.24"');
      expect(activeArchiveText).toContain('export const settingMarker = "setting-vB";');
      expect(activeArchiveText).not.toContain("setting-vA");
      expect(sawAssetKeys.some((k) => k.startsWith("plugins/app-plugins/"))).toBe(false);

      await expect(
        applyManifestUpdate({
          manifestBytes: manifestBytes("0.2.24", libBadVer!.sri),
          registryBase: regUrl,
          dataRoot,
          installDir,
          installed,
        }),
      ).rejects.toThrow("version mismatch");

      await expect(
        applyManifestUpdate({
          manifestBytes: manifestBytes("0.2.25", libBad!.sri),
          registryBase: regUrl,
          dataRoot,
          installDir,
          installed,
        }),
      ).rejects.toThrow("App plugin failed to load");
      expect(activeArchiveText).toContain('export const settingMarker = "setting-vB";');
    } finally {
      await Promise.all([
        new Promise<void>((r) => registry.close(() => r())),
        new Promise<void>((r) => hmrServer.close(() => r())),
      ]);
    }
  });
});
