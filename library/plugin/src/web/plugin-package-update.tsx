import { useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  Button,
  Spinner,
} from "@prismshadow/penguin-kit";
import { toastInfo, toastSuccess } from "@prismshadow/penguin-ui";
import { RotateCwIcon } from "lucide-react";
import type { PluginIndexEntry } from "@prismshadow/penguin-library-plugin/types";
import * as api from "@prismshadow/penguin-web/internal";
import {
  notifyPluginsChanged,
  S,
  apiErrorText,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { InstallProgress } from "./install-bar";
import { installAmount, installPlan, installStepWords } from "./install-progress";
import {
  INDEX_KEY,
  LIBRARY_KEY,
  installedPlugins,
  installedPluginsKey,
  pluginIndex,
  pluginLibrary,
} from "./plugin-reads";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** The registry selected this release and checked that it can update this installed package. */
export function packageUpdate(entry: PluginIndexEntry | undefined) {
  const installed = entry?.localInstall;
  if (!entry || !installed?.updateAvailable) return null;
  return {
    specifier: entry.name,
    from: installed.version,
    to: entry.version,
    libraryOnly: installed.libraryOnly,
  };
}

export type PackageUpdate = NonNullable<ReturnType<typeof packageUpdate>>;

/**
 * Updates the downloaded package on this server; Agent copies have their own overwrite
 * confirmation. While the server can still stop the update, Cancel cancels it (05 「中途取消」):
 * the server rolls back and the old version stays; past its commit point Cancel is the plain
 * words 「正在完成…」.
 */
export function PackageUpdateDialog({
  open = true,
  onOpenChangeComplete,
  projectId,
  title,
  release,
  onClose,
  onUpdated,
}: {
  projectId: string;
  title: string;
  release: PackageUpdate;
  onClose: () => void;
  onUpdated?: () => void;
} & DialogPresenceProps) {
  const writing = useRef(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ received: number; total: number | null } | null>(null);
  const [stage, setStage] = useState<api.InstallStage | null>(null);
  /** The update's run: whether the server can still stop it (null until it says), and a cancel on its way. */
  const [run, setRun] = useState<{ cancellable: boolean | null; cancelling: boolean }>({
    cancellable: null,
    cancelling: false,
  });
  const stop = useRef<AbortController | null>(null);
  const update = async () => {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setProgress(null);
    setStage(null);
    setRun({ cancellable: null, cancelling: false });
    stop.current = new AbortController();
    try {
      // An unscoped install would change the Project's deployment on its other machines.
      const { machineId } = await api.getInstalledPlugins(projectId, null);
      const result = await api.installPluginStream(
        projectId,
        `${release.specifier}@${release.to}`,
        machineId,
        (received, total) => setProgress({ received, total }),
        (next) => {
          setProgress(null);
          setStage(next);
        },
        undefined,
        {
          run: api.newInstallRun(),
          onRun: ({ cancellable }) => setRun((r) => ({ ...r, cancellable })),
          signal: stop.current.signal,
        },
      );
      installedPlugins.accept(installedPluginsKey(projectId, null), result);
      pluginLibrary.invalidate(LIBRARY_KEY);
      pluginIndex.invalidate(INDEX_KEY);
      notifyPluginsChanged(projectId);
      const row = result.plugins.find((plugin) => plugin.specifier === release.specifier);
      const reason = row?.error ?? row?.unsatisfied?.reason;
      if (reason) {
        toastApiError(new Error(reason), {
          what: "an updated plugin could not load",
          text: S.plugins.deploymentFailedToast(title, reason),
        });
        onUpdated?.();
        onClose();
        return;
      }
      if (result.loading) toastSuccess(S.plugins.installModel.loadingToast(title));
      else toastSuccess(S.plugins.packageUpdated(title, release.to));
      onUpdated?.();
      onClose();
    } catch (error) {
      if (api.isInstallCancelled(error)) {
        // Rolled back: the old version is still the one installed.
        toastInfo(S.plugins.packageUpdateCancelled(title, release.from));
        onClose();
        return;
      }
      toastApiError(error, {
        what: "a plugin package could not be updated",
        text: S.plugins.packageUpdateFailed(title, apiErrorText(error)),
      });
    } finally {
      writing.current = false;
      setBusy(false);
    }
  };
  // An update is the same server install: the same stages, with no Agents to choose after it.
  const plan = installPlan({
    server: "install",
    modules: release.libraryOnly ? false : null,
    agents: false,
  });
  return (
    <AlertDialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open && !writing.current) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <RotateCwIcon />
          </AlertDialogMedia>
          <AlertDialogTitle>{S.plugins.updatePackageTo(release.to)}</AlertDialogTitle>
          <AlertDialogDescription>
            {S.plugins.packageUpdateBody(title, release.from, release.to)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {!release.libraryOnly && (
          <p className="text-sm text-muted-foreground">{S.plugins.applyConfirmWarning(true)}</p>
        )}
        {busy && (
          <div className="space-y-2 text-sm" role="status">
            <InstallProgress
              plan={plan}
              phase="running"
              stage={stage}
              progress={progress}
              label={S.plugins.installModel.progressLabel(title)}
              valueText={installStepWords(progress, stage)}
            />
            <p className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 break-words">{installStepWords(progress, stage)}</span>
              {installAmount(progress) !== null && (
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {installAmount(progress)}
                </span>
              )}
            </p>
          </div>
        )}
        <AlertDialogFooter>
          {busy ? (
            // While the update runs, Cancel stops it when the server still can (it rolls back);
            // past its commit point the button only says that it is finishing.
            <Button
              variant="outline"
              disabled={run.cancellable !== true || run.cancelling}
              onClick={() => {
                setRun((r) => ({ ...r, cancelling: true }));
                stop.current?.abort();
              }}
            >
              {run.cancelling
                ? S.plugins.installModel.cancelling
                : run.cancellable === false
                  ? S.plugins.installModel.finishing
                  : S.common.cancel}
            </Button>
          ) : (
            <AlertDialogCancel variant="outline">{S.common.cancel}</AlertDialogCancel>
          )}
          <AlertDialogAction disabled={busy} onClick={() => void update()}>
            {busy && <Spinner />}
            {S.skills.updateAction}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
