import { useEffect, useState } from "react";
import { GlobeIcon, XIcon } from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Button,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import type { BuiltinBrowserTab } from "@prismshadow/penguin-server/api";
import { apiErrorText, type SessionWorkbenchScope } from "@prismshadow/penguin-web-plugin";
import { listManagedPages, openManagedPage, closeManagedPage } from "./api";
import { S } from "./strings";

/**
 * Kit parts: the address form (`Input` + `Button`), the pages as an `ItemGroup` with a close
 * action each, failures as `Alert`s.
 *
 * The native guests live in the desktop app this server runs in. A window that cannot host them
 * (a browser tab on the same server) lists and controls the Session's group here.
 */
export function ManagedBrowserPages({
  scope,
  active,
}: {
  scope: SessionWorkbenchScope;
  active: boolean;
}) {
  const { projectId, sessionId, machineId } = scope;
  const [tabs, setTabs] = useState<BuiltinBrowserTab[] | null>(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [address, setAddress] = useState("");
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const result = await listManagedPages({ projectId, sessionId, machineId });
        if (alive) {
          setTabs(result.tabs);
          setError("");
          timer = setTimeout(() => void refresh(), 3000);
        }
      } catch (err) {
        if (alive) setError(apiErrorText(err));
      }
    };
    void refresh();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [sessionId, projectId, machineId, active, revision]);

  const change = async (tab?: BuiltinBrowserTab) => {
    setSaving(true);
    setActionError("");
    try {
      if (tab) await closeManagedPage(scope, tab.id);
      else {
        await openManagedPage(scope, address.trim());
        // Emptied only of what was sent: more may have been typed while it was on its way.
        setAddress((typed) => (typed === address ? "" : typed));
      }
    } catch (err) {
      setActionError(apiErrorText(err));
    } finally {
      setSaving(false);
      setRevision((current) => current + 1);
    }
  };
  return (
    <div className="flex h-full min-w-0 flex-col gap-3 overflow-y-auto p-3">
      <p className="text-sm text-muted-foreground">{S.builtinBrowser.machinePages}</p>
      <form
        className="flex min-w-0 flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!saving && tabs !== null && !error) void change();
        }}
      >
        <Input
          className="min-w-0 flex-1"
          aria-label={S.builtinBrowser.address}
          placeholder={S.builtinBrowser.addressPlaceholder}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
        />
        <Button type="submit" disabled={saving || tabs === null || !!error}>
          {S.builtinBrowser.newTab}
        </Button>
      </form>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
          <AlertAction>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setRevision((current) => current + 1)}
            >
              {S.builtinBrowser.reload}
            </Button>
          </AlertAction>
        </Alert>
      )}
      {actionError && (
        <Alert variant="destructive">
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}
      {tabs === null && !error && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden />
          {S.common.loading}
        </p>
      )}
      {tabs !== null && tabs.length > 0 && (
        <ItemGroup aria-label={S.builtinBrowser.panelTitle}>
          {tabs.map((tab) => {
            const display = tab.title || tab.url;
            return (
              <Item key={tab.id} size="sm" variant="outline">
                <ItemMedia variant="icon">
                  <GlobeIcon />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>{display}</ItemTitle>
                  {display !== tab.url && (
                    <ItemDescription className="wrap-anywhere">{tab.url}</ItemDescription>
                  )}
                </ItemContent>
                <ItemActions>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={saving}
                          aria-label={`${S.builtinBrowser.closeTab} · ${display}`}
                          onClick={() => void change(tab)}
                        />
                      }
                    >
                      <XIcon />
                    </TooltipTrigger>
                    <TooltipContent>{S.builtinBrowser.closeTab}</TooltipContent>
                  </Tooltip>
                </ItemActions>
              </Item>
            );
          })}
        </ItemGroup>
      )}
    </div>
  );
}
