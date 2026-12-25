/**
 * A group's settings — the gear at the end of every group header (owner only): the connection
 * the group holds once, in `[providers.<id>]`, which every model in it follows for each field it
 * leaves blank (the group key only where it reaches the model: core's groupKeyReaches). This is
 * also where the group key is set by hand.
 *
 * Three fields, in the model dialog's rhythm: the group key, the base URL, and the protocol as
 * the base URL field's in-field suffix menu, whose first row "Not set" sets none (a model with no
 * protocol of its own is then routed by its id; on custom and user-defined groups each model
 * keeps its own). Every group takes a protocol, OpenCode Go included: a model's own protocol
 * always wins over its group's. The exception is a group whose protocol is fixed (core's
 * fixedClientType: Penguin Go, whose platform speaks MMSP alone): its suffix is the read-only
 * path, it has no Detect, and one short line under the field names the protocol. The fields
 * hold the file's values and nothing else: the catalog only seeds a new Project's file and is
 * never a fallback, so the dialog does not quote it (Restore defaults puts the catalog's values
 * back). Where the catalog names the
 * vendor's model list, a link to it closes the dialog's body.
 *
 * Save is live once a field differs from what the group stores and the base URL is acceptable:
 * one that is set but is not an absolute http(s) URL, or a blank one the group needs, is said
 * under the field as it is typed. Closing the dialog with edits asks before they are dropped.
 * Saving sends the fields that changed and nothing else (`PUT …/models/providers/:id`), and never probes
 * the endpoint, with one exception: a custom or user-defined group given a base URL and left on
 * "Not set", with a model that has no protocol of its own (or no model yet), has nothing that
 * decides how that model is spoken to, so the endpoint is asked once first (a miss saves on Chat
 * Completions, as the model dialog does). The dialog cannot be closed while a save, that probe
 * included, is in flight, and a save whose dialog went away before the write writes nothing.
 *
 * Everything that decides what is shown and what is sent is a pure function below, so the rules
 * are checked without a DOM; the component only holds the draft and runs the requests.
 */
import { useEffect, useId, useRef, useState } from "react";
import type {
  ModelProtocolDetectRequest,
  ProviderConnectionResponse,
  ProviderConnectionDto,
  ProviderConnectionUpdate,
} from "@prismshadow/penguin-server/api";
import {
  Button,
  Checkbox,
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
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  Link,
  PasswordInput,
  InfoPopover,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { toastInfo, toastSuccess, useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import {
  fixedClientType,
  providerCalledKeyless,
  providerEnvFallbackKey,
  type ModelProviderInfo,
} from "../../model-catalog/index";

import * as api from "@prismshadow/penguin-web/internal";
import {
  formatDateTime,
  S,
  toastApiError,
  focusFirstInvalid,
} from "@prismshadow/penguin-web/internal";
import { protocolPathForModel } from "./protocol-path";
import { ProtocolSuffixMenu, useSuffixAlign } from "./protocol-suffix";
import {
  DEFAULT_CUSTOM_CLIENT_TYPE,
  detectableBaseUrl,
  isCustomLikeGroup,
  isGenericProtocolClientType,
  protocolSelectorValue,
  type ProtocolClientType,
} from "./protocol-types";

import type { RowState } from "./models-page";
import { toastDetectFailed, type DetectMiss } from "./detect-failure";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** A group's row as this dialog reads it: what it stores of its own. */
type GroupRow = Pick<RowState, "clientType" | "originalBaseUrl">;

/** The dialog's fields as typed. */
export interface ProviderSettingsDraft {
  /** A new group key; empty keeps the stored one. */
  apiKey: string;
  /** The "clear the group key" box (only offered while one is stored). */
  clearApiKey: boolean;
  /** The group's base URL; empty means none (its models then use the client's default endpoint). */
  baseUrl: string;
  /** The group's protocol, or null for "Not set". */
  clientType: string | null;
}

/**
 * The protocol the picker shows checked: "Not set" (null) while the group sets none, the group's
 * pick among the picker's protocols, or — for a stored protocol outside them, written from the
 * CLI — that protocol itself, so the dialog never misstates the setting. Saving leaves such a
 * value as it is unless another row is picked (providerSettingsUpdate compares against what is
 * stored).
 */
export function protocolChoice(
  draft: Pick<ProviderSettingsDraft, "clientType">,
): ProtocolClientType | string | null {
  if (draft.clientType === null) return null;
  return isGenericProtocolClientType(draft.clientType)
    ? protocolSelectorValue(draft.clientType)
    : draft.clientType;
}

/** The draft a group's stored connection opens as. */
export function initialDraft(group: ProviderConnectionDto | undefined): ProviderSettingsDraft {
  return {
    apiKey: "",
    clearApiKey: false,
    baseUrl: group?.baseUrl ?? "",
    clientType: group?.clientType?.trim() ? group.clientType : null,
  };
}

/**
 * What saving sends: the fields that differ from what the group stores, and no others — a base
 * URL or protocol cleared is sent as `null`, a key only when one was typed (or the clear box
 * ticked on a stored one). Null when nothing changed.
 */
export function providerSettingsUpdate(
  group: ProviderConnectionDto | undefined,
  draft: ProviderSettingsDraft,
): ProviderConnectionUpdate | null {
  const update: ProviderConnectionUpdate = {};
  const baseUrl = draft.baseUrl.trim();
  if (baseUrl !== (group?.baseUrl ?? "").trim()) update.baseUrl = baseUrl === "" ? null : baseUrl;
  const clientType = draft.clientType?.trim() || null;
  if (clientType !== (group?.clientType?.trim() || null)) update.clientType = clientType;
  const apiKey = draft.apiKey.trim();
  if (apiKey !== "") update.apiKey = apiKey;
  else if (draft.clearApiKey && group?.apiKeyMasked) update.clearApiKey = true;
  return Object.keys(update).length > 0 ? update : null;
}

/**
 * Whether the group's base URL is required: on custom and user-defined groups, whose models
 * speak a generic protocol to the user's own server, while some model in the group stores no
 * base URL of its own and would be left with the client's default endpoint.
 */
export function providerBaseUrlRequired(providerId: string, rows: readonly GroupRow[]): boolean {
  return isCustomLikeGroup(providerId) && rows.some((r) => r.originalBaseUrl.trim() === "");
}

/** Whether saving must be refused for a missing base URL (see providerBaseUrlRequired). */
export function providerBaseUrlMissing(
  providerId: string,
  rows: readonly GroupRow[],
  draft: Pick<ProviderSettingsDraft, "baseUrl">,
): boolean {
  return draft.baseUrl.trim() === "" && providerBaseUrlRequired(providerId, rows);
}

/**
 * Why saving refuses the base URL as typed, or null: blank where the group needs one
 * (providerBaseUrlMissing), or set but not an absolute http(s) URL — every model of the group
 * without a base URL of its own would be sent there, and the server refuses it as well.
 */
export function providerBaseUrlError(
  providerId: string,
  rows: readonly GroupRow[],
  draft: Pick<ProviderSettingsDraft, "baseUrl">,
): string | null {
  if (providerBaseUrlMissing(providerId, rows, draft)) return S.models.baseUrlRequired;
  const baseUrl = draft.baseUrl.trim();
  return baseUrl !== "" && !detectableBaseUrl(baseUrl) ? S.models.baseUrlInvalid : null;
}

/**
 * Whether saving asks the endpoint for its protocol first: only where nothing else would decide
 * it — a custom or user-defined group, given a base URL, left on "Not set", with some model that
 * stores no protocol of its own and so would follow the group's (a group with no model yet
 * counts: the models added to it will). A protocol picked, a built-in group, and every model
 * storing its own protocol all mean there is nothing to probe for.
 */
export function providerDetectOnSave(
  providerId: string,
  rows: readonly GroupRow[],
  draft: Pick<ProviderSettingsDraft, "baseUrl" | "clientType">,
): boolean {
  return (
    isCustomLikeGroup(providerId) &&
    draft.baseUrl.trim() !== "" &&
    draft.clientType === null &&
    (rows.length === 0 || rows.some((r) => r.clientType.trim() === ""))
  );
}

/**
 * The detection request: the base URL in the field (or, left blank, the one the group stores),
 * the key typed, and the group — never a model, since this dialog has none, which is how the
 * server knows to back the probes with the GROUP key when no key is typed. Null when there is no
 * URL that could be probed: Detect then waits for one.
 */
export function providerDetectRequest(
  providerId: string,
  group: ProviderConnectionDto | undefined,
  draft: Pick<ProviderSettingsDraft, "apiKey" | "clearApiKey" | "baseUrl">,
): ModelProtocolDetectRequest | null {
  const baseUrl = draft.baseUrl.trim() || group?.baseUrl?.trim() || "";
  if (!detectableBaseUrl(baseUrl)) return null;
  const apiKey = draft.apiKey.trim();
  return {
    baseUrl,
    provider: providerId,
    ...(apiKey ? { apiKey } : draft.clearApiKey ? { clearApiKey: true } : {}),
  };
}

/** What a probe found: the protocol, and the URL it answered on where that differs from the one probed. */
export interface ProbeFound {
  clientType: string;
  baseUrl?: string;
}

/**
 * One probe of the endpoint the draft names (providerDetectRequest). Null when there is no URL
 * to probe or nothing answered; a failed request throws.
 */
export async function probeGroupProtocol(
  projectId: string,
  providerId: string,
  group: ProviderConnectionDto | undefined,
  draft: Pick<ProviderSettingsDraft, "apiKey" | "clearApiKey" | "baseUrl">,
): Promise<ProbeFound | null> {
  const body = providerDetectRequest(providerId, group, draft);
  if (body === null) return null;
  const res = await api.detectProtocol(projectId, body);
  if (!res.detected) return null;
  // The protocol may have answered on a tidied-up form of the URL; the field takes the one that
  // answered whenever it differs from what was probed.
  return {
    clientType: res.detected,
    ...(res.baseUrl !== undefined && res.baseUrl !== body.baseUrl ? { baseUrl: res.baseUrl } : {}),
  };
}

/** What one Save of the group settings came to. */
export type GroupSaveResult =
  | { kind: "invalid"; baseUrlError: string }
  | { kind: "unchanged" }
  | { kind: "dismissed" }
  | { kind: "saved"; res: ProviderConnectionResponse };

/**
 * One Save of the group settings: the base URL checked (providerBaseUrlError, nothing sent on a
 * refusal); the endpoint probed first where nothing else decides the protocol
 * (providerDetectOnSave; `probe` is the dialog's Detect, a miss saves on Chat Completions); then
 * the fields that changed written (`PUT …/models/providers/:id`). `dismissed` is asked once the
 * probe is back, right before the write: a dialog closed or taken down meanwhile writes nothing.
 * A failed write throws.
 */
export async function saveGroupSettings(
  projectId: string,
  providerId: string,
  group: ProviderConnectionDto | undefined,
  rows: readonly GroupRow[],
  draft: ProviderSettingsDraft,
  steps: { probe: () => Promise<ProbeFound | null>; dismissed: () => boolean },
): Promise<GroupSaveResult> {
  const baseUrlError = providerBaseUrlError(providerId, rows, draft);
  if (baseUrlError !== null) return { kind: "invalid", baseUrlError };
  let next = draft;
  if (providerDetectOnSave(providerId, rows, draft)) {
    const found = await steps.probe();
    next = {
      ...draft,
      clientType: found?.clientType ?? DEFAULT_CUSTOM_CLIENT_TYPE,
      ...(found?.baseUrl !== undefined ? { baseUrl: found.baseUrl } : {}),
    };
  }
  if (steps.dismissed()) return { kind: "dismissed" };
  const update = providerSettingsUpdate(group, next);
  if (update === null) return { kind: "unchanged" };
  return { kind: "saved", res: await api.putProviderConnection(projectId, providerId, update) };
}

/**
 * The environment variable a blank group key would be covered by, or undefined: the catalog's
 * providerEnvFallbackKey on the group as drafted — what MMSP's client for the group reads when
 * handed no key (PRN-021: only with no base URL or the client's own default endpoint), on its
 * protocol's client or, for a first-party vendor group with none, the vendor's — and a variable
 * the server reported a value for. Knowing a variable's name is not knowing it is set, so
 * `detected` is what decides.
 */
export function groupEnvKey(
  providerId: string,
  draft: Pick<ProviderSettingsDraft, "baseUrl" | "clientType">,
  detected: ReadonlySet<string>,
): string | undefined {
  const envKey = providerEnvFallbackKey(providerId, {
    baseUrl: draft.baseUrl.trim() || undefined,
    clientType: draft.clientType ?? undefined,
  });
  return envKey !== undefined && detected.has(envKey) ? envKey : undefined;
}

export function ProviderSettingsDialog({
  open = true,
  onOpenChangeComplete,
  projectId,
  provider,
  group,
  rows,
  detectedEnvKeys,
  onClose,
  onSaved,
}: {
  projectId: string;
  /** The group (synthesized for a user-defined one). */
  provider: ModelProviderInfo;
  /** What the group stores now; undefined for a group with no table yet. */
  group: ProviderConnectionDto | undefined;
  /** The group's models as stored. */
  rows: readonly GroupRow[];
  /** Env-fallback variables the server reported a value for (see the page's detectedEnvKeys). */
  detectedEnvKeys: ReadonlySet<string>;
  onClose: () => void;
  /** The table the server answered with, once the group's connection is written, and the default model a first key offers, if any. */
  onSaved: (res: ProviderConnectionResponse) => void;
} & DialogPresenceProps) {
  // Dirty means a Save would send something: the draft is compared as the update it makes.
  const form = useFormDraft(initialDraft(group), {
    normalize: (value) => providerSettingsUpdate(group, value),
  });
  const draft = form.draft;
  const [detecting, setDetecting] = useState(false);
  /** Tints the protocol suffix amber after a probe that found nothing (its words go in a toast). */
  const [detectFailed, setDetectFailed] = useState(false);
  const suffixAlign = useSuffixAlign();
  const [saving, setSaving] = useState(false);
  /** Run counter: a manual pick or an edited URL supersedes a probe still in flight. */
  const detectSeq = useRef(0);
  /** Set once the dialog is closed or taken down: a save still in flight then writes nothing. */
  const dismissed = useRef(false);
  // Reset on mount as well as set on unmount: StrictMode's rehearsal unmount must not leave a
  // live dialog marked as gone.
  useEffect(() => {
    dismissed.current = false;
    return () => {
      dismissed.current = true;
    };
  }, []);

  const id = provider.id;
  const customLike = isCustomLikeGroup(id);
  const envKey = group?.apiKeyMasked ? undefined : groupEnvKey(id, draft, detectedEnvKeys);
  const keyPlaceholder = group?.apiKeyMasked
    ? S.models.apiKeyKeepHint
    : envKey !== undefined
      ? S.models.apiKeyEnvHint(envKey)
      : providerCalledKeyless(id, {
            baseUrl: draft.baseUrl.trim() || undefined,
            clientType: draft.clientType ?? undefined,
          })
        ? S.models.apiKeyKeylessHint
        : S.models.apiKeyEnterHint;
  const required = providerBaseUrlRequired(id, rows);
  // A built-in provider's own address brings its protocol: with neither chosen, nothing is missing.
  const blankUrlHint =
    !customLike && draft.clientType === null
      ? S.models.baseUrlAndProtocolDefault
      : S.models.baseUrlDefault;
  /**
   * Why the base URL as typed cannot be saved, or null; said under the field once Save was
   * pressed (the kit's Forms pattern), then as it changes.
   */
  const urlProblem = providerBaseUrlError(id, rows, draft);
  const [submitted, setSubmitted] = useState(false);
  const baseUrlError = submitted ? urlProblem : null;

  const set = form.patch;

  const choice = protocolChoice(draft);
  // A fixed protocol is shown, never picked: the read-only suffix reads what the group stores,
  // or the fixed protocol where it stores none (its rows then carry it themselves).
  const fixed = fixedClientType(id);
  // The suffix reads the path the group's models will be sent to: the picked protocol's. With
  // none it says what one can do there, as in the other forms: each model then decides.
  const suffix =
    fixed !== undefined
      ? protocolPathForModel("custom", draft.clientType ?? fixed)
      : draft.clientType !== null
        ? protocolPathForModel("custom", draft.clientType)
        : S.models.protocolUnset;
  // Detect needs a URL to probe: the field's, else the one the group stores.
  const detectable = providerDetectRequest(id, group, draft) !== null;

  /** One probe of the draft's endpoint, shown in the dialog; resolves to what it found, or null. */
  const detect = async (mode: "manual" | "save"): Promise<ProbeFound | null> => {
    const failed = (miss: DetectMiss) => {
      setDetectFailed(true);
      if (mode === "save") toastInfo(S.models.detectFellBack);
      else toastDetectFailed(miss);
    };
    const seq = ++detectSeq.current;
    setDetecting(true);
    setDetectFailed(false);
    try {
      const found = await probeGroupProtocol(projectId, id, group, draft);
      if (seq !== detectSeq.current) return null;
      if (found === null) {
        failed("none");
        return null;
      }
      set(found);
      return found;
    } catch (error) {
      if (seq === detectSeq.current) failed({ error });
      return null;
    } finally {
      if (seq === detectSeq.current) setDetecting(false);
    }
  };

  const detectFromButton = async () => {
    const found = await detect("manual");
    if (found === null) return;
    const name = S.models.protocolNames[found.clientType] ?? found.clientType;
    toastSuccess(
      found.baseUrl === undefined
        ? S.models.detectedProtocol(name)
        : S.models.detectedProtocolAndUrl(name, found.baseUrl),
    );
  };

  const pickProtocol = (clientType: string | null) => {
    detectSeq.current++;
    setDetecting(false);
    setDetectFailed(false);
    set({ clientType });
  };

  // `saving` covers the whole save, its probe included, so that nothing closes the dialog while
  // the save may still write.
  const save = async () => {
    setSaving(true);
    try {
      const result = await saveGroupSettings(projectId, id, group, rows, draft, {
        probe: () => detect("save"),
        dismissed: () => dismissed.current,
      });
      // Save waits for a valid base URL, so `invalid` cannot come back from it; `unchanged` is a
      // probe that settled the draft on what the group already stores — nothing to write, done.
      if (result.kind === "unchanged") close();
      else if (result.kind === "saved") {
        toastSuccess(S.common.saved);
        // Taken down mid-write (the page switched Project): the write landed, but the table it
        // answered with is not the one on screen now.
        if (!dismissed.current) onSaved(result.res);
      }
    } catch (e) {
      toastApiError(e);
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    dismissed.current = true;
    onClose();
  };
  /** Every way out of the dialog (Cancel, Esc, the backdrop, ×); none while a save is in flight. */
  const requestClose = useGuardedClose(close, form.scope, { locked: saving });

  const busy = saving || detecting;
  const ids = useId();
  const keyId = `${ids}-key`;
  const urlId = `${ids}-url`;
  const clearId = `${ids}-clear`;
  const urlUnder = `${ids}-url-under`;
  const fixedHint =
    fixed !== undefined
      ? S.models.protocolFixedHint(provider.label, S.models.protocolNames[fixed] ?? fixed)
      : null;
  return (
    <Dialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      {/* Wide enough for the longest catalog endpoint and its protocol path to read whole in the
          base URL field (66 + 17 monospace columns, plus the suffix menu's chevron). */}
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{S.models.groupSettingsTitle(provider.label)}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.dirty || busy) return;
            setSubmitted(true);
            if (urlProblem !== null) {
              focusFirstInvalid();
              return;
            }
            void save();
          }}
        >
          <DialogBody>
            <FieldGroup>
              {/* The group key, with the vendor's key console beside its label. */}
              <Field>
                <div className="flex items-baseline justify-between gap-2">
                  <FieldLabel htmlFor={keyId}>{S.models.apiKey}</FieldLabel>
                  {provider.apiKeyUrl && (
                    <Link href={provider.apiKeyUrl} external variant="standalone">
                      {S.models.getApiKey}
                    </Link>
                  )}
                </div>
                <PasswordInput
                  id={keyId}
                  value={draft.apiKey}
                  onChange={(e) => set({ apiKey: e.target.value, clearApiKey: false })}
                  className="font-mono"
                  autoComplete="off"
                  autoFocus
                  placeholder={keyPlaceholder}
                />
                {envKey !== undefined && S.models.providerEnvNotes[id] && (
                  <FieldDescription>{S.models.providerEnvNotes[id]}</FieldDescription>
                )}
                {group?.apiKeyMasked && !draft.apiKey && (
                  // The stored key as the server masks it, when it was set, and the box that clears it.
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground">
                    <span className="font-mono">{group.apiKeyMasked}</span>
                    {group.createdAt && (
                      <span>
                        {S.common.created} {formatDateTime(group.createdAt)}
                      </span>
                    )}
                    <Field orientation="horizontal" className="w-auto">
                      <Checkbox
                        id={clearId}
                        checked={draft.clearApiKey}
                        onCheckedChange={(on) => set({ clearApiKey: on })}
                      />
                      <FieldLabel htmlFor={clearId} className="font-normal">
                        {S.models.clearGroupKey}
                      </FieldLabel>
                    </Field>
                  </div>
                )}
              </Field>

              {/* The base URL, with Detect beside its label and the protocol as the field's
                suffix: the path the client appends, which is also the protocol picker. */}
              <Field data-invalid={baseUrlError !== null || undefined}>
                <div className="flex items-baseline justify-between gap-2">
                  <FieldLabel htmlFor={urlId} info={S.models.baseUrlSuffixTitle}>
                    {S.models.baseUrl}
                  </FieldLabel>
                  {/* Detection picks a protocol, and a fixed one is not picked. */}
                  {fixed === undefined && (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            type="button"
                            variant="link"
                            size="xs"
                            // Disabled but still hoverable and focusable: the tooltip says why.
                            disabled={saving || !detectable || detecting}
                            focusableWhenDisabled
                            onClick={() => void detectFromButton()}
                          />
                        }
                      >
                        {detecting && <Spinner />}
                        {detecting ? S.models.detecting : S.models.detectProtocol}
                      </TooltipTrigger>
                      <TooltipContent>
                        {detectable ? S.models.detectProtocolHint : S.models.detectNeedsBaseUrl}
                      </TooltipContent>
                    </Tooltip>
                  )}
                </div>
                <InputGroup>
                  <InputGroupInput
                    id={urlId}
                    required={required}
                    aria-invalid={baseUrlError !== null || undefined}
                    {...(baseUrlError !== null || fixedHint !== null
                      ? { "aria-describedby": urlUnder }
                      : {})}
                    value={draft.baseUrl}
                    onChange={(e) => {
                      // An edited URL retires the previous probe's verdict, which described the old one.
                      detectSeq.current++;
                      setDetecting(false);
                      setDetectFailed(false);
                      set({ baseUrl: e.target.value });
                    }}
                    className="font-mono"
                    // A required field cannot be saved blank: empty, it asks for a URL instead.
                    placeholder={required ? S.models.baseUrlExample : blankUrlHint}
                  />
                  <InputGroupAddon align={suffixAlign}>
                    {fixed === undefined ? (
                      <ProtocolSuffixMenu
                        value={choice}
                        path={suffix}
                        detecting={detecting}
                        tone={detectFailed ? "warn" : null}
                        follow={{
                          label: S.models.protocolNone,
                          description: customLike
                            ? S.models.protocolEachModel
                            : S.models.protocolRoutedById,
                          onPick: () => pickProtocol(null),
                        }}
                        onPick={pickProtocol}
                      />
                    ) : (
                      <InputGroupText className="font-mono">{suffix}</InputGroupText>
                    )}
                  </InputGroupAddon>
                </InputGroup>
                {baseUrlError !== null ? (
                  <FieldError id={urlUnder}>{baseUrlError}</FieldError>
                ) : (
                  fixedHint !== null && (
                    <FieldDescription id={urlUnder}>{fixedHint}</FieldDescription>
                  )
                )}
              </Field>

              {/* The vendor's model list, for picking what to add or checking an id: the group's
                own reference page, so it closes the body rather than sitting beside one field. */}
              {provider.modelsUrl && (
                <Link
                  href={provider.modelsUrl}
                  external
                  variant="standalone"
                  className="self-start"
                >
                  {S.models.modelList}
                </Link>
              )}
            </FieldGroup>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={requestClose}>
              {S.common.cancel}
            </Button>
            {/* Waits for a change, never for the form to be right: pressing it checks it. */}
            <Button type="submit" disabled={!form.dirty || busy}>
              {busy && <Spinner />}
              {detecting ? S.models.detecting : S.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
