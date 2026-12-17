import { Fragment, useState } from "react";
import type { AppCenterShortcut } from "@prismshadow/penguin-library-workbench";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
  Skeleton,
  Spinner,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import { api, S, toastApiError } from "@prismshadow/penguin-web/internal";

import { appKeyOf, type LocatedShortcut } from "./arrangement";
import { useAppCenter } from "./use-app-center";
import type { DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

export function HiddenWorkbenchesDialog({
  open = true,
  onOpenChangeComplete,
  projectId,
  agentIds,
  titleOf,
  onRestored,
  onClose,
}: {
  projectId: string;
  agentIds: string;
  titleOf: (shortcut: AppCenterShortcut) => string;
  onRestored: (machineId?: string) => void;
  onClose: () => void;
} & DialogPresenceProps) {
  const { shortcuts, error, reload, refreshMachine, unavailableMachines, retryFailures } =
    useAppCenter(projectId, agentIds, true);
  const [saving, setSaving] = useState<string | null>(null);
  async function restore(app: LocatedShortcut) {
    setSaving(appKeyOf(app));
    try {
      await api.setWorkbenchAppCenter(
        projectId,
        app.agentId,
        app.workbenchId,
        true,
        app.machineId ?? null,
      );
      refreshMachine(app.machineId);
      onRestored(app.machineId);
    } catch (error) {
      toastApiError(error);
    } finally {
      setSaving(null);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{S.appCenter.hiddenWorkbenches}</DialogTitle>
        </DialogHeader>
        {error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{error}</AlertDescription>
            <AlertAction>
              <Button size="sm" variant="outline" onClick={reload}>
                {S.workbenches.retryHistory}
              </Button>
            </AlertAction>
          </Alert>
        )}
        {unavailableMachines.length > 0 && (
          <Alert variant="warning">
            <TriangleAlertIcon />
            <AlertDescription>
              {S.appCenter.machinesOffline(unavailableMachines.join(", "))}
            </AlertDescription>
            {retryFailures && (
              <AlertAction>
                <Button size="sm" variant="outline" onClick={retryFailures}>
                  {S.workbenches.retryHistory}
                </Button>
              </AlertAction>
            )}
          </Alert>
        )}
        {shortcuts === null ? (
          !error && (
            <div role="status" aria-label={S.appCenter.loading} className="flex flex-col gap-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          )
        ) : shortcuts.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyDescription>{S.appCenter.noHiddenWorkbenches}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ItemGroup className="rounded-lg border">
            {shortcuts.map((app, i) => (
              <Fragment key={appKeyOf(app)}>
                {i > 0 && <ItemSeparator />}
                <Item size="sm">
                  <ItemContent>
                    <ItemTitle className="break-words">{titleOf(app)}</ItemTitle>
                    <ItemDescription>
                      {[app.agentName, app.machineLabel].filter(Boolean).join(" · ")}
                    </ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={app.unavailable || saving !== null}
                      onClick={() => void restore(app)}
                    >
                      {saving === appKeyOf(app) && <Spinner />}
                      {S.appCenter.restoreWorkbench}
                    </Button>
                  </ItemActions>
                </Item>
              </Fragment>
            ))}
          </ItemGroup>
        )}
      </DialogContent>
    </Dialog>
  );
}
