/**
 * Import from a system browser: pick one profile (grouped under its browser) — or the user's
 * connected Chrome extension, which hands over its Chrome's cookies once the user allows it in
 * Chrome — what to copy — cookies and sign-ins, history — and optionally which sites' cookies;
 * then the counts, why each skipped cookie stayed behind, and anything else the import reported,
 * all worded here from the server's codes. The browser imported from is only read.
 */
import { browserState } from "./browser-store";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type {
  BuiltinBrowserImportResult,
  BuiltinBrowserImportSource,
} from "@prismshadow/penguin-server/api";
import {
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Input,
  RadioGroup,
  RadioGroupItem,
  Spinner,
  Status,
} from "@prismshadow/penguin-kit";
import * as api from "./api";
import { apiErrorText, failureNode } from "@prismshadow/penguin-web-plugin";
import { S } from "./strings";
import {
  appBoundLikely,
  appBoundSkips,
  extensionRoute,
  groupSources,
  importRequest,
  keychainPromptLikely,
  sourceImportable,
  type ImportExtensionRoute,
} from "./import-options";

export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const id = useId();
  const [sources, setSources] = useState<BuiltinBrowserImportSource[] | null>(null);
  const [route, setRoute] = useState<ImportExtensionRoute>("off");
  const [loadError, setLoadError] = useState<ReactNode>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [cookies, setCookies] = useState(true);
  const [history, setHistory] = useState(true);
  const [domains, setDomains] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<BuiltinBrowserImportResult | null>(null);
  const [error, setError] = useState<ReactNode>(null);

  // Every opening starts over and re-reads the list: a browser installed or signed into since
  // the last look should show up, and the extension may have connected meanwhile.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSources(null);
    setLoadError(null);
    setResult(null);
    setError(null);
    api
      .getBuiltinBrowserImportSources()
      .then((res) => {
        if (cancelled) return;
        setSources(res.sources);
        setRoute(extensionRoute(res));
        setSourceId(res.sources.find(sourceImportable)?.id ?? null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(
          failureNode(err, {
            text: S.builtinBrowser.importSourcesFailed(apiErrorText(err)),
            what: "the browsers to import from could not be listed",
          }),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // The list comes after the dialog has opened: the focus goes to the browser chosen, or to the one
  // button there is, unless the person has moved it meanwhile.
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const content = contentRef.current;
    if (sources === null || content === null || document.activeElement !== content) return;
    const chosen =
      content.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ??
      content.querySelector<HTMLElement>('[data-slot="dialog-footer"] button');
    chosen?.focus({ preventScroll: true });
  }, [sources]);

  const source = sources?.find((s) => s.id === sourceId) ?? null;
  const extensionSource = sources?.find((s) => s.via === "extension") ?? null;
  const request = importRequest(source, { cookies, history, domains });
  const cookiesChosen = source !== null && cookies && source.hasCookies;

  const run = async () => {
    const { scope, projectId } = browserState();
    if (request === null) return;
    setRunning(true);
    setError(null);
    try {
      setResult(
        await api.importIntoBuiltinBrowser({
          ...request,
          sessionId: scope,
          ...(projectId === null ? {} : { projectId }),
        }),
      );
    } catch (err) {
      setError(
        failureNode(err, {
          text: S.builtinBrowser.importFailed(apiErrorText(err)),
          what: "browser data could not be imported",
        }),
      );
    } finally {
      setRunning(false);
    }
  };

  /** Back to the form with the extension chosen, for the cookies Chrome alone could read. */
  const retryThroughExtension =
    result !== null && extensionSource !== null && appBoundSkips(result) > 0
      ? () => {
          setResult(null);
          setError(null);
          setSourceId(extensionSource.id);
          setCookies(true);
        }
      : null;

  const footer =
    result !== null ? (
      <>
        {retryThroughExtension !== null && (
          <Button variant="outline" onClick={retryThroughExtension}>
            {S.builtinBrowser.importUseExtension}
          </Button>
        )}
        <Button onClick={onClose}>{S.builtinBrowser.importDone}</Button>
      </>
    ) : sources?.length === 0 ? (
      // Nothing to import: no button that can't be pressed, only the way out.
      <Button variant="outline" onClick={onClose}>
        {S.common.close}
      </Button>
    ) : (
      <>
        <Button variant="outline" onClick={onClose} disabled={running}>
          {S.common.cancel}
        </Button>
        <Button onClick={() => void run()} disabled={running || request === null}>
          {running && <Spinner />}
          {!running
            ? S.builtinBrowser.importRun
            : source?.via === "extension"
              ? S.builtinBrowser.importWaitingChrome
              : S.builtinBrowser.importRunning}
        </Button>
      </>
    );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !running) onClose();
      }}
    >
      <DialogContent ref={contentRef} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{S.builtinBrowser.importTitle}</DialogTitle>
          {result === null && <DialogDescription>{S.builtinBrowser.importIntro}</DialogDescription>}
        </DialogHeader>
        {result !== null ? (
          <ImportOutcome result={result} route={route} />
        ) : loadError !== null ? (
          <FieldError>{loadError}</FieldError>
        ) : sources === null ? (
          <Status role="status" status="running">
            {S.builtinBrowser.importLoading}
          </Status>
        ) : sources.length === 0 ? (
          <p className="text-sm text-muted-foreground">{S.builtinBrowser.importNone}</p>
        ) : (
          <DialogBody>
            <FieldGroup className="gap-6">
              <FieldSet>
                <FieldLegend variant="label">{S.builtinBrowser.importSource}</FieldLegend>
                <RadioGroup
                  aria-label={S.builtinBrowser.importSource}
                  value={sourceId}
                  onValueChange={(next) => setSourceId(next as string)}
                  className="gap-4"
                >
                  {groupSources(sources).map((group) => (
                    <div key={group.key} className="flex flex-col gap-2">
                      <p className="text-xs font-medium text-muted-foreground">
                        {group.key === "extension"
                          ? S.builtinBrowser.importExtensionGroup
                          : group.browserName}
                      </p>
                      {group.sources.map((s) => (
                        <Field
                          key={s.id}
                          orientation="horizontal"
                          data-disabled={!sourceImportable(s) || running || undefined}
                        >
                          <RadioGroupItem
                            id={`${id}-${s.id}`}
                            value={s.id}
                            disabled={!sourceImportable(s) || running}
                          />
                          <FieldContent>
                            <FieldLabel htmlFor={`${id}-${s.id}`} className="font-normal">
                              <span className="min-w-0 wrap-anywhere">{s.profileName}</span>
                              {s.profileName !== s.profile && (
                                <span className="text-muted-foreground">{s.profile}</span>
                              )}
                            </FieldLabel>
                            {s.via === "extension" && (
                              <FieldDescription>
                                {S.builtinBrowser.importExtensionHint}
                              </FieldDescription>
                            )}
                          </FieldContent>
                        </Field>
                      ))}
                    </div>
                  ))}
                </RadioGroup>
              </FieldSet>
              <FieldSet>
                <FieldLegend variant="label">{S.builtinBrowser.importWhat}</FieldLegend>
                <FieldGroup className="gap-3">
                  <Field orientation="horizontal">
                    <Checkbox
                      id={`${id}-cookies`}
                      checked={cookies && source?.hasCookies === true}
                      disabled={source?.hasCookies !== true || running}
                      onCheckedChange={(on) => setCookies(on)}
                    />
                    <FieldLabel htmlFor={`${id}-cookies`} className="font-normal">
                      {S.builtinBrowser.importCookies}
                    </FieldLabel>
                  </Field>
                  <Field orientation="horizontal">
                    <Checkbox
                      id={`${id}-history`}
                      checked={history && source?.hasHistory === true}
                      disabled={source?.hasHistory !== true || running}
                      onCheckedChange={(on) => setHistory(on)}
                    />
                    <FieldLabel htmlFor={`${id}-history`} className="font-normal">
                      {S.builtinBrowser.importHistory}
                    </FieldLabel>
                  </Field>
                </FieldGroup>
              </FieldSet>
              {/* Filters cookies only: history is small and not a credential. */}
              <Field data-disabled={!cookiesChosen || running || undefined}>
                <FieldLabel htmlFor={`${id}-domains`}>{S.builtinBrowser.importDomains}</FieldLabel>
                <Input
                  id={`${id}-domains`}
                  aria-describedby={`${id}-domains-hint`}
                  placeholder={S.builtinBrowser.importDomainsPlaceholder}
                  value={domains}
                  disabled={!cookiesChosen || running}
                  onChange={(e) => setDomains(e.target.value)}
                />
                <FieldDescription id={`${id}-domains-hint`}>
                  {S.builtinBrowser.importDomainsHint}
                </FieldDescription>
              </Field>
              {source !== null &&
                cookiesChosen &&
                keychainPromptLikely(navigator.userAgent, source.browser) && (
                  <FieldDescription>{S.builtinBrowser.importKeychainNote}</FieldDescription>
                )}
              {source !== null && cookiesChosen && appBoundLikely(navigator.userAgent, source) && (
                <FieldDescription>{S.builtinBrowser.importAppBoundHint(route)}</FieldDescription>
              )}
            </FieldGroup>
          </DialogBody>
        )}
        {/* Over the button that asked, in sight wherever the choices are scrolled to. */}
        <FieldError>{result === null ? error : null}</FieldError>
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * What the import did: one line per kind of data, then why each skipped cookie stayed behind
 * and anything else the import reported — and, when Chrome's app-bound encryption kept cookies
 * back, how to get them given the extension's state (`route`).
 */
export function ImportOutcome({
  result,
  route,
}: {
  result: BuiltinBrowserImportResult;
  route: ImportExtensionRoute;
}) {
  const skips = (result.cookies?.skips ?? []).map((skip) =>
    S.builtinBrowser.importSkip(skip, result.browserName),
  );
  const notes = result.notes.map((note) => S.builtinBrowser.importNote(note, result.browserName));
  return (
    <div className="flex flex-col gap-2 text-sm">
      {result.cookies !== undefined && (
        <p className="font-medium">{S.builtinBrowser.importCookiesResult(result.cookies)}</p>
      )}
      {/* Why the cookies were skipped sits under their count, with the way round app-bound ones. */}
      <OutcomeLines lines={skips} />
      {appBoundSkips(result) > 0 && (
        <p className="text-muted-foreground">{S.builtinBrowser.importAppBoundAdvice(route)}</p>
      )}
      {result.history !== undefined && (
        <p className="font-medium">{S.builtinBrowser.importHistoryResult(result.history)}</p>
      )}
      <OutcomeLines lines={notes} />
    </div>
  );
}

function OutcomeLines({ lines }: { lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <ul className="flex list-disc flex-col gap-1 ps-4 text-muted-foreground">
      {lines.map((line, index) => (
        // A fixed list that may repeat a line, so the position is the identity.
        <li key={index}>{line}</li>
      ))}
    </ul>
  );
}
