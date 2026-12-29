/**
 * The proxy settings of the server and the test of what they reach (pages/server/proxy.tsx).
 *
 * The switches and the probe act on the SAVED address, so while it has unsaved edits the switches are
 * held. The box never holds a saved password: `address.text` has a mask in its place, and the
 * password is kept beside it (proxy-address.ts) until Save joins the two.
 *
 * A write that changes the way out clears the probe's results and drops answers still on their way
 * from before. One request per provider, so a host that hangs holds up nobody else, and none before
 * `run` is called.
 */
import type {
  ProxyProbeDto,
  ProxyProbeProvider,
  ProxyProbeTargetDto,
  ServerSettings,
} from "@prismshadow/penguin-server/api";
import { useEffect, useId, useRef, useState } from "react";
import { toast, useFormDraft, useSaving } from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  S,
  apiErrorText,
  toastApiError,
  useInstantSetting,
} from "@prismshadow/penguin-web/internal";
import { SETTINGS_SCOPE } from "./lib/unsaved/scopes";
import { proxyAddressShape, typedAddress, wholeAddress } from "./proxy-address";

export type ProxySettingsState = ReturnType<typeof useProxySettings>;

export function useProxySettings() {
  /** Stored settings as hydrated on mount (null until then): what the switches show, the address's baseline. */
  const [settings, setSettings] = useState<ServerSettings | null>(null);
  /** The address form. Trimmed before comparing: Save sends it trimmed. */
  const address = useFormDraft(typedAddress(settings?.proxyUrl ?? ""), {
    scope: SETTINGS_SCOPE,
    normalize: ({ text, password }) => ({ text: text.trim(), password }),
  });
  /**
   * The last password the box's mask stood for, since the address was saved or reset: a mask that
   * comes back into an emptied box (undo, paste) is that one's, not the saved one's.
   */
  const lastPassword = useRef("");
  /** Inline error under the address input (the server's invalid_proxy_url rejection). */
  const [addressError, setAddressError] = useState<string | null>(null);
  /** The address's Save is in flight; it holds the dialog's close (a switch's write does not). */
  const [busy, setBusy] = useState(false);
  useSaving(busy, SETTINGS_SCOPE);
  /** What the probe would request, listed before it is run (null until it arrives). */
  const [targets, setTargets] = useState<ProxyProbeTargetDto[] | null>(null);
  /** Results by provider (null until a run starts, then filled one at a time), and the probe's own busy flag. */
  const [results, setResults] = useState<Map<ProxyProbeProvider, ProxyProbeDto> | null>(null);
  const [probing, setProbing] = useState(false);
  /** The current run: an answer to an older one would report a way nothing took. */
  const runSeq = useRef(0);
  const addressId = useId();

  /** Takes the server's settings; the address's draft follows only while it has no edits. */
  const adopt = (next: ServerSettings, samePath = false) => {
    setSettings(next);
    if (samePath) return;
    runSeq.current += 1;
    setResults(null);
    setProbing(false);
  };

  /** One switch, written alone: the PUT carries only its own field. */
  const forApp = useInstantSetting(settings?.proxyForApp ?? true, async (next) => {
    adopt((await api.adminPutSettings({ proxyForApp: next })).settings);
  });
  const forAgent = useInstantSetting(settings?.proxyForAgent ?? true, async (next) => {
    // What the Agents' commands use is not the way the probe goes.
    adopt((await api.adminPutSettings({ proxyForAgent: next })).settings, true);
  });

  useEffect(() => {
    let cancelled = false;
    void api
      .adminGetSettings()
      .then((res) => {
        if (!cancelled) adopt(res.settings);
      })
      .catch((e: unknown) => {
        // Controls stay disabled; leaving and returning to the section retries the fetch.
        if (!cancelled) toastApiError(e);
      });
    // No second toast on top of the settings' one: the block stays empty.
    void api
      .adminGetProxyProbeTargets()
      .then((res) => {
        if (!cancelled) setTargets(res.targets);
      })
      .catch(() => {
        if (!cancelled) setTargets([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Writes the address alone; the stored (normalized) form comes back as the new baseline. */
  const save = async () => {
    if (settings === null || busy || !address.dirty) return;
    const proxyUrl = wholeAddress(address.draft);
    if (proxyUrl === null || !proxyAddressShape(proxyUrl)) {
      setAddressError(
        proxyUrl === null ? S.settings.proxyLoginMisplaced : S.errors.byCode.invalid_proxy_url,
      );
      document.getElementById(addressId)?.focus();
      return;
    }
    setBusy(true);
    setAddressError(null);
    const sentPassword = lastPassword.current;
    try {
      await address.save(async () => {
        const res = await api.adminPutSettings({ proxyUrl });
        adopt(res.settings);
        // The box takes keys meanwhile: a password typed since then is newer than the saved one.
        if (lastPassword.current === sentPassword) lastPassword.current = "";
        return typedAddress(res.settings.proxyUrl ?? "");
      });
      toast.success(S.common.saved);
    } catch (e) {
      // The address is the only validated field: its rejection renders inline;
      // anything else (auth, network) is a generic failure toast. Either way the edit stays.
      if (e instanceof ApiError && e.code === "invalid_proxy_url") {
        setAddressError(apiErrorText(e));
      } else {
        toastApiError(e);
      }
    } finally {
      setBusy(false);
    }
  };

  const runProbe = () => {
    if (settings === null || targets === null || probing) return;
    const run = (runSeq.current += 1);
    setProbing(true);
    // The previous run's numbers go now. Not null, which is "never run".
    setResults(new Map());
    // One toast per run: a lost session fails every request alike.
    let reported = false;
    void Promise.allSettled(
      targets.map((t) =>
        api
          .adminProbeProxy(t.provider)
          .then((res) => {
            if (runSeq.current !== run) return;
            setResults((prev) => new Map(prev ?? []).set(res.probe.provider, res.probe));
          })
          .catch((e: unknown) => {
            if (runSeq.current !== run || reported) return;
            reported = true;
            toastApiError(e);
          }),
      ),
    ).finally(() => {
      if (runSeq.current === run) setProbing(false);
    });
  };

  const hydrated = settings !== null;
  return {
    /** The stored settings; null until they have arrived. */
    settings,
    hydrated,
    forApp,
    forAgent,
    /** The switches act on the saved address: with edits pending they wait for Save. */
    held: !hydrated || address.dirty || forApp.busy || forAgent.busy,
    heldHint: address.dirty ? S.settings.saveProxyAddressFirst : undefined,
    address: {
      id: addressId,
      text: address.draft.text,
      dirty: address.dirty,
      busy,
      error: addressError ?? undefined,
      type: (text: string) => {
        const { draft, baseline } = address;
        const held = draft.password || lastPassword.current || baseline.password;
        const next = typedAddress(text, held);
        lastPassword.current = next.password || held;
        address.setDraft(next);
        if (addressError !== null) setAddressError(null);
      },
      reset: () => {
        address.reset();
        lastPassword.current = "";
        setAddressError(null);
      },
      save: () => void save(),
    },
    probe: { targets, results, probing, run: runProbe },
  };
}
