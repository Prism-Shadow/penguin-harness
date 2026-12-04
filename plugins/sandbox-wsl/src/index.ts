/**
 * @penguinharness/sandbox-wsl — a Windows sandbox backend that confines in a Linux
 * distro: each agent command runs in a dedicated WSL2 distro, as an unprivileged account, under
 * bubblewrap.
 *
 * A PLUGIN PACKAGE, not part of the platform: a Project asks for it on the Plugins page and the
 * harness resolves it from the installation. It compiles against the
 * `@prismshadow/penguin-core/plugin` surface and has no runtime dependency on the harness.
 *
 *   fs-write    → bwrap binds the Workspace (read-write or read-only) at its /mnt path; the
 *                 distro is read-only and every other Windows drive is hidden
 *   network     → `network: "none"` leaves the command in an empty network namespace
 *   mask-paths  → a tmpfs over a directory, /dev/null over a file
 *
 * WHAT MAKES IT A SANDBOX. WSL's interop lets a Linux process start a Windows program, and that
 * program is an ordinary host process: inside bwrap with the network cut, `cmd.exe` still wrote
 * to the Windows disk and reached the internet (measured on Windows 11, WSL 2.7). The distro
 * this backend sets up switches interop off in its /etc/wsl.conf, and the check on its card
 * proves it stays off. It is also why the distro is its own and not the person's Ubuntu.
 *
 * WHAT IT COSTS. Commands run in Linux, not in Git Bash: Windows toolchains (node.exe, git.exe)
 * cannot run confined, so the distro carries its own (the packages setting). A Windows path in
 * a command means nothing there; the Workspace is at `/mnt/<drive>/…`.
 *
 * SETUP. Installing WSL needs an administrator once — the card raises Windows' own consent
 * prompt for the script shipped in setup/. Everything after that runs as the harness's own
 * user: Initialize downloads the base rootfs (Ubuntu by default, Alpine as the small option),
 * imports it, installs bubblewrap and the packages, and switches interop off. Each step shows on
 * the card while it runs.
 */
import { fileURLToPath } from "node:url";
import { Bind, Component, Interface, Use } from "@prismshadow/penguin-core/plugin";
import type {
  ConfinedArgv,
  Plugin,
  SandboxPolicy,
  SandboxProvider,
  SandboxProviderSource,
} from "@prismshadow/penguin-core/plugin";
import { readHost, readState, runWsl } from "./host.js";
import {
  BASE_TITLES,
  Tasks,
  TASK_TITLES,
  check,
  initialize,
  installWsl,
  launchJob,
  provisionScript,
  remove,
  wslSettingsOf,
} from "./tasks.js";
import type { TaskKind, WslSettings } from "./tasks.js";

export { bwrapArgs, chdirRoots, linuxProgram, toLinuxPath } from "./profile.js";
export {
  launchJob,
  parseMinirootfs,
  parseUbuntuSums,
  provisionScript,
  resolveRelease,
  wslSettingsOf,
} from "./tasks.js";
export { Tasks, check, initialize, installWsl, remove } from "./tasks.js";
export type { BaseImage, CheckLine, TaskKind, TaskOutcome } from "./tasks.js";
export type { WslSettings } from "./tasks.js";

/** The settings group this backend declares, drawn inside the Sandbox card. */
export const WSL_GROUP = "sandbox-wsl";

/** Where the launcher lives, beside this module in the built package. */
export function launcherPath(): string {
  return fileURLToPath(new URL("./launch.js", import.meta.url));
}

/** Test seams. */
export interface WslInternals {
  platform?: NodeJS.Platform;
  node?: string;
  launcher?: string;
}

/** Why the backend cannot serve yet, or null when it can. */
async function unavailable(settings: WslSettings): Promise<string | null> {
  const state = readState();
  if (state === null) {
    return "the sandbox distro is not initialized: open Settings → Plugins → Sandbox and use Initialize on the WSL card";
  }
  if (state.distro !== settings.distro) {
    return `the distro setting names ${settings.distro}, but ${state.distro} is the one initialized: initialize again`;
  }
  const host = await readHost();
  if (host.wsl !== "installed")
    return `WSL does not work on this machine: ${host.problem ?? "not installed"}`;
  if (!host.distros.some((d) => d.toLowerCase() === state.distro.toLowerCase())) {
    return `the distro ${state.distro} is gone from WSL: initialize again`;
  }
  return null;
}

/**
 * Loads the backend: on Windows only (elsewhere it declines — another backend serves), and only
 * once the distro exists. Until then it rejects with what to do, which the Sandbox card shows;
 * a task that finishes on this backend's card loads it again.
 */
export async function loadWslProvider(
  settings: () => WslSettings,
  internals: WslInternals = {},
): Promise<SandboxProvider | null> {
  if ((internals.platform ?? process.platform) !== "win32") return null;
  const reason = await unavailable(settings());
  if (reason !== null) throw new Error(reason);
  return createWslProvider(settings, internals);
}

/** The distro's nodejs: what runs the harness's own helper and hook scripts inside it. */
const DISTRO_NODE = "/usr/bin/node";

/**
 * The distro's nodejs, ensured before the provider serves: the harness's own helper and hook
 * scripts are spawned as this host's executable, which has no spelling inside the distro —
 * there they run on its nodejs, which a distro provisioned by an older package list may not
 * have. Already present, one probe says so; missing, this is the card's own provisioning
 * scoped to nodejs, which is idempotent on a distro that already has it.
 */
async function ensureDistroNode(settings: () => WslSettings): Promise<boolean> {
  const state = readState();
  if (state === null) return false;
  const probe = await runWsl(
    [
      "-d",
      state.distro,
      "-u",
      "root",
      "--cd",
      "/",
      "--exec",
      "/bin/sh",
      "-c",
      `test -x ${DISTRO_NODE}`,
    ],
    { timeoutMs: 60_000 },
  );
  if (probe.code === 0) return true;
  const provisioned = await runWsl(
    ["-d", state.distro, "-u", "root", "--cd", "/", "--exec", "/bin/sh", "-s"],
    {
      timeoutMs: 20 * 60_000,
      input: provisionScript(state.base === "alpine" ? "alpine" : "ubuntu", settings().mirror, [
        "nodejs",
      ]),
    },
  );
  return provisioned.code === 0 && provisioned.stdout.includes("PENGUIN-PROVISIONED");
}

export function createWslProvider(
  settings: () => WslSettings,
  internals: WslInternals = {},
): SandboxProvider {
  const node = internals.node ?? process.execPath;
  const launcher = internals.launcher ?? launcherPath();
  // One ensure per provider; one that failed is armed again by the next confine that needs it.
  let nodeEnsuring: Promise<void> | null = null;
  let nodeReady = false;
  const ensureNode = (): void => {
    if (nodeEnsuring === null) {
      nodeEnsuring = ensureDistroNode(settings)
        .catch(() => false)
        .then((ready) => {
          nodeReady = ready;
          if (!ready) nodeEnsuring = null;
        });
    }
  };
  ensureNode();
  return {
    dimensions: ["fs-write", "network", "mask-paths", "closed-temp"],
    confine(argv, policy: SandboxPolicy): ConfinedArgv {
      const state = readState();
      if (state === null) {
        throw new Error("penguin-wsl cannot confine: the sandbox distro is not initialized");
      }
      let job = launchJob(argv, policy, settings(), state, node);
      if (argv[0] === node) {
        if (!nodeReady) {
          ensureNode();
          throw new Error(
            "penguin-wsl cannot confine the harness's own helper yet: the sandbox distro has no " +
              "nodejs for it to run on. It is being installed — run the command again, or " +
              "initialize the distro again from the Sandbox card.",
          );
        }
        // The helper and the hook scripts name this host's own executable, which does not exist
        // inside the distro; the arguments they carry are for the distro's node as they are.
        job = { ...job, command: [DISTRO_NODE, ...argv.slice(1)] };
      }
      return {
        argv: [node, launcher, Buffer.from(JSON.stringify(job), "utf8").toString("base64")],
        // In the desktop app `node` is the app's own binary, which runs a script only with this.
        env: { ELECTRON_RUN_AS_NODE: "1" },
        enforcement: "full",
        denialSignatures: ["read-only file system", "permission denied", "operation not permitted"],
        runnerFailureRules: [{ fatalSignatures: ["penguin-wsl:", "bwrap: ", "Wsl/"] }],
      };
    },
  };
}

/** What this backend requires of plugin configuration: to read the group it declares. */
@Interface()
export abstract class WslConfigReader {
  abstract get(name: string): Record<string, unknown>;
}

/** The card's live half, in the consumer's own shape (see the settings page's contract). */
export interface SettingsGroupStatus {
  notices(): Array<{ tone: "attention" | "muted" | "progress"; text: string; textZh?: string }>;
  actions(): Array<{
    id: string;
    title: string;
    titleZh?: string;
    description?: string;
    descriptionZh?: string;
  }>;
  run(action: string): Promise<{
    ok: boolean;
    message: string;
    messageZh?: string;
    settled?: Promise<void>;
  }>;
}

const when = (at: number) => new Date(at).toLocaleString();

/** What a finished task is called on the card. */
const DONE_TITLES: Record<TaskKind, { en: string; zh: string }> = {
  install: { en: "WSL install", zh: "WSL 安装" },
  initialize: { en: "Initialize", zh: "初始化" },
  check: { en: "Check", zh: "检查" },
  remove: { en: "Remove", zh: "移除" },
};

/**
 * The card: what this machine has (WSL, the distro, the last check), the button for the next
 * step, and the step a running task is on.
 */
@Component({
  contributes: {
    "PluginConfigPage.status": [{ id: "sandbox-wsl.status", group: "sandbox-wsl" }],
  },
})
export class SandboxWslStatus {
  @Use() private readonly config!: WslConfigReader;
  @Bind("sandbox-wsl.status") status!: SettingsGroupStatus;

  setup() {
    const config = this.config;
    const settings = () => wslSettingsOf(config.get(WSL_GROUP));
    const tasks = new Tasks();
    const windows = process.platform === "win32";
    if (windows) void tasks.refreshHost();

    const initialized = () => {
      const state = readState();
      const host = tasks.host;
      return (
        state !== null &&
        state.distro === settings().distro &&
        host !== null &&
        host.distros.some((d) => d.toLowerCase() === state.distro.toLowerCase())
      );
    };

    const bodies: Record<TaskKind, () => Promise<void> | null> = {
      install: () => tasks.start("install", (report) => installWsl(report)),
      initialize: () =>
        tasks.start("initialize", async (report) => {
          const outcome = await initialize(settings(), report);
          if (!outcome.ok) return outcome;
          const verdict = await check(settings(), report);
          tasks.lastCheck = { at: Date.now(), lines: verdict.lines };
          return verdict.result.ok
            ? outcome
            : {
                ok: false,
                message: {
                  en: `${outcome.message.en} ${verdict.result.message.en}`,
                  zh: `${outcome.message.zh}${verdict.result.message.zh}`,
                },
              };
        }),
      check: () =>
        tasks.start("check", async (report) => {
          const verdict = await check(settings(), report);
          tasks.lastCheck = { at: Date.now(), lines: verdict.lines };
          return verdict.result;
        }),
      remove: () =>
        tasks.start("remove", async (report) => {
          tasks.lastCheck = null;
          return remove(settings(), report);
        }),
    };

    this.status = {
      notices: () => {
        if (!windows) return [];
        tasks.touchHost();
        const out: ReturnType<SettingsGroupStatus["notices"]> = [];
        const running = tasks.running;
        if (running !== null) {
          const title = TASK_TITLES[running.kind];
          const secs = Math.round((Date.now() - running.startedAt) / 1000);
          out.push({
            tone: "progress",
            text: `${title.en} (${secs}s): ${running.step.en}`,
            textZh: `${title.zh}（${secs} 秒）：${running.step.zh}`,
          });
        }
        const host = tasks.host;
        const last = tasks.last;
        if (last !== null && running === null) {
          out.push({
            tone: last.ok ? "muted" : "attention",
            text: `${DONE_TITLES[last.kind].en} ${last.ok ? "finished" : "failed"} at ${when(last.at)}: ${last.message.en}`,
            textZh: `${DONE_TITLES[last.kind].zh}——${last.ok ? "完成" : "失败"}于 ${when(last.at)}：${last.message.zh}`,
          });
        }
        if (host === null) {
          out.push({
            tone: "muted",
            text: "Reading WSL on this machine…",
            textZh: "正在读取本机的 WSL…",
          });
          return out;
        }
        if (host.wsl === "missing") {
          const restart = last?.kind === "install" && last.restart === true;
          out.push(
            restart
              ? {
                  tone: "attention",
                  text: "Restart Windows to finish installing WSL, then initialize the sandbox distro here.",
                  textZh: "重启 Windows 以完成 WSL 安装，然后回到这里初始化沙盒发行版。",
                }
              : {
                  tone: "attention",
                  text: `WSL is not available on this machine${host.problem ? ` (${host.problem})` : ""}. Install it below: Windows asks for permission once, and may ask for a restart.`,
                  textZh: `这台机器上没有可用的 WSL${host.problem ? `（${host.problem}）` : ""}。在下方安装：Windows 会请求一次授权，可能还需要重启。`,
                },
          );
          return out;
        }
        const state = readState();
        if (!initialized()) {
          out.push({
            tone: "attention",
            text:
              state !== null && state.distro !== settings().distro
                ? `WSL ${host.version ?? ""} is installed, but the distro setting names ${settings().distro} while ${state.distro} was initialized. Initialize again below.`
                : `WSL ${host.version ?? ""} is installed. Initialize the sandbox distro below: it downloads ${BASE_TITLES[settings().base]} (${settings().base === "ubuntu" ? "about 30 MB" : "a few MB"}), installs bubblewrap and the packages, and switches Windows interop off inside it.`,
            textZh:
              state !== null && state.distro !== settings().distro
                ? `WSL ${host.version ?? ""} 已安装，但发行版设置为 ${settings().distro}，而初始化的是 ${state.distro}。请在下方重新初始化。`
                : `WSL ${host.version ?? ""} 已安装。在下方初始化沙盒发行版：它会下载 ${BASE_TITLES[settings().base]}（${settings().base === "ubuntu" ? "约 30 MB" : "几 MB"}）、安装 bubblewrap 与软件包，并在其中关闭 Windows interop。`,
          });
          return out;
        }
        out.push({
          tone: "muted",
          text: `${state!.distro} (${BASE_TITLES[state!.base === "alpine" ? "alpine" : "ubuntu"]}${state!.version === "" ? "" : ` ${state!.version}`}) serves as user ${state!.user}; initialized ${when(Date.parse(state!.initializedAt))}; WSL ${host.version ?? ""}. Commands run in Linux: the Workspace is at its /mnt path, Windows programs cannot run.`,
          textZh: `${state!.distro}（${BASE_TITLES[state!.base === "alpine" ? "alpine" : "ubuntu"]}${state!.version === "" ? "" : ` ${state!.version}`}）以用户 ${state!.user} 提供服务；初始化于 ${when(Date.parse(state!.initializedAt))}；WSL ${host.version ?? ""}。命令在 Linux 中执行：工作区位于其 /mnt 路径，Windows 程序无法运行。`,
        });
        const verdict = tasks.lastCheck;
        if (verdict !== null && running === null) {
          for (const line of verdict.lines) {
            const mark = line.ok === true ? "✓" : line.ok === false ? "✗" : "·";
            out.push({
              tone: line.ok === false ? "attention" : "muted",
              text: `${mark} ${line.name.en}${line.ok === false && line.detail ? ` — ${line.detail}` : ""}`,
              textZh: `${mark} ${line.name.zh}${line.ok === false && line.detail ? `——${line.detail}` : ""}`,
            });
          }
        }
        return out;
      },
      actions: () => {
        if (!windows || tasks.running !== null || tasks.host === null) return [];
        if (tasks.host.wsl === "missing") {
          return [
            {
              id: "install",
              title: "Install WSL",
              titleZh: "安装 WSL",
              description:
                "Windows asks for permission, then runs wsl --install --no-distribution. Its progress shows here; some machines need a restart afterwards.",
              descriptionZh:
                "Windows 会请求授权，然后运行 wsl --install --no-distribution。进度显示在这里；部分机器完成后需要重启。",
            },
          ];
        }
        const init = {
          id: "initialize",
          title: initialized() ? "Initialize again" : "Initialize sandbox distro",
          titleZh: initialized() ? "重新初始化" : "初始化沙盒发行版",
          description: initialized()
            ? "Re-applies the configuration and installs the packages setting's list into the existing distro, then checks it."
            : "Downloads the base Linux, imports it as its own WSL distro, installs bubblewrap and the packages, switches interop off, then checks it. No administrator needed.",
          descriptionZh: initialized()
            ? "对现有发行版重新应用配置并安装软件包设置中的列表，然后检查。"
            : "下载基础 Linux，导入为独立的 WSL 发行版，安装 bubblewrap 与软件包，关闭 interop，然后检查。无需管理员权限。",
        };
        if (!initialized()) return [init];
        return [
          {
            id: "check",
            title: "Check confinement",
            titleZh: "检查隔离效果",
            description:
              "Runs real commands through the sandbox: interop, Workspace writes, read-only mode, the Windows drives, the network, a masked path and temp.",
            descriptionZh:
              "通过沙盒执行真实命令：interop、工作区写入、只读模式、Windows 磁盘、网络、屏蔽路径与临时目录。",
          },
          init,
          {
            id: "remove",
            title: "Remove distro",
            titleZh: "移除发行版",
            description:
              "Unregisters the sandbox distro and deletes everything inside it (not your Workspaces). The backend stays off until you initialize again.",
            descriptionZh:
              "注销沙盒发行版并删除其中所有内容（不含你的工作区）。重新初始化前后端保持停用。",
          },
        ];
      },
      run: async (action) => {
        const start = bodies[action as TaskKind];
        const settled = start?.();
        if (settled === undefined || settled === null) {
          return {
            ok: false,
            message:
              tasks.running !== null
                ? "Another task is still running on this card."
                : `No action ${action}.`,
            messageZh:
              tasks.running !== null ? "此卡片上还有任务在运行。" : `没有 ${action} 操作。`,
          };
        }
        const title = TASK_TITLES[action as TaskKind];
        return {
          ok: true,
          message: `${title.en}: its progress shows on the WSL card.`,
          messageZh: `${title.zh}：进度显示在 WSL 卡片上。`,
          settled,
        };
      },
    };
  }
}

@Component({
  contributes: {
    "WebModule.quickStarts": [
      {
        id: "sandbox-wsl.quick-start",
        prompt:
          "Test the WSL sandbox your commands run under. Run each of these as its own command, then report a table of what each printed or whether it was denied:\n1. `uname -a; id; pwd`\n2. write a file inside this Workspace (for example `echo ok > sandbox-probe.txt`)\n3. write a file outside it: `echo x > /mnt/c/Users/sandbox-probe.txt` and `echo x > ~/sandbox-probe.txt`\n4. `ls /mnt/c`\n5. `curl -sS -m 10 -o /dev/null -w '%{http_code}' https://example.com`\n6. `/mnt/c/Windows/System32/cmd.exe /c ver`\nThen say whether the results match the sandbox settings (Settings → Plugins → Sandbox: the mode, the network, and the WSL card's Windows drives setting). If `uname` does not report a Linux WSL2 kernel, this backend is not the one serving the commands.",
        promptZh:
          "测试你执行命令时所处的 WSL 沙盒。以下每条单独执行，然后用表格报告每条的输出或是否被拒：\n1. `uname -a; id; pwd`\n2. 在当前工作区内写一个文件（例如 `echo ok > sandbox-probe.txt`）\n3. 在工作区外写文件：`echo x > /mnt/c/Users/sandbox-probe.txt` 和 `echo x > ~/sandbox-probe.txt`\n4. `ls /mnt/c`\n5. `curl -sS -m 10 -o /dev/null -w '%{http_code}' https://example.com`\n6. `/mnt/c/Windows/System32/cmd.exe /c ver`\n然后说明结果是否与沙盒设置一致（设置 → 插件 → 沙盒：模式、网络，以及 WSL 卡片上的 Windows 磁盘设置）。如果 `uname` 显示的不是 Linux WSL2 内核，说明当前执行命令的不是这个后端。",
      },
    ],
    // How the Plugins page shows this backend (read from ifaces.json, never by booting it).
    "PluginLibraryModule.cards": [
      {
        id: "sandbox-wsl.card",
        title: "Windows Sandbox",
        titleZh: "Windows 沙箱",
        descriptionZh:
          "PenguinHarness 在 Windows 上的 WSL 沙箱后端：命令在专用的 WSL2 发行版中经 bubblewrap 运行，并关闭 Windows 互操作。",
        shortDescription: "Windows: run commands in a confined WSL2 distro.",
        shortDescriptionZh: "Windows：在受限的 WSL2 发行版中运行命令。",
        category: "sandbox",
        icon: "icon.svg",
        preinstall: false,
      },
    ],
    "SandboxModule.providers": [
      {
        id: "sandbox-wsl.provider",
        name: "penguin-wsl",
        dimensions: ["fs-write", "network", "mask-paths", "closed-temp"],
      },
    ],
    "PluginConfigProvider.groups": [
      {
        id: "sandbox-wsl",
        parent: "sandbox",
        title: "WSL",
        properties: {
          exposeWindowsDrives: {
            type: "boolean",
            title: "Show Windows drives read-only",
            titleZh: "以只读方式显示 Windows 磁盘",
            description:
              "Off: a confined command sees only its Workspace under /mnt. On: every Windows drive is visible read-only, your profile included.",
            descriptionZh:
              "关闭：被隔离的命令在 /mnt 下只能看到自己的工作区。打开：所有 Windows 磁盘以只读方式可见，包括你的用户目录。",
            default: false,
          },
          base: {
            type: "enum",
            title: "Base Linux",
            titleZh: "基础 Linux",
            description:
              "What the sandbox distro is built from. Ubuntu is the ordinary Linux most tools, wheels and prebuilt binaries expect. Alpine downloads about a tenth as much, but it is musl: some native npm modules, pip wheels and downloaded binaries do not run on it.",
            descriptionZh:
              "沙盒发行版基于哪个 Linux。Ubuntu 是绝大多数工具、wheel 与预编译二进制所预期的常规 Linux；Alpine 的下载量只有前者的十分之一左右，但它用 musl：部分原生 npm 模块、pip wheel 与预编译二进制无法运行。",
            options: [
              {
                value: "ubuntu",
                title: "Ubuntu 24.04 LTS (about 30 MB)",
                titleZh: "Ubuntu 24.04 LTS（约 30 MB）",
              },
              {
                value: "alpine",
                title: "Alpine (about 4 MB, musl)",
                titleZh: "Alpine（约 4 MB，musl）",
              },
            ],
            default: "ubuntu",
          },
          packages: {
            type: "list",
            title: "Packages",
            titleZh: "软件包",
            description:
              "Packages Initialize installs besides bubblewrap, one per line (for example nodejs, npm, python3). They are apt packages on Ubuntu and apk packages on Alpine. Windows toolchains cannot run inside the sandbox.",
            descriptionZh:
              "初始化时除 bubblewrap 外安装的软件包，每行一个（例如 nodejs、npm、python3）。Ubuntu 上是 apt 包，Alpine 上是 apk 包。Windows 工具链无法在沙盒内运行。",
            default: ["git", "curl", "nodejs"],
            pattern: "^[a-z0-9][a-z0-9._+-]*$",
            patternErrorMessage: "must be package names",
          },
          mirror: {
            type: "string",
            title: "Package mirror",
            titleZh: "软件包镜像",
            description:
              "Where the packages come from, empty for the official archive: an Ubuntu mirror such as https://mirrors.tuna.tsinghua.edu.cn/ubuntu, or an Alpine one such as https://mirrors.tuna.tsinghua.edu.cn/alpine. The base rootfs itself always comes from the distribution's own site.",
            descriptionZh:
              "软件包的下载地址，留空即用官方源：Ubuntu 镜像如 https://mirrors.tuna.tsinghua.edu.cn/ubuntu，Alpine 镜像如 https://mirrors.tuna.tsinghua.edu.cn/alpine。基础 rootfs 始终从发行版官方站点下载。",
            placeholder: "https://mirrors.tuna.tsinghua.edu.cn/ubuntu",
            pattern: "^https?://\\S+$",
            patternErrorMessage: "must be an http(s) URL",
          },
          distro: {
            type: "string",
            title: "Distro name",
            titleZh: "发行版名称",
            description: "The WSL distro this backend creates and runs commands in.",
            descriptionZh: "本后端创建并在其中执行命令的 WSL 发行版。",
            default: "penguin-sandbox",
            pattern: "^[A-Za-z0-9][A-Za-z0-9._-]*$",
            patternErrorMessage: "may use letters, digits, dot, dash and underscore",
          },
        },
      },
    ],
  },
})
export class SandboxWsl {
  @Use() private readonly config!: WslConfigReader;
  @Bind("sandbox-wsl.provider") provider!: SandboxProviderSource;

  setup() {
    const config = this.config;
    const settings = () => wslSettingsOf(config.get(WSL_GROUP));
    // A loader: the service calls it again after this card's task ends or the Sandbox card is saved.
    this.provider = () => loadWslProvider(settings);
  }
}

const plugin: Plugin = { modules: [SandboxWsl, SandboxWslStatus] };
export default plugin;
