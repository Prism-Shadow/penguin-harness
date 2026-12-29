/** What the model dialog asks the endpoint: a test, its protocol, what it takes in. */
import { useLayoutEffect, useRef, useState } from "react";
import type {
  ModelProtocolDetectRequest,
  ModelTestRequest,
  ModelVisionDetectRequest,
  ProviderConnectionDto,
} from "@prismshadow/penguin-server/api";
import { toast } from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  apiErrorText,
  redactSecrets,
  toastApiError,
  toastFailure,
  toldFailure,
} from "@prismshadow/penguin-web/internal";
import {
  detectableBaseUrl,
  needsProtocolDetectOnSave,
  protocolForPersist,
  type ProtocolClientType,
} from "./protocol-types";
import { toastDetectFailed, type DetectMiss } from "./detect-failure";
import { unroutableFix, type RowState } from "./model-rows";
import type { EffectiveConnection } from "@prismshadow/penguin-core/model-connection";

/** Which of a model's two input switches a probe can answer. */
export type InputKind = "vision" | "audioInput";

/** Who asked for the protocol: an input check reads the answer without changing the draft. */
type DetectMode = "manual" | "save" | "input";

/** `baseUrl` only when the protocol was served at another form of the URL than the one typed. */
interface DetectOutcome {
  clientType: string;
  baseUrl?: string;
}

export type ModelProbes = ReturnType<typeof useModelProbes>;

export function useModelProbes({
  projectId,
  form,
  isNew,
  canEdit,
  saving,
  group,
  inherited,
  set,
  patch,
  onDetected,
}: {
  projectId: string;
  form: RowState;
  isNew: boolean;
  canEdit: boolean;
  saving: boolean;
  group: ProviderConnectionDto | undefined;
  inherited: EffectiveConnection;
  /** An edit, which drops what was detected for the connection before it. */
  set: (patch: Partial<RowState>) => void;
  /** The connection an input check settled on, which keeps what was detected. */
  patch: (patch: Partial<RowState>) => void;
  onDetected: (kind: InputKind, supported: boolean) => void;
}) {
  const [testing, setTesting] = useState(false);
  const [detecting, setDetecting] = useState(false);
  /** The last run found nothing: the protocol in the URL field turns amber. */
  const [detectFailed, setDetectFailed] = useState(false);
  /** Only the newest run may apply its answer. */
  const detectSeq = useRef(0);
  const detectInFlight = useRef<Promise<DetectOutcome | null> | null>(null);
  const [detectingInput, setDetectingInput] = useState<InputKind | null>(null);
  const inputProbe = useRef<ModelVisionDetectRequest | null>(null);
  const effectiveClientType = form.clientType.trim() || inherited.clientType || "";
  const probeClientType = protocolForPersist(form.provider, form.clientType, inherited);
  // A paid probe belongs to the connection that started it: an edit or a close retires it.
  useLayoutEffect(() => {
    setDetectingInput(null);
    return () => {
      inputProbe.current = null;
    };
  }, [
    projectId,
    group,
    form.provider,
    form.modelId,
    probeClientType,
    form.baseUrl,
    form.apiKeyInput,
    form.clearApiKey,
  ]);

  /**
   * A model its group cannot route fails in MMSP's own vocabulary, so that case names the problem and
   * its way out; the upstream words go to the console. Any other failure relays them.
   */
  const reportTestFailure = (message: string, error?: unknown) => {
    let text = S.models.testFailed(message);
    if (unroutableFix(form.provider, form.modelId, effectiveClientType) !== null) {
      console.warn(`[models] ${form.provider}/${form.modelId.trim()}: ${message}`);
      text = S.models.testNotRoutable;
    }
    // A request that failed goes by the rule; an answer that says the test failed carries the
    // provider's own words in its report.
    if (error !== undefined) toastApiError(error, { text, what: "a model test failed" });
    else {
      toastFailure(
        toldFailure(text, {
          what: "a model test failed",
          facts: [["Model", `${form.provider}/${form.modelId.trim()}`]],
          detail: message === "" ? null : message,
        }),
      );
    }
  };

  /** Tests the draft as typed, saved or not. */
  const runTest = async () => {
    setTesting(true);
    try {
      // The base URL is always sent, null for none of the model's own.
      const key = form.apiKeyInput.trim();
      const bu = form.baseUrl.trim();
      const body: ModelTestRequest = {
        provider: form.provider,
        modelId: form.modelId.trim(),
        baseUrl: bu ? bu : null,
      };
      if (key) body.apiKey = key;
      else if (form.clearApiKey) body.clearApiKey = true;
      if (form.clientType.trim()) body.clientType = form.clientType.trim();
      // Also when off: a stored fast_mode must not decide the test.
      body.fastMode = form.fastMode;
      const res = await api.testModel(projectId, body);
      if (res.ok) toast.success(S.models.testOk(res.latencyMs ?? 0));
      else reportTestFailure(redactSecrets(res.message ?? ""));
    } catch (e) {
      reportTestFailure(apiErrorText(e), e);
    } finally {
      setTesting(false);
    }
  };

  /**
   * Asks the base URL which protocol it serves and takes the answer into the form; null when nothing
   * matched. Every failure says the same thing, the two a person can act on (key and URL). A run that
   * a manual pick or a newer run overtook changes and says nothing.
   */
  const detectOnce = async (mode: DetectMode): Promise<DetectOutcome | null> => {
    // A save goes on, on the compatible client, and says so.
    const failed = (miss: DetectMiss) => {
      if (mode === "input") return;
      setDetectFailed(true);
      if (mode === "save") toast.info(S.models.detectFellBack);
      else toastDetectFailed(miss);
    };
    const baseUrl = form.baseUrl.trim() || inherited.baseUrl?.trim() || "";
    if (!detectableBaseUrl(baseUrl)) {
      failed("check");
      return null;
    }
    const seq = ++detectSeq.current;
    setDetecting(true);
    setDetectFailed(false);
    try {
      const body: ModelProtocolDetectRequest = { baseUrl };
      const key = form.apiKeyInput.trim();
      if (key) body.apiKey = key;
      else if (form.clearApiKey) body.clearApiKey = true;
      const modelId = form.modelId.trim();
      if (modelId) {
        body.provider = form.provider;
        body.modelId = modelId;
      }
      const res = await api.detectProtocol(projectId, body);
      if (seq !== detectSeq.current) return null;
      if (res.detected) {
        // It may be served at a tidied-up form of the URL; a save must take that one.
        const served = res.baseUrl;
        const patch = served !== undefined && served !== baseUrl ? { baseUrl: served } : {};
        if (mode !== "input") set({ clientType: res.detected, ...patch });
        return { clientType: res.detected, ...patch };
      }
      failed("none");
      return null;
    } catch (error) {
      if (seq === detectSeq.current) failed({ error });
      return null;
    } finally {
      if (seq === detectSeq.current) setDetecting(false);
    }
  };

  /** A second trigger joins the run under way: Detect while a save is asking, or the other way. */
  const runDetect = (mode: DetectMode): Promise<DetectOutcome | null> => {
    if (detectInFlight.current) return detectInFlight.current;
    const run = detectOnce(mode).finally(() => {
      detectInFlight.current = null;
    });
    detectInFlight.current = run;
    return run;
  };

  const detectFromButton = async () => {
    const detected = await runDetect("manual");
    if (detected === null) return;
    const name = S.models.protocolNames[detected.clientType] ?? detected.clientType;
    toast.success(
      detected.baseUrl === undefined
        ? S.models.detectedProtocol(name)
        : S.models.detectedProtocolAndUrl(name, detected.baseUrl),
    );
  };

  // Only a deliberate click can start a billed completion. A failed request says nothing
  // about support, so only a definitive answer changes the switch.
  const detectInput = async (kind: InputKind) => {
    if (!isNew || !canEdit || saving || inputProbe.current) return;
    const modelId = form.modelId.trim();
    if (!modelId) {
      toast.error(S.models.detectInputNeedsId);
      return;
    }
    const body: ModelVisionDetectRequest = {
      provider: form.provider,
      modelId,
      baseUrl: form.baseUrl.trim() || null,
    };
    const key = form.apiKeyInput.trim();
    if (key) body.apiKey = key;
    else if (form.clearApiKey) body.clearApiKey = true;
    if (probeClientType) body.clientType = probeClientType;

    inputProbe.current = body;
    setDetectingInput(kind);
    const vision = kind === "vision";
    const detect = vision ? api.detectVision : api.detectAudio;
    const text = vision ? S.models.detectVisionFailed : S.models.detectAudioFailed;
    const what = vision ? "vision detection failed" : "audio detection failed";
    try {
      // Match the route Add would select. A generic Chat Completions fallback cannot
      // represent audio, even if this server also offers a compatible Responses endpoint.
      if (needsProtocolDetectOnSave("save", form.provider, form.clientType, inherited)) {
        const route = await runDetect("input");
        if (inputProbe.current !== body) return;
        if (route) {
          body.clientType = route.clientType;
          if (route.baseUrl) body.baseUrl = route.baseUrl;
        }
      }
      const res = await detect(projectId, body);
      if (inputProbe.current !== body) return;
      if (res.outcome === "supported" || res.outcome === "unsupported") {
        // Commit the connection and answer together. User edits go through set() above.
        if (!form.clientType.trim() && body.clientType) {
          patch({ clientType: body.clientType, baseUrl: body.baseUrl ?? "" });
        }
        const supported = res.outcome === "supported";
        onDetected(kind, supported);
        if (supported) toast.success(vision ? S.models.detectVisionOk : S.models.detectAudioOk);
        else toast.info(vision ? S.models.detectVisionNo : S.models.detectAudioNo);
      } else {
        toastFailure(
          toldFailure(text, {
            what,
            facts: [["Model", `${form.provider}/${modelId}`]],
            detail: res.message ?? null,
          }),
        );
      }
    } catch (error) {
      if (inputProbe.current === body) toastApiError(error, { text, what });
    } finally {
      if (inputProbe.current === body) {
        inputProbe.current = null;
        setDetectingInput(null);
      }
    }
  };

  /** A protocol of the model's own, or null to follow the group. */
  const pickProtocol = (clientType: ProtocolClientType | null) => {
    detectSeq.current++;
    setDetecting(false);
    setDetectFailed(false);
    set({ clientType: clientType ?? "" });
  };

  return {
    testing,
    detecting,
    detectFailed,
    detectingInput,
    runTest,
    detectFromButton,
    detectForSave: () => runDetect("save"),
    detectInput,
    pickProtocol,
    /** The URL was edited: what the last run said was about another endpoint. */
    forgetFailure: () => setDetectFailed(false),
  };
}
