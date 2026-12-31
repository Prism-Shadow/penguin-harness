/** The download page's second half: installing from the command line, then the two ways to start. */
import { useState } from "react";
import type { ReactNode } from "react";
import { S } from "../lib/strings";
import {
  CLI_INSTALLERS,
  GITHUB_LATEST_DOWNLOAD,
  INSTALL_CMD,
  INSTALL_CMD_WINDOWS,
  OFFLINE_INSTALL_CMDS,
} from "../lib/links";
import { Section } from "../components/section";
import { CodeCard } from "../components/code-card";
import { DownloadIcon, MonitorIcon, PlayIcon } from "../components/icons";

type LaunchMode = "web" | "cli";
type InstallOs = "linux" | "macos" | "windows";

const LAUNCH_MODES: Array<{ id: LaunchMode; icon: typeof MonitorIcon }> = [
  { id: "web", icon: MonitorIcon },
  { id: "cli", icon: PlayIcon },
];

function NumberedItem({ index, children }: { index: number; children: ReactNode }) {
  return (
    <li className="flex gap-3 text-sm leading-6 text-gray-600 dark:text-gray-300">
      <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-900 text-xs font-semibold text-white dark:bg-gray-100 dark:text-gray-900">
        {index}
      </span>
      <span>{children}</span>
    </li>
  );
}

export function CommandLine() {
  const [launchMode, setLaunchMode] = useState<LaunchMode>("web");
  const [os, setOs] = useState<InstallOs>("linux");

  const launchLabel: Record<LaunchMode, string> = {
    web: S.commandLine.tabs.web,
    cli: S.commandLine.tabs.cli,
  };
  const choiceBtn = (active: boolean) =>
    `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
      active
        ? "bg-gray-900 text-white shadow-sm dark:bg-gray-100 dark:text-gray-900"
        : "text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
    }`;
  const osBtn = (active: boolean) =>
    `rounded px-3 py-1.5 text-xs font-medium transition-colors ${
      active
        ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
        : "text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
    }`;

  const installCommand = os === "windows" ? INSTALL_CMD_WINDOWS : INSTALL_CMD;

  return (
    <Section id="cli" title={S.commandLine.title}>
      <div className="mx-auto max-w-4xl">
        <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm sm:p-8 dark:border-gray-800 dark:bg-gray-900">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-xl">
              <h3 className="text-xl font-semibold tracking-tight">
                {S.commandLine.install.title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-gray-600 dark:text-gray-400">
                {S.commandLine.install.desc}
              </p>
            </div>
            <div
              className="inline-flex w-fit gap-1 rounded-lg border border-gray-200 bg-gray-50 p-1 dark:border-gray-800 dark:bg-gray-950"
              role="tablist"
              aria-label={S.commandLine.install.osLabel}
            >
              {(["linux", "macos", "windows"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={os === key}
                  className={osBtn(os === key)}
                  onClick={() => setOs(key)}
                >
                  {S.install[key]}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-6">
            <h4 className="text-sm font-semibold tracking-tight">
              {S.commandLine.install.onlineTitle}
            </h4>
            <CodeCard
              code={installCommand}
              label={os === "windows" ? "PowerShell" : "curl | sh"}
              className="mt-3"
            />
          </div>

          <div className="mt-6 rounded-xl bg-gray-50 p-4 dark:bg-gray-950">
            <h4 className="text-sm font-semibold tracking-tight">
              {S.commandLine.install.offlineTitle}
            </h4>
            <p className="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">
              {S.commandLine.install.offlineDesc}
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {CLI_INSTALLERS[os].map(({ file, variant }) => (
                <a
                  key={file}
                  href={`${GITHUB_LATEST_DOWNLOAD}/${file}`}
                  className="flex min-w-0 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-left transition-colors hover:border-gray-300 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-900 dark:hover:border-gray-700 dark:hover:bg-gray-800"
                >
                  <DownloadIcon className="h-4 w-4 shrink-0" />
                  <span className="min-w-0">
                    <strong className="block text-xs font-semibold">{variant}</strong>
                    <span className="block truncate font-mono text-xs text-gray-500 dark:text-gray-400">
                      {file}
                    </span>
                  </span>
                </a>
              ))}
            </div>
            <details className="mt-3 text-xs">
              <summary className="cursor-default font-medium text-brand-700 dark:text-brand-300">
                {S.commandLine.install.offlineCommand}
              </summary>
              <CodeCard
                code={OFFLINE_INSTALL_CMDS[os]}
                label={os === "windows" ? "PowerShell" : "shell"}
                className="mt-3"
              />
            </details>
          </div>
        </div>

        <div className="mt-10">
          <h3 className="mb-4 text-lg font-semibold tracking-tight">
            {S.commandLine.chooseLaunch}
          </h3>
          <div
            className="grid grid-cols-2 gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
            role="tablist"
            aria-label={S.commandLine.chooseLaunch}
          >
            {LAUNCH_MODES.map(({ id, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={launchMode === id}
                className={choiceBtn(launchMode === id)}
                onClick={() => setLaunchMode(id)}
              >
                <Icon className="h-4 w-4" />
                {launchLabel[id]}
              </button>
            ))}
          </div>
        </div>

        <div
          role="tabpanel"
          key={launchMode}
          className="anim-fade mt-5 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900"
        >
          {launchMode === "web" ? (
            <div className="grid gap-8 p-6 sm:p-8 md:grid-cols-[0.9fr_1.1fr] md:items-center">
              <div>
                <h3 className="text-xl font-semibold tracking-tight">{S.commandLine.web.title}</h3>
                <p className="mt-2 text-sm leading-6 text-gray-600 dark:text-gray-400">
                  {S.commandLine.web.desc}
                </p>
                <ol className="mt-5 grid gap-3">
                  {S.commandLine.web.steps.map((step, index) => (
                    <NumberedItem key={step} index={index + 1}>
                      {step}
                    </NumberedItem>
                  ))}
                </ol>
              </div>
              <CodeCard code={S.commandLine.web.command} label="penguin web" />
            </div>
          ) : (
            <div className="grid gap-8 p-6 sm:p-8 md:grid-cols-[0.9fr_1.1fr] md:items-center">
              <div>
                <h3 className="text-xl font-semibold tracking-tight">{S.commandLine.cli.title}</h3>
                <p className="mt-2 text-sm leading-6 text-gray-600 dark:text-gray-400">
                  {S.commandLine.cli.desc}
                </p>
                <p className="mt-5 text-xs leading-5 text-gray-500 dark:text-gray-400">
                  {S.commandLine.localNote}
                </p>
              </div>
              <CodeCard code={S.commandLine.cli.command} label="penguin" />
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}
