/**
 * Proxy options (admin only, server-global): two switches — "Application uses the proxy" (the
 * server's own outbound dispatcher) and "Agent environment uses the proxy" (command subprocess
 * environments) — sharing one proxy address.
 *
 * The page follows the settings commit model. Each switch writes the moment it is flipped, with
 * only its own value in the PUT, shows the new position at once and settles on the server's
 * answer; a refused write puts it back and says why in a toast. The address is a typed form: it
 * is written only by Save, which is live only while the address differs from the stored one,
 * and Reset puts the stored address back. Both switches act on the SAVED address, so while the
 * address has unsaved edits they are disabled with a hint to save it first — a flip must never
 * leave the user unsure which address it applied to. Save is pressable whenever the address has
 * edits (the kit's Forms pattern): pressing it with an address that cannot be one (a space in it,
 * no host) marks the box, says under it what an address looks like, moves the caret there and
 * sends nothing. The server validates and normalizes what is sent (bare "host:port" is stored as
 * "http://host:port"); an address it rejects is said in the same place, writes nothing, and the
 * edit stays. Every write takes effect without a restart.
 *
 * Settings hydrate when the section mounts — which is every time it is navigated to — and the
 * controls and Save stay disabled until they arrive. A saved response is adopted as the new
 * baseline, including the address in the exact form the server stored, so the page reflects
 * what is on the server rather than what was typed at it. Leaving the page, or the dialog, with
 * an unsaved address asks first (settings-dialog.tsx), and the dialog does not close while the
 * address's Save is in flight.
 *
 * The reachability test sits BELOW the save row, in its own block, because it measures the
 * SAVED configuration: only a PUT moves the server's outbound dispatcher, so a typed-but-unsaved
 * address is not in the path the probes travel. Reading top to bottom — edit, save, then
 * measure — is what makes that honest without a warning banner. Any write — a save or a flipped
 * switch — clears results that now describe a superseded configuration. It is the page's last
 * block: its rows are as tall as the addresses the server names, which nobody knows before they
 * come, and nothing stands under it to be pushed away.
 *
 * One request per target, fired together and rendered as each lands. A single response carrying
 * all of them would hold every row blank until the slowest answered, which for a host that
 * black-holes connections is the full five-second timeout with five working results behind it.
 *
 * It carries its own busy flag rather than borrowing Save's: a measurement is not an unsaved
 * edit, so it neither blocks Save nor is blocked by it.
 *
 * The targets — name and exact URL — come from the server and are listed before anyone presses
 * the button, so the page shows concretely what will be requested and a reader can see that
 * these are plain unauthenticated GETs. A frontend copy of that list could drift from the URLs
 * the server really fetches, so it is fetched, not hard-coded.
 */
import type {
  ProxyProbeDto,
  ProxyProbeProvider,
  ProxyProbeTargetDto,
  ServerSettings,
} from "@prismshadow/penguin-server/api";
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  Button,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { toastSuccess, useFormDraft, useSaving } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  S,
  apiErrorText,
  toastApiError,
  useInstantSetting,
} from "@prismshadow/penguin-web/internal";
import { SETTINGS_SCOPE } from "./lib/unsaved/scopes";
import {
  SettingsCard,
  SettingsFormFooter,
  SettingsRow,
  SettingsRowSkeleton,
  SettingsSwitchRow,
} from "./settings-kit";
import { ProviderMark } from "@prismshadow/penguin-web/internal-hub";
import { BotIcon, GaugeIcon, LinkIcon, ServerIcon } from "kubai-icons-react/line";

/** Brand names: identical in every locale, so they are keyed off the server's provider id rather than doubled into both dictionaries. */
const PROVIDER_LABEL: Record<ProxyProbeProvider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Gemini",
  deepseek: "DeepSeek",
  // GLM's two hosts, named by the one each key comes from: the global endpoint the catalog
  // defaults to, and the mainland one a bigmodel.cn key needs.
  zai: "Z.AI",
  bigmodel: "BigModel",
};

/** The model group whose logo each provider wears, as on the Models page. */
const MODEL_GROUP: Record<ProxyProbeProvider, string> = {
  openai: "openai",
  anthropic: "anthropic",
  gemini: "google",
  deepseek: "deepseek",
  zai: "zai",
  bigmodel: "bigmodel",
};

/**
 * Whether typed text could be a proxy address at all: one token, and a host once a scheme is
 * assumed for a bare "host:port". Which schemes are supported stays the server's call.
 */
export function proxyAddressShape(text: string): boolean {
  const typed = text.trim();
  if (typed === "") return true; // Blank clears the address: follow the system proxy.
  if (/\s/.test(typed)) return false;
  try {
    return (
      new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`).hostname !== ""
    );
  } catch {
    return false;
  }
}

/** A URL that wraps only after a "/" or a "." (never inside a word), so its host stays readable. */
function breakableUrl(url: string): ReactNode {
  return url.split(/(?<=[/.])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}

/** `children` are the page's other cards, between the address and its test. */
export function ProxySection({ children }: { children?: ReactNode }) {
  /** Stored settings as hydrated on mount (null until then): what the switches show, the address's baseline. */
  const [settings, setSettings] = useState<ServerSettings | null>(null);
  /** The address form. Trimmed before comparing: Save sends it trimmed. */
  const address = useFormDraft(settings?.proxyUrl ?? "", {
    scope: SETTINGS_SCOPE,
    normalize: (value) => value.trim(),
  });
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
  const adopt = (next: ServerSettings) => {
    setSettings(next);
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
    adopt((await api.adminPutSettings({ proxyForAgent: next })).settings);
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
    if (!proxyAddressShape(address.draft)) {
      setAddressError(S.errors.byCode.invalid_proxy_url);
      document.getElementById(addressId)?.focus();
      return;
    }
    setBusy(true);
    setAddressError(null);
    try {
      const res = await api.adminPutSettings({ proxyUrl: address.draft });
      adopt(res.settings);
      address.adopt(res.settings.proxyUrl ?? "");
      toastSuccess(S.common.saved);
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
  // The switches act on the saved address: with edits pending they wait for Save.
  const switchesHeld = !hydrated || address.dirty || forApp.busy || forAgent.busy;
  const heldHint = address.dirty ? S.settings.saveProxyAddressFirst : undefined;

  return (
    <>
      <SettingsCard
        anchor="proxy"
        title={S.settings.proxyTitle}
        description={S.settings.proxyInfo}
        footer={
          <SettingsFormFooter
            dirty={address.dirty}
            busy={busy}
            onReset={() => {
              address.reset();
              setAddressError(null);
            }}
            onSave={() => void save()}
            saveLabel={S.common.save}
            resetLabel={S.common.reset}
          />
        }
      >
        <SettingsRow
          anchor="proxy-address"
          icon={LinkIcon}
          label={S.settings.proxyAddress}
          description={S.settingsPage.hints.proxyAddress}
          labelFor={addressId}
          error={addressError ?? undefined}
        >
          {(describedBy) => (
            <div data-field className="w-72 max-w-full @max-lg:w-full">
              <Input
                id={addressId}
                aria-label={S.settings.proxyAddress}
                {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
                value={address.draft}
                placeholder={S.settings.proxyAddressPlaceholder}
                disabled={!hydrated}
                aria-invalid={addressError !== null || undefined}
                onChange={(e) => {
                  address.setDraft(e.target.value);
                  if (addressError !== null) setAddressError(null);
                }}
              />
            </div>
          )}
        </SettingsRow>
        {/* The switches act on the saved address: with edits pending they wait for Save. */}
        <SettingsSwitchRow
          anchor="proxy-app"
          icon={ServerIcon}
          label={S.settings.proxyForApp}
          description={S.settingsPage.hints.proxyForApp}
          status={heldHint}
          checked={forApp.value}
          onChange={(next) => void forApp.set(next)}
          disabled={switchesHeld}
        />
        <SettingsSwitchRow
          anchor="proxy-agent"
          icon={BotIcon}
          label={S.settings.proxyForAgent}
          description={S.settingsPage.hints.proxyForAgent}
          status={heldHint}
          checked={forAgent.value}
          onChange={(next) => void forAgent.set(next)}
          disabled={switchesHeld}
        />
      </SettingsCard>

      {children}

      {/* The test measures the SAVED configuration, so it follows the form and its Save. */}
      <SettingsCard anchor="proxy-probe" title={S.settings.proxyProbe}>
        {/* First, so it stands still when the server names its providers late: their rows are
            taller than the placeholders where an address wraps. */}
        <SettingsRow
          icon={GaugeIcon}
          label={S.settings.proxyProbeAll}
          description={S.settingsPage.hints.proxyProbe}
        >
          <Button
            size="sm"
            variant="outline"
            disabled={!hydrated || targets === null || targets.length === 0 || probing}
            aria-busy={probing}
            onClick={runProbe}
          >
            {probing && <Spinner />}
            {probing ? S.settings.proxyProbeRunning : S.settings.proxyProbeRun}
          </Button>
        </SettingsRow>
        {targets === null &&
          Object.keys(PROVIDER_LABEL).map((id) => <SettingsRowSkeleton key={id} />)}
        {targets?.map((t) => {
          // This row's own answer, shown the moment it exists; the rows still waiting say so.
          const probe = results?.get(t.provider);
          const outcomeText =
            probe !== undefined
              ? probe.outcome === "reachable"
                ? S.settings.proxyProbeLatency(probe.ms)
                : S.settings.proxyProbeFailure[probe.outcome]
              : probing
                ? S.settings.proxyProbeRunning
                : S.settings.proxyProbeIdle;
          const reachable = probe !== undefined && probe.outcome === "reachable";
          return (
            <Item key={t.provider} size="sm">
              <ItemMedia variant="icon">
                <ProviderMark id={MODEL_GROUP[t.provider]} label={PROVIDER_LABEL[t.provider]} />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="font-normal">{PROVIDER_LABEL[t.provider]}</ItemTitle>
                {/* The whole URL, since it is what the probe requests. */}
                <ItemDescription className="font-mono wrap-break-word">
                  {breakableUrl(t.url)}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <span
                  className={`text-sm tabular-nums transition-colors ${
                    probe === undefined
                      ? // No verdict yet: secondary text, not a status tone.
                        "text-muted-foreground"
                      : reachable
                        ? "text-success"
                        : "text-destructive"
                  }`}
                >
                  {outcomeText}
                  {/* A bare number does not say "reachable"; the word travels with it. */}
                  {reachable && (
                    <span className="sr-only"> · {S.settings.proxyProbeReachableState}</span>
                  )}
                </span>
              </ItemActions>
            </Item>
          );
        })}
      </SettingsCard>
    </>
  );
}
