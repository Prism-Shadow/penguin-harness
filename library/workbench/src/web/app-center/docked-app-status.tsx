/**
 * An app's tab in a conversation's panel while its window is not up: that the app is opening, or
 * that the App Center has no such app (removed or hidden since the tab was left), with the way to
 * the App Center. A tab brought back by a reload stays and says so; its × closes it.
 */
import { Button } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";

export function DockedAppStatus({ gone, onAppCenter }: { gone: boolean; onAppCenter: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-sm text-fg-muted">
      <p role="status">{gone ? S.appCenter.appGone : S.workbenches.loadingPage}</p>
      {gone && (
        <Button size="sm" onClick={onAppCenter}>
          {S.dock.openAppCenter}
        </Button>
      )}
    </div>
  );
}
