/** Adding a provider of one's own. */
import { useId, useRef, useState, type ReactNode } from "react";
import type { ProviderConnectionUpdate } from "@prismshadow/penguin-server/api";
import { CircleAlertIcon } from "lucide-react";
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  PasswordInput,
  Spinner,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  toast,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  apiErrorText,
  redactSecrets,
  toastApiError,
  toastFailure,
  failureNode,
  toldFailure,
  toldNode,
  focusFirstInvalid,
} from "@prismshadow/penguin-web/internal";
import { fourHex, idFromName } from "@prismshadow/penguin-web/internal-hub";
import { MODEL_PROVIDERS } from "../../model-catalog/index";
import { protocolPathForModel } from "./protocol-path";
import { ProtocolSuffixMenu, useSuffixAlign } from "./protocol-suffix";
import {
  detectableBaseUrl,
  protocolSelectorValue,
  type ProtocolClientType,
} from "./protocol-types";
import {
  buildImportedRows,
  groupImportConnection,
  pickableModelIds,
  typedModelIds,
} from "./group-import";
import { ImportPickList } from "./group-import-picker";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { type RowState } from "./model-rows";

/**
 * A new provider in one of two ways: by name alone, which goes on in the add-model dialog, or with
 * its models from its endpoint. The import needs a protocol, detected or picked, then lists the
 * endpoint's models, all ticked; one write stores the connection once and the models bare. The list
 * answers for the key, URL and protocol it was read with, and is hidden while one of them differs.
 * Where nothing can be listed, ids are typed by hand, one a line, and stay for as long as the
 * dialog is open. Nothing closes it while an import runs.
 */
export function AddGroupDialog({
  open = true,
  onOpenChangeComplete,
  projectId,
  rows,
  onClose,
  onManual,
  onImport,
  mode,
}: {
  projectId: string;
  rows: RowState[];
  /** Its job, chosen in the menu that opened it: a name alone, or an endpoint and its models. */
  mode: "create" | "import";
  onClose: () => void;
  /** Create-only confirm: open the add-model dialog for the named group. */
  onManual: (name: string) => void;
  /** Import landing: persist the group's connection and the appended rows, toasting `done`; resolves false when saving failed (the dialog stays open). */
  onImport: (
    nextRows: RowState[],
    name: string,
    connection: ProviderConnectionUpdate,
    done: string,
  ) => Promise<boolean>;
} & DialogPresenceProps) {
  /** The protocol is null until it is detected or picked. */
  const form = useFormDraft<{
    name: string;
    apiKey: string;
    baseUrl: string;
    clientType: ProtocolClientType | null;
    typedIds: string;
  }>({ name: "", apiKey: "", baseUrl: "", clientType: null, typedIds: "" });
  const { name, apiKey, baseUrl, clientType, typedIds } = form.draft;
  const [detecting, setDetecting] = useState(false);
  const [detectFailed, setDetectFailed] = useState(false);
  const suffixAlign = useSuffixAlign();
  /** The manual path: opened by the first listing that came to nothing, then kept. */
  const [manualOpen, setManualOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  /** Progress line while list/save runs (null = idle); also gates every action against re-entry. */
  const [importing, setImporting] = useState<string | null>(null);
  /** The listing: what it was read with, its ids, how many entries had none, and the ticks. */
  const [listing, setListing] = useState<{
    endpoint: string;
    ids: string[];
    dropped: number;
    picked: Set<string>;
  } | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  /** Detection run counter: a manual pick or an edited URL supersedes an in-flight run (same convention as the model dialog). */
  const detectSeq = useRef(0);

  // A provider has no name beside its id: the id is the table its connection is stored under and half
  // of every reference to its models. So any words are taken, and the field says what they become.
  const [tail] = useState(fourHex);
  const typedName = name.trim();
  const takenIds = [...MODEL_PROVIDERS.map((p) => p.id), ...rows.map((r) => r.provider)];
  const isId = /^[a-z0-9][a-z0-9_-]{0,31}$/.test(typedName);
  const providerId =
    typedName === "" || isId ? typedName : idFromName(typedName, "provider", tail, takenIds);
  /** After the first press, checked as the fields change. */
  const [submitted, setSubmitted] = useState(false);
  /** What is wrong with the name. */
  const nameProblem =
    providerId === ""
      ? S.models.groupNameRequired
      : takenIds.includes(providerId)
        ? S.models.groupNameExists
        : null;
  const nameValid = nameProblem === null;
  const nameError = submitted ? nameProblem : null;
  /** Says what is wrong on this render and puts the caret in the first wrong field. */
  const flagWrong = () => {
    setSubmitted(true);
    focusFirstInvalid();
  };

  const confirmCreate = () => {
    if (nameValid) onManual(providerId);
    else flagWrong();
  };

  const detect = async () => {
    const url = baseUrl.trim();
    setError(null);
    if (!detectableBaseUrl(url)) {
      setError(S.models.groupImportNeedUrl);
      return;
    }
    const seq = ++detectSeq.current;
    setDetecting(true);
    setDetectFailed(false);
    try {
      const key = apiKey.trim();
      const res = await api.detectProtocol(projectId, {
        baseUrl: url,
        ...(key ? { apiKey: key } : {}),
      });
      if (seq !== detectSeq.current) return;
      const detected = res.detected !== undefined ? protocolSelectorValue(res.detected) : null;
      if (detected !== null) {
        form.patch({ clientType: detected });
        const name = S.models.protocolNames[detected] ?? detected;
        // The protocol may have answered on a tidied-up form of the URL (a `/v1` added or
        // dropped, a pasted endpoint path removed); the import must speak to that one, so
        // the field takes it and the toast says so.
        if (res.baseUrl !== undefined && res.baseUrl !== url) {
          form.patch({ baseUrl: res.baseUrl });
          toast.success(S.models.detectedProtocolAndUrl(name, res.baseUrl));
        } else {
          toast.success(S.models.detectedProtocol(name));
        }
      } else {
        setDetectFailed(true);
        // Same condition the model dialog reports, so it gets the same sentence.
        setError(
          toldNode(S.models.detectFailedBody, {
            what: "protocol detection found no protocol the endpoint serves",
            detail: null,
          }),
        );
      }
    } catch (e) {
      if (seq !== detectSeq.current) return;
      setDetectFailed(true);
      setError(failureNode(e, { what: "protocol detection failed" }));
    } finally {
      if (seq === detectSeq.current) setDetecting(false);
    }
  };

  const pickProtocol = (t: ProtocolClientType) => {
    detectSeq.current++;
    setDetecting(false);
    setDetectFailed(false);
    setError(null);
    form.patch({ clientType: t });
  };

  /** The endpoint a listing answers for: the key, base URL and protocol as they would be sent. */
  const endpointOf = (url: string, protocol: string, key: string) =>
    JSON.stringify([url, protocol, key]);
  /** The listing on screen: only while the fields still name the endpoint it came from. */
  const list =
    listing !== null &&
    clientType !== null &&
    listing.endpoint === endpointOf(baseUrl.trim(), clientType, apiKey.trim())
      ? listing
      : null;

  const fetchList = async () => {
    // Always pressable (the kit's Forms pattern): a missing name, base URL or protocol is said
    // under its field, and the caret goes to the first of them.
    if (!nameValid || baseUrl.trim() === "" || clientType === null) return flagWrong();
    const url = baseUrl.trim();
    if (!detectableBaseUrl(url)) {
      setError(S.models.groupImportNeedUrl);
      return;
    }
    setError(null);
    setImporting(S.models.groupImportListing);
    try {
      const key = apiKey.trim();
      const listed = await api.listEndpointModels(projectId, {
        baseUrl: url,
        clientType,
        ...(key ? { apiKey: key } : {}),
      });
      // Each way the listing comes to nothing opens the model-ID box, and its words point there.
      if (!listed.ok || !listed.models) {
        setManualOpen(true);
        const said = listed.message === undefined ? null : redactSecrets(listed.message);
        setError(
          listed.unsupported
            ? S.models.groupImportUnsupported
            : toldNode(S.models.groupImportFailed(said), {
                what: "an endpoint's model list could not be read",
                detail: said,
              }),
        );
        return;
      }
      const { ids, dropped } = pickableModelIds(listed.models);
      if (ids.length === 0) {
        setManualOpen(true);
        setError(S.models.groupImportEmpty);
        return;
      }
      setListing({
        endpoint: endpointOf(url, clientType, key),
        ids,
        dropped,
        picked: new Set(ids),
      });
    } catch (e) {
      setManualOpen(true);
      setError(
        failureNode(e, {
          what: "an endpoint's model list could not be read",
          text: S.models.groupImportFailed(apiErrorText(e)),
        }),
      );
    } finally {
      setImporting(null);
    }
  };

  const runImport = async () => {
    if (clientType === null || list === null) return;
    setSubmitted(true);
    if (!nameValid) return flagWrong();
    if (list.picked.size === 0) return;
    const n = providerId;
    const chosen = list.ids.filter((id) => list.picked.has(id));
    const built = buildImportedRows(rows, n, chosen);
    setError(null);
    setImporting(S.models.groupImportSaving(built.added));
    try {
      await onImport(
        [...rows, ...built.rows],
        n,
        groupImportConnection({ baseUrl: baseUrl.trim(), clientType, apiKey: apiKey.trim() }),
        S.models.groupImported(built.added, list.dropped + built.skipped),
      );
    } catch (e) {
      setError(failureNode(e, { what: "a model group could not be imported" }));
    } finally {
      setImporting(null);
    }
  };

  /** The ids in the model-ID box, each once and usable (typedModelIds). */
  const typed = typedModelIds(typedIds);

  /** The manual path's save: the typed ids become the same bare rows an import writes. */
  const runManual = async () => {
    const url = baseUrl.trim();
    // Always pressable like Fetch beside it: a missing name, base URL or protocol is said under
    // its field.
    if (!nameValid || baseUrl.trim() === "" || clientType === null) return flagWrong();
    if (typed.ids.length === 0) return;
    if (!detectableBaseUrl(url)) {
      setError(S.models.groupImportNeedUrl);
      return;
    }
    const built = buildImportedRows(rows, providerId, typed.ids);
    setError(null);
    setImporting(S.models.groupManualSaving(built.added));
    try {
      await onImport(
        [...rows, ...built.rows],
        providerId,
        groupImportConnection({ baseUrl: url, clientType, apiKey: apiKey.trim() }),
        S.models.groupManualAdded(built.added, typed.dropped + built.skipped),
      );
    } catch (e) {
      setError(failureNode(e, { what: "a model group could not be created from typed ids" }));
    } finally {
      setImporting(null);
    }
  };

  /** Tests the first typed id against the endpoint as typed. */
  const runManualTest = async () => {
    const modelId = typed.ids[0];
    const url = baseUrl.trim();
    if (modelId === undefined || clientType === null) return;
    if (!detectableBaseUrl(url)) {
      setError(S.models.groupImportNeedUrl);
      return;
    }
    setTesting(true);
    const failed = (message: string, err?: unknown) => {
      const text = S.models.groupManualTestFailed(modelId, message);
      if (err !== undefined) toastApiError(err, { text, what: "a model test failed" });
      else {
        toastFailure(
          toldFailure(text, {
            what: "a model test failed",
            facts: [["Model", `${providerId}/${modelId}`]],
            detail: message === "" ? null : message,
          }),
        );
      }
    };
    try {
      const key = apiKey.trim();
      const res = await api.testModel(projectId, {
        provider: providerId,
        modelId,
        baseUrl: url,
        clientType,
        ...(key ? { apiKey: key } : {}),
      });
      if (res.ok) toast.success(S.models.groupManualTestOk(modelId, res.latencyMs ?? 0));
      else failed(redactSecrets(res.message ?? ""));
    } catch (e) {
      failed(apiErrorText(e), e);
    } finally {
      setTesting(false);
    }
  };

  const busy = importing !== null;
  /** Holds Detect, and is said under the field once Fetch was pressed. */
  const baseUrlMissing = baseUrl.trim() === "";
  /** What the base URL field lacks for a fetch: the URL itself, then the protocol it speaks. */
  const urlProblem = baseUrlMissing
    ? S.models.baseUrlRequired
    : clientType === null
      ? S.models.groupImportProtocolRequired
      : null;
  const baseUrlError = submitted ? urlProblem : null;
  /** Import pressed with nothing ticked. */
  const pickError =
    submitted && list !== null && list.picked.size === 0 ? S.models.groupImportPickNone : null;
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const suffixLabel =
    clientType === null ? S.models.protocolUnset : protocolPathForModel(providerId, clientType);

  const ids = useId();
  const nameId = `${ids}-name`;
  const keyId = `${ids}-key`;
  const urlId = `${ids}-url`;
  const nameUnder = `${ids}-name-under`;
  const urlUnder = `${ids}-url-under`;
  const keyUnder = `${ids}-key-under`;
  const idsId = `${ids}-ids`;
  const idsUnder = `${ids}-ids-under`;

  return (
    <Dialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      {/* The group settings' width: the group's base URL and its protocol path read whole.
          Anchored at the top: the listing makes it taller under the pointer. */}
      <DialogContent className="sm:max-w-3xl" placement="top">
        <DialogHeader>
          <DialogTitle>{S.models.addGroupTitle}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === "create") confirmCreate();
          }}
        >
          <DialogBody>
            <FieldGroup>
              <Field data-invalid={nameError !== null || undefined}>
                <FieldLabel htmlFor={nameId} info={S.models.addGroupDesc}>
                  {S.models.groupNameLabel}
                </FieldLabel>
                <Input
                  id={nameId}
                  required
                  value={name}
                  aria-invalid={nameError !== null || undefined}
                  aria-describedby={nameUnder}
                  onChange={(e) => form.patch({ name: e.target.value })}
                  autoComplete="off"
                  autoFocus
                />
                {nameError !== null ? (
                  <FieldError id={nameUnder}>{nameError}</FieldError>
                ) : (
                  <FieldDescription id={nameUnder}>
                    {S.models.groupNameShown(providerId)}
                  </FieldDescription>
                )}
              </Field>
              {mode === "import" && (
                <>
                  <Field>
                    <FieldLabel htmlFor={keyId}>{S.models.apiKey}</FieldLabel>
                    <PasswordInput
                      id={keyId}
                      value={apiKey}
                      // Locked while a fetch or save runs, like the base URL: the request speaks
                      // with this key, and the list it brings back answers for it.
                      disabled={busy}
                      onChange={(e) => {
                        form.patch({ apiKey: e.target.value });
                        setError(null);
                      }}
                      className="font-mono"
                      autoComplete="off"
                      aria-describedby={keyUnder}
                    />
                    <FieldDescription id={keyUnder}>{S.models.groupImportKeyHint}</FieldDescription>
                  </Field>
                  {/* The base URL with the protocol as the field's end and Detect after it — the model dialog's idiom, so the two flows read as one. */}
                  <Field data-invalid={baseUrlError !== null || undefined}>
                    <FieldLabel htmlFor={urlId}>{S.models.baseUrl}</FieldLabel>
                    <div className="flex items-center gap-2 max-md:flex-col max-md:items-start">
                      <InputGroup>
                        <InputGroupInput
                          id={urlId}
                          required
                          value={baseUrl}
                          disabled={busy}
                          aria-invalid={baseUrlError !== null || undefined}
                          aria-describedby={urlUnder}
                          onChange={(e) => {
                            // An edited URL retires the previous verdict: protocol and failure tone
                            // both described the old endpoint.
                            detectSeq.current++;
                            setDetecting(false);
                            setDetectFailed(false);
                            setError(null);
                            form.patch({ baseUrl: e.target.value });
                          }}
                          className="font-mono"
                          placeholder={S.models.baseUrlExample}
                        />
                        <InputGroupAddon align={suffixAlign}>
                          <ProtocolSuffixMenu
                            value={clientType}
                            path={suffixLabel}
                            detecting={detecting}
                            tone={detectFailed ? "warn" : null}
                            disabled={busy}
                            onPick={pickProtocol}
                          />
                        </InputGroupAddon>
                      </InputGroup>
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              type="button"
                              variant="outline"
                              // Disabled but still hoverable and focusable: the tooltip says why.
                              disabled={busy || baseUrlMissing || detecting}
                              focusableWhenDisabled
                              onClick={() => void detect()}
                            />
                          }
                        >
                          {detecting && <Spinner />}
                          {detecting ? S.models.detecting : S.models.detectProtocol}
                        </TooltipTrigger>
                        <TooltipContent>
                          {baseUrlMissing
                            ? S.models.detectNeedsBaseUrl
                            : S.models.detectProtocolHint}
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    <FieldError id={urlUnder}>{baseUrlError}</FieldError>
                  </Field>
                  {list !== null && (
                    <ImportPickList
                      ids={list.ids}
                      picked={list.picked}
                      disabled={busy}
                      onChange={(picked) => setListing({ ...list, picked })}
                    />
                  )}
                  <FieldError>{pickError}</FieldError>
                  {importing !== null && (
                    <p role="status" className="flex items-center gap-2 text-muted-foreground">
                      <Spinner />
                      {importing}
                    </p>
                  )}
                </>
              )}
              {/* The manual path, over the failed listing's words that point up to it: one model
                  id per line, with the connection test on the first id beside its label. */}
              {mode === "import" && list === null && manualOpen && (
                <Field>
                  <div className="flex items-baseline justify-between gap-2">
                    <FieldLabel htmlFor={idsId}>{S.models.groupManualIds}</FieldLabel>
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      disabled={busy || testing || baseUrlMissing || typed.ids.length === 0}
                      onClick={() => void runManualTest()}
                    >
                      {testing && <Spinner />}
                      {testing ? S.models.testing : S.models.testConnection}
                    </Button>
                  </div>
                  <Textarea
                    id={idsId}
                    rows={4}
                    value={typedIds}
                    disabled={busy}
                    aria-describedby={idsUnder}
                    onChange={(e) => form.patch({ typedIds: e.target.value })}
                    className="font-mono"
                  />
                  <FieldDescription id={idsUnder}>{S.models.groupManualHint}</FieldDescription>
                </Field>
              )}
            </FieldGroup>
          </DialogBody>
          {/* Over the buttons, in sight wherever the fields are scrolled to. */}
          {error !== null && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={requestClose}>
              {S.common.cancel}
            </Button>
            {mode === "create" ? (
              // Always pressable: pressing it says what is missing (the kit's Forms pattern).
              <Button type="submit">{S.models.groupNext}</Button>
            ) : // Fetch the list first, always pressable: with no base URL or no protocol yet it
            // says so under the field. Once the list is on screen, import what is ticked.
            // Once a listing came to nothing, the typed ids are what the dialog saves, and Fetch
            // stays beside that action as a retry.
            list === null ? (
              manualOpen ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void fetchList()}
                  >
                    {S.models.groupImportFetch}
                  </Button>
                  <Button
                    type="button"
                    disabled={busy || typed.ids.length === 0}
                    onClick={() => void runManual()}
                  >
                    {busy && <Spinner />}
                    {S.models.groupManualAdd(typed.ids.length)}
                  </Button>
                </>
              ) : (
                <Button type="button" disabled={busy} onClick={() => void fetchList()}>
                  {busy && <Spinner />}
                  {S.models.groupImportFetch}
                </Button>
              )
            ) : (
              <Button
                type="button"
                disabled={busy}
                // Fetch and Import are one button in one place, and the list lands within a
                // double-click: the second click of a double-click on Fetch must not import.
                // A keyboard press reports detail 0 and a single click 1.
                onClick={(e) => {
                  if (e.detail <= 1) void runImport();
                }}
              >
                {busy && <Spinner />}
                {S.models.groupImportPicked(list.picked.size)}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
