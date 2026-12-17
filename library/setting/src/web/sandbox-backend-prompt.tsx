/**
 * The question the Sandbox card asks when its switch is turned on and the machine has no
 * sandbox backend for its OS: uses the unified PluginBatchInstallModal rendered inline inside the
 * Settings focus scope (`inlinePortal`) so keyboard users can reach every control with Tab.
 */
import { S, type InstallStage, type FailedPluginDownload } from "@prismshadow/penguin-web/internal";
import {
  PluginBatchInstallModal,
  type BatchCompleteSummary,
  type BatchInstallResult,
  type BatchPluginItem,
} from "@prismshadow/penguin-web/internal-hub";

export function SandboxBackendPrompt({
  jobId,
  pkgs,
  machineId,
  machineName,
  runInstall,
  onConfirm,
  onRunningChange,
  onOpenSources,
  onConfigureWithAi,
  onComplete,
  onClose,
}: {
  /** Stable job id for the offered batch. */
  jobId?: string | undefined;
  /** The packages to offer, installed together; null keeps the dialog closed. */
  pkgs: readonly string[] | null;
  /** Target machine id (null/undefined for this server). */
  machineId?: string | null | undefined;
  /** The machine the card is editing, as the picker names it. */
  machineName: string;
  runInstall: (
    pkg: string,
    callbacks: {
      onProgress: (received: number, total: number | null) => void;
      onStage: (stage: InstallStage) => void;
      onRun?: (run: { cancellable: boolean }) => void;
      signal?: AbortSignal;
    },
  ) => Promise<BatchInstallResult>;
  onConfirm?: ((opts: { dontAskAgain: boolean }) => void) | undefined;
  onRunningChange?: ((running: boolean) => void) | undefined;
  onOpenSources?: ((failed: readonly FailedPluginDownload[]) => void) | undefined;
  onConfigureWithAi?: ((failed: readonly FailedPluginDownload[]) => void) | undefined;
  onComplete?: (result: BatchCompleteSummary) => void;
  onClose: (dontAskAgain: boolean) => void;
}) {
  if (pkgs === null) return null;
  const P = S.settings.sandboxBackendPrompt;
  const items: BatchPluginItem[] = pkgs.map((pkg) => ({
    specifier: pkg,
    title: pkg,
    ...(machineId !== null && machineId !== undefined ? { machineId } : {}),
    machineLabel: machineName,
    pluginHref: `/plugins?plugin=${encodeURIComponent(pkg)}`,
    reasons: [{ kind: "feature", label: S.settings.sandboxTitle }],
  }));
  return (
    <PluginBatchInstallModal
      open
      inlinePortal
      jobId={jobId}
      title={P.title}
      machineLabel={machineName}
      impactNote={P.cost}
      dontAskLabel={P.dontAsk}
      items={items}
      runInstall={(item, callbacks) => runInstall(item.specifier, callbacks)}
      onConfirm={onConfirm}
      onRunningChange={onRunningChange}
      onOpenSources={onOpenSources}
      onConfigureWithAi={onConfigureWithAi}
      onComplete={onComplete}
      onClose={(opts) => onClose(opts?.dontAskAgain === true)}
    />
  );
}
