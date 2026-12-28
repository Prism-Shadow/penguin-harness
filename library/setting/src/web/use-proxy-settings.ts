/**
 * The proxy settings of the server and the test of what they reach, as the Server
 * page uses them (pages/server/proxy.tsx): the two switches, the typed address and the
 * probe of every provider.
 *
 * Each switch writes the moment it is flipped, with only its own value in the PUT, shows the new
 * position at once and settles on the server's answer; a refused write puts it back and says why in
 * a toast. The address is a typed form, written only by Save. Both switches act on the SAVED
 * address, so while it has unsaved edits they are held (`held`, `heldHint`). Save is pressable
 * whenever there are edits; an address that cannot be one is said under the box and sends nothing.
 *
 * The box never holds a saved password: `address.text` has a mask in its place, and the password is
 * kept beside it (proxy-address.ts) until Save joins the two.
 *
 * The probe measures the SAVED configuration as this server uses it, so a write that changes that
 * path (the address, the app's switch) clears its results, and an answer still on its way from
 * before is dropped. One request per provider, fired together and shown as each lands: a host that
 * black-holes connections takes five seconds and holds up nobody else. Nothing is requested from a
 * provider before `run` is called.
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
  /**
   * Which run each in-flight answer belongs to. A result can land after its run stopped being
   * the current one — a save adopts new settings mid-flight — and a row filled from a
   * superseded run would report a path nothing travelled.
   */
  const runSeq = useRef(0);
  const addressId = useId();

  /**
   * Adopt server-side truth. The address draft follows it only while it holds no edits of its
   * own (useFormDraft), so a switch flipped beside a half-typed address keeps the typing.
   */
  const adopt = (next: ServerSettings, samePath = false) => {
    setSettings(next);
    if (samePath) return;
    // Results describe the path they travelled; a write may have replaced it. Bumping the run
    // counter also discards whatever is still in flight against the old one.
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
    // The target list is static server-side, so its failure is not worth a second toast on
    // top of the settings one — the block simply stays empty until a retry succeeds.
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
    // The previous run's numbers go now rather than lingering under a running test: a stale
    // figure beside a live one cannot be told apart. An empty map, not null — null is "never
    // run", and the rows read it to tell "not tested" from "still measuring".
    setResults(new Map());
    // One toast per run, not one per target: a lost session fails every request identically,
    // and six copies of the same sentence is not six pieces of information.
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
            // Every outcome the probe itself can have, reachable or not, comes back inside a
            // 200; only the request failing (a lost session, a dead server) lands here.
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
