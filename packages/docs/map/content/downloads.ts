import type { Download, DownloadProof, Text } from "../src/types";

/**
 * What PenguinHarness fetches from outside. The rule: a mirror in China is on by default, and
 * the program goes there by itself when the original address does not answer. The build looks up
 * every proof, and names a file that downloads and is not listed here.
 */

const t = (zh: string, en: string): Text => ({ zh, en });
const proof = (file: string, shows: string): DownloadProof => ({ file, shows });

const MIRRORS = "library/plugin/src/mirror-settings.ts";
const PLUGIN_MIRROR = proof(MIRRORS, 'default: ["npm-registry", "github-raw", "github-proxy"]');
const GITHUB = t("GitHub", "GitHub");

export const downloads: Download[] = [
  {
    id: "install-script",
    title: t("一行命令安装", "Install script"),
    origin: GITHUB,
    files: [
      "install.sh",
      "install.ps1",
      "packages/landing/public/install.sh",
      "packages/landing/public/install.ps1",
    ],
    mirror: proof("install.sh", "OSS_ORIGIN="),
    fallback: proof("install.sh", "Primary download source unavailable; trying"),
  },
  {
    id: "offline-package",
    title: t("离线安装包", "Offline packages"),
    origin: GITHUB,
    files: ["packages/landing/src/lib/links.ts"],
    mirror: proof("packages/landing/src/lib/use-download-source.ts", "mirror.base"),
    fallback: proof("packages/landing/src/sections/install/quickstart.tsx", "useDownloadSource()"),
  },
  {
    id: "desktop-app",
    title: t("桌面端安装包", "Desktop installers"),
    origin: GITHUB,
    files: ["packages/landing/src/lib/links.ts"],
    mirror: proof("packages/landing/src/lib/use-download-source.ts", "mirror.base"),
    fallback: proof("packages/landing/src/lib/download-source.ts", "function gateDownloadSource"),
  },
  {
    id: "desktop-update",
    title: t("桌面端更新", "Desktop updates"),
    origin: GITHUB,
    files: ["packages/desktop/src/update-source.ts"],
    mirror: proof("packages/desktop/src/update-source.ts", "OSS_ORIGIN ="),
    fallback: proof("packages/desktop/src/updater.ts", "function switchToFallbackFeed"),
  },
  {
    id: "cli-update",
    title: t("命令行更新", "CLI updates"),
    origin: GITHUB,
    files: ["packages/cli/src/commands/update.ts"],
    mirror: proof("packages/cli/src/commands/update.ts", "OSS_ORIGIN ="),
    fallback: proof("packages/cli/src/commands/update.ts", "downloadFallbackBaseUrl:"),
  },
  {
    id: "version-check",
    title: t("新版本检查", "Check for a new version"),
    origin: GITHUB,
    files: ["packages/server/src/services/update-check-service.ts"],
    mirror: proof(
      "packages/server/src/services/update-check-service.ts",
      "[LATEST_RELEASE_API, OSS_LATEST_JSON_URL]",
    ),
    fallback: proof("packages/server/src/services/update-check-service.ts", "await firstDocument("),
  },
  {
    id: "machine",
    title: t("远程机器上的程序", "Program on a remote machine"),
    origin: GITHUB,
    files: ["library/machine/src/diagnose.ts"],
    mirror: proof("library/machine/src/diagnose.ts", 'oss: "https://'),
    fallback: proof("library/machine/src/release-cache.ts", '["the mirror", RELEASE_SOURCES.oss]'),
  },
  {
    id: "plugin-index",
    title: t("插件索引与插件市场", "Plugin index and market"),
    origin: GITHUB,
    files: [
      MIRRORS,
      "library/plugin/src/index-config.ts",
      "library/plugin/src/market.ts",
      "library/plugin/src/web/official-index.ts",
      "packages/core/src/plugin/index-document.ts",
    ],
    mirror: PLUGIN_MIRROR,
    fallback: proof("library/plugin/src/mirror-fetch.ts", "function firstDocument"),
  },
  {
    id: "plugin-package",
    title: t("插件包及其依赖", "Plugin packages"),
    origin: t("npm、GitHub", "npm, GitHub"),
    files: ["library/plugin/src/direct-install.ts", "library/plugin/src/source-settings.ts"],
    mirror: PLUGIN_MIRROR,
    fallback: proof("library/plugin/src/npm-mirror.ts", "function npmFallback"),
  },
  {
    id: "plugin-link",
    title: t("用仓库链接安装的插件", "Plugins by repository link"),
    origin: t("所填的仓库", "The repository given"),
    files: [],
    mirror: null,
    fallback: null,
  },
  {
    id: "computer-use",
    title: t("电脑操作驱动", "Computer-use driver"),
    origin: t("npm", "npm"),
    files: ["plugins/computer-use/src/settings.ts"],
    mirror: PLUGIN_MIRROR,
    fallback: proof(
      "plugins/computer-use/src/install.ts",
      "for (const registry of opts.registries)",
    ),
  },
  {
    id: "browser-extension",
    title: t("浏览器扩展", "Browser extension"),
    origin: t("Chrome 商店、GitHub", "Chrome Web Store, GitHub"),
    files: ["plugins/browser-automation/src/web/extension-zip.ts"],
    mirror: proof("scripts/publish-release-to-oss.sh", "penguin-browser-extension.zip"),
    fallback: proof(
      "plugins/browser-automation/src/web/extension-zip.ts",
      "getBrowserExtensionDownload()).mirror",
    ),
  },
  {
    id: "wsl",
    title: t("WSL 沙箱的系统镜像", "WSL sandbox image"),
    origin: t("Ubuntu、Alpine", "Ubuntu, Alpine"),
    files: ["plugins/sandbox-wsl/src/rootfs.ts"],
    mirror: proof("plugins/sandbox-wsl/src/rootfs.ts", "mirrors.tuna.tsinghua.edu.cn"),
    fallback: proof("plugins/sandbox-wsl/src/rootfs.ts", "for (const url of release.urls)"),
  },
  {
    id: "docker",
    title: t("Docker 镜像", "Docker image"),
    origin: t("Docker Hub", "Docker Hub"),
    files: ["docker/compose.yaml"],
    mirror: null,
    fallback: null,
  },
  {
    id: "site-media",
    title: t("官网的图片与视频", "Media of this site"),
    origin: GITHUB,
    files: ["packages/landing/src/lib/community-assets.ts"],
    mirror: null,
    fallback: null,
  },
];

/** These name such an address and download nothing at a user's. */
export const noDownloads: Record<string, string> = {
  "packages/landing/src/lib/amsp-demo.ts": "a command quoted in a recorded conversation",
  "packages/ui/src/components/site/site-nav.tsx": "the count of stars, left out when it fails",
  "packages/ui/src/fonts/vendored-fonts.json": "where the fonts in the repository came from",
};
