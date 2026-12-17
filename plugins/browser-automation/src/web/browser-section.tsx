/**
 * Settings › Personal › Browser: the user's agent browser, a page this feature contributes to the
 * Settings dialog (`SettingsModule.sections`). Kit parts: a horizontal `Field` with a `Segmented`
 * for the backend, a `FieldSet` holding the paired Chromes as an `ItemGroup` (a Badge for the
 * state, Revoke at the row's end), the kit `AlertDialog` before a revoke.
 *
 * - Which browser the agents drive, Built-in or System Chrome — only in the desktop app, where
 *   the server offers both (GET /backend's `choices`). It applies on the click, like the Browser
 *   panel's own choice; an agent at work refuses it with a toast.
 * - "Let me use the browser while the Agent drives" (off by default): off, the page ignores the
 *   user's clicks, scrolling and keys while an agent's turn holds it, until they take control. It
 *   applies on the click, to the turns already under way too; an agent's token cannot write it.
 * - Open links in: the in-app browser (the default) or the system browser — only in a desktop
 *   window that shows the built-in browser, the one place a link click can open in it. It too
 *   applies on the click, and a refusal puts the stored choice back.
 * - The Chromes paired to the account: the extension's name, its version, when it was last
 *   connected, and a dot for whether it is connected now. Revoke asks first — the agents lose
 *   that Chrome and it has to be paired again — and the list follows the server's word on the
 *   user's Chrome as it arrives.
 * - Connect another Chrome (Connect your Chrome while none is paired): the pairing dialog. While
 *   the admin's switch is off a line says so instead.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type {
  BrowserBackend,
  BrowserBackendResponse,
  BrowserExtensionRecord,
  BrowserExtensionsResponse,
} from "@prismshadow/penguin-server/api";
import {
  Badge,
  Button,
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  Segmented,
  SegmentedItem,
  Skeleton,
} from "@prismshadow/penguin-kit";
import { toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "./api";
import { apiErrorText, formatDateTime, toastApiError } from "@prismshadow/penguin-web-plugin";
import { S } from "./strings";
import { setBrowserLinks, switchBrowserBackend } from "./browser-actions";
import { browserState, subscribeBrowser } from "./browser-store";
import { PairingDialog } from "./pairing-dialog";
import { ConfirmDialog, SwitchField } from "./browser-kit";

/** Forgets a paired Chrome on the server; true once it is gone. Reached only through the confirm. */
const revokeChrome = async (record: BrowserExtensionRecord): Promise<boolean> => {
  try {
    await api.revokeBrowserExtension(record.id);
  } catch (err) {
    toastApiError(err, { text: S.browserSettings.revokeFailed(apiErrorText(err)) });
    return false;
  }
  toastSuccess(S.browserSettings.revoked(record.name));
  return true;
};

/**
 * The question before a revoke: the danger tone, the Chrome by name, and what follows — the
 * agents lose it and it must be paired again. Open while `record` is set.
 */
export function RevokeConfirm({
  record,
  onClose,
  onRevoked,
}: {
  record: BrowserExtensionRecord | null;
  onClose: () => void;
  onRevoked: () => void;
}) {
  return (
    <ConfirmDialog
      open={record !== null}
      title={S.browserSettings.revokeTitle}
      onClose={onClose}
      onConfirm={() => {
        if (record === null) return;
        onClose();
        void revokeChrome(record).then((gone) => {
          if (gone) onRevoked();
        });
      }}
      confirmLabel={S.browserSettings.revoke}
      cancelLabel={S.common.cancel}
    >
      {record !== null ? S.browserSettings.revokeBody(record.name) : ""}
    </ConfirmDialog>
  );
}

/**
 * The paired Chromes, one ruled row each: the state dot and the name, the version and when it
 * was last connected under it, Revoke at the end (which only asks). Null while loading.
 */
export function PairedChromes({
  list,
  onRevoke,
}: {
  list: BrowserExtensionsResponse | null;
  onRevoke: (record: BrowserExtensionRecord) => void;
}) {
  if (list === null) return null;
  return (
    <FieldSet className="min-w-0">
      <FieldLegend variant="label">{S.browserSettings.paired}</FieldLegend>
      {list.paired.length === 0 ? (
        <FieldDescription>{S.browserSettings.pairedNone}</FieldDescription>
      ) : (
        <ItemGroup>
          {list.paired.map((record) => (
            <Item key={record.id} variant="outline" size="sm">
              <ItemContent>
                <ItemTitle data-testid="paired-chrome">
                  <span className="min-w-0 truncate">{record.name}</span>
                  {/* The state as a word: neither needs the person, so neither takes a colour. */}
                  <Badge variant={record.connected ? "secondary" : "outline"}>
                    {record.connected
                      ? S.browserSettings.connected
                      : S.browserSettings.notConnected}
                  </Badge>
                </ItemTitle>
                <ItemDescription>
                  {S.browserSettings.pairedLine(
                    record.version,
                    record.lastSeenAt !== null ? formatDateTime(record.lastSeenAt) : null,
                  )}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button variant="outline" size="sm" onClick={() => onRevoke(record)}>
                  {S.browserSettings.revoke}
                </Button>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}
    </FieldSet>
  );
}

/**
 * The switch for using the browser while an agent drives it, committed on the click. Absent until
 * read, and on a server too old to have it.
 */
export function UserInputRow() {
  /** What the switch shows: the stored value, or the pending one while a write is in flight. */
  const [allow, setAllow] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getBrowserUserInput()
      .then((res) => {
        if (!cancelled) setAllow(res.allowWhileDriving);
      })
      .catch(() => {
        if (!cancelled) setAllow(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (allow === null) return null;
  const change = (next: boolean) => {
    if (busy) return;
    const previous = allow;
    setAllow(next);
    setBusy(true);
    api.putBrowserUserInput(next).then(
      (res) => {
        setAllow(res.allowWhileDriving);
        setBusy(false);
      },
      (err: unknown) => {
        setAllow(previous);
        setBusy(false);
        toastApiError(err, { text: S.browserSettings.userInputFailed(apiErrorText(err)) });
      },
    );
  };
  return (
    <SwitchField
      label={S.browserSettings.allowWhileDriving}
      info={S.browserSettings.allowWhileDrivingInfo}
      checked={allow}
      onChange={change}
      disabled={busy}
    />
  );
}

export function BrowserSection() {
  const [choice, setChoice] = useState<BrowserBackendResponse | null>(null);
  const [list, setList] = useState<BrowserExtensionsResponse | null>(null);
  const [revoking, setRevoking] = useState<BrowserExtensionRecord | null>(null);
  const [pairing, setPairing] = useState(false);
  // The server's word on the user's Chrome, and the backend as this window follows it.
  const readNews = () => browserState().extension.seq;
  const readBackend = () => browserState().backend;
  const news = useSyncExternalStore(subscribeBrowser, readNews, readNews);
  const backend = useSyncExternalStore(subscribeBrowser, readBackend, readBackend);
  const readLinks = () => browserState().links;
  const readHostsPages = () => browserState().supported;
  const links = useSyncExternalStore(subscribeBrowser, readLinks, readLinks);
  const hostsPages = useSyncExternalStore(subscribeBrowser, readHostsPages, readHostsPages);

  const loadList = useCallback(() => {
    api
      .getBrowserExtensions()
      .then(setList)
      .catch((err: unknown) =>
        toastApiError(err, { text: S.browserSettings.loadFailed(apiErrorText(err)) }),
      );
  }, []);
  useEffect(() => loadList(), [loadList, news]);
  useEffect(() => {
    api
      .getBrowserBackend()
      .then(setChoice)
      .catch(() => setChoice(null));
  }, [backend]);

  const choosable =
    choice !== null && choice.choices.includes("builtin") && choice.choices.includes("chrome");
  // A link click can open in the built-in browser only in a window that shows it.
  const linksChoosable =
    hostsPages &&
    choice !== null &&
    choice.backend === "builtin" &&
    choice.choices.includes("builtin");
  const pick = (next: BrowserBackend) => {
    if (choice === null || next === choice.backend) return;
    void switchBrowserBackend(next);
  };

  return (
    <section className="flex flex-col gap-6">
      {(choosable || linksChoosable) && (
        <FieldGroup>
          {choosable && (
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel info={S.browserSettings.backendInfo}>
                  {S.browserSettings.backend}
                </FieldLabel>
              </FieldContent>
              <Segmented
                size="sm"
                aria-label={S.browserSettings.backend}
                value={choice.backend}
                onValueChange={(next) => pick(next as BrowserBackend)}
              >
                <SegmentedItem value="builtin">{S.builtinBrowser.backendBuiltin}</SegmentedItem>
                <SegmentedItem value="chrome">{S.builtinBrowser.backendChrome}</SegmentedItem>
              </Segmented>
            </Field>
          )}
          {linksChoosable && (
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel info={S.browserSettings.linksInfo}>{S.browserSettings.links}</FieldLabel>
              </FieldContent>
              <Segmented
                size="sm"
                aria-label={S.browserSettings.links}
                value={links}
                onValueChange={(next) => void setBrowserLinks(next as typeof links)}
              >
                <SegmentedItem value="builtin">{S.browserSettings.linksBuiltin}</SegmentedItem>
                <SegmentedItem value="system">{S.browserSettings.linksSystem}</SegmentedItem>
              </Segmented>
            </Field>
          )}
        </FieldGroup>
      )}
      <UserInputRow />
      {list === null ? (
        <FieldGroup className="gap-2" aria-busy>
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </FieldGroup>
      ) : (
        <PairedChromes list={list} onRevoke={setRevoking} />
      )}
      {list !== null &&
        (list.enabled ? (
          <div>
            <Button variant="outline" size="sm" onClick={() => setPairing(true)}>
              {list.paired.length === 0
                ? S.browserSettings.connectFirst
                : S.browserSettings.connectAnother}
            </Button>
          </div>
        ) : (
          <FieldDescription>{S.browserSettings.disabledNote}</FieldDescription>
        ))}
      <RevokeConfirm record={revoking} onClose={() => setRevoking(null)} onRevoked={loadList} />
      <PairingDialog
        open={pairing}
        onClose={() => {
          setPairing(false);
          loadList();
        }}
      />
    </section>
  );
}
