/**
 * Installing from the command line: the one-line command for a system, its offline packages, and
 * the two ways to start afterwards. The download page shows it as a section of its own (`#cli`),
 * the home page as one of its ways to install.
 */
import { useState } from "react";
import { S } from "../../lib/strings";
import {
  CLI_INSTALLERS,
  INSTALL_CMD,
  INSTALL_CMD_WINDOWS,
  OFFLINE_INSTALL_CMDS,
} from "../../lib/links";
import { detectPlatform } from "../../lib/platform";
import { releaseFileUrl } from "../../lib/use-download-source";
import type { DownloadSourceState } from "../../lib/use-download-source";
import { CodeCard } from "../../components/code-card";
import { DownloadIcon } from "../../components/icons";
import { Section } from "../../components/section";
import { Choice, Steps } from "./parts";

export type LaunchMode = "web" | "cli";
const SYSTEMS = ["linux", "macos", "windows"] as const;
type System = (typeof SYSTEMS)[number];

const systemHere = (): System =>
  (({ mac: "macos", windows: "windows", linux: "linux" }) as const)[detectPlatform() ?? "linux"];

function InstallCommand({ release }: { release: DownloadSourceState }) {
  const T = S.commandLine.install;
  const [system, setSystem] = useState(systemHere);
  const shell = system === "windows" ? "PowerShell" : "shell";
  return (
    <div className="min-w-0">
      <h3 className="text-lg font-semibold tracking-tight">{T.title}</h3>
      <p className="mt-2 text-sm leading-6 text-pretty text-gray-600 dark:text-gray-400">
        {T.desc}
      </p>
      <Choice
        label={T.osLabel}
        options={SYSTEMS.map((id) => ({ id, name: S.install[id] }))}
        chosen={system}
        onChoose={setSystem}
        className="mt-5"
      />
      <CodeCard
        code={system === "windows" ? INSTALL_CMD_WINDOWS : INSTALL_CMD}
        label={shell}
        className="mt-4"
      />
      <h4 className="mt-6 text-sm font-semibold">{T.offlineTitle}</h4>
      <p className="mt-1 text-sm leading-6 text-gray-600 dark:text-gray-400">{T.offlineDesc}</p>
      <ul className="mt-3 border-t border-gray-200 dark:border-gray-800">
        {CLI_INSTALLERS[system].map(({ file, variant }) => (
          <li key={file} className="border-b border-gray-200 dark:border-gray-800">
            <a
              href={releaseFileUrl(release.source ?? "github", release.mirror, file)}
              className="flex min-h-11 min-w-0 items-center gap-3 text-sm transition-colors hover:text-brand-700 dark:hover:text-brand-300"
            >
              <DownloadIcon className="h-4 w-4 shrink-0" />
              <span className="shrink-0 font-medium">{variant}</span>
              <span className="ml-auto truncate font-mono text-xs text-gray-500 dark:text-gray-400">
                {file}
              </span>
            </a>
          </li>
        ))}
      </ul>
      <details className="mt-3 text-sm">
        <summary className="cursor-default py-1 font-medium text-brand-700 dark:text-brand-300">
          {T.offlineCommand}
        </summary>
        <CodeCard code={OFFLINE_INSTALL_CMDS[system]} label={shell} className="mt-3" />
      </details>
    </div>
  );
}

function Launch({ start }: { start: LaunchMode }) {
  const T = S.commandLine;
  const [mode, setMode] = useState(start);
  return (
    <div className="min-w-0">
      <h3 className="text-lg font-semibold tracking-tight">{T[mode].title}</h3>
      <p className="mt-2 text-sm leading-6 text-pretty text-gray-600 dark:text-gray-400">
        {T[mode].desc}
      </p>
      <Choice
        label={T.chooseLaunch}
        options={(["web", "cli"] as const).map((id) => ({ id, name: T.tabs[id] }))}
        chosen={mode}
        onChoose={setMode}
        className="mt-5"
      />
      <CodeCard code={T[mode].command} label="penguin" className="mt-4" />
      {mode === "web" && <Steps steps={T.web.steps} className="mt-6" />}
      <p className="mt-4 text-sm leading-6 text-gray-600 dark:text-gray-400">{T.localNote}</p>
    </div>
  );
}

export function CommandLineGuide({
  release,
  start = "web",
}: {
  release: DownloadSourceState;
  start?: LaunchMode;
}) {
  return (
    <div className="grid gap-x-12 gap-y-12 lg:grid-cols-2">
      <InstallCommand release={release} />
      <Launch key={start} start={start} />
    </div>
  );
}

export function CommandLine({ release }: { release: DownloadSourceState }) {
  return (
    <Section id="cli" title={S.commandLine.title} lead={S.commandLine.lead}>
      <CommandLineGuide release={release} />
    </Section>
  );
}
