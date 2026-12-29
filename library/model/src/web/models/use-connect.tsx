/** Signing in to a provider, and the default model a new key offers. */
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import type { DefaultModelOffer, ModelRefDto } from "@prismshadow/penguin-server/api";
import { toast } from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  useAuth,
  userProviderInfo,
  requestDefaultModels,
} from "@prismshadow/penguin-web/internal";
import {
  clearDraftModelRef,
  dispatchChatDefaultsChanged,
} from "@prismshadow/penguin-web/internal-hub";
import {
  MODEL_PROVIDERS,
  providerInfo,
  type ModelProviderBridgeAuth,
} from "../../model-catalog/index";
import { groupKeyReaches } from "@prismshadow/penguin-core/model-connection";
import { CONNECT_PARAM } from "../connect-link";
import { KeyAuthDialog, type KeyAuthTexts } from "./key-auth-dialog";
import { ConnectDefaultOfferConfirm } from "./connect-default-offer";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import type { ModelsTable } from "./use-models-table";
import { ModelOAuthDialog } from "./model-oauth-dialog";

/**
 * The sign-in a provider's catalog entry names (`bridgeAuth`); the dialog is the same for all of them.
 * Built per call: this module's body can run before the web host's barrel has its endpoints.
 */
function keyAuth(): Record<
  ModelProviderBridgeAuth["flow"],
  { endpoints: api.KeyAuthEndpoints; texts: KeyAuthTexts }
> {
  return {
    "penguin-go": {
      endpoints: api.platformAuthEndpoints,
      texts: {
        intro: S.models.platformKeyIntro,
        appliedBody: S.models.platformKeyAppliedBody,
        errors: S.models.platformKeyErrors,
      },
    },
    modelscope: {
      endpoints: api.modelScopeAuthEndpoints,
      texts: {
        intro: S.models.modelScopeKeyIntro,
        appliedBody: S.models.modelScopeKeyAppliedBody,
        errors: S.models.modelScopeKeyErrors,
      },
    },
  };
}

/** Connecting a provider by signing in, and what a new key leads to. */
export function useConnect(
  projectId: string | null,
  isOwner: boolean,
  { rows, providers, reload, setDefaultModel }: ModelsTable,
) {
  const userId = useAuth().user?.userId ?? null;
  /** The provider whose sign-in is open. */
  const [oauthFor, setOauthFor] = useState<string | null>(null);
  // Known when the dialog closes: it reports the outcome first, in place of a toast that would go up
  // while the person is in the other tab. A cancelled sign-in changed nothing and reads nothing.
  const keyLanded = useRef(false);
  const landedOffer = useRef<DefaultModelOffer | undefined>(undefined);
  /** A connect's offer of its provider's model as the default, while the question is open. */
  const [defaultOffer, setDefaultOffer] = useState<DefaultModelOffer | null>(null);

  // The first-run guide's 「连接」, once: not again on a reload or Back.
  const [searchParams, setSearchParams] = useSearchParams();
  const connectAsked = searchParams.get(CONNECT_PARAM);
  useEffect(() => {
    if (connectAsked === null || rows === null) return;
    const next = new URLSearchParams(searchParams);
    next.delete(CONNECT_PARAM);
    setSearchParams(next, { replace: true });
    if (isOwner && providerInfo(connectAsked)?.bridgeAuth !== undefined) setOauthFor(connectAsked);
  }, [connectAsked, rows, isOwner, searchParams, setSearchParams]);

  const followDefault = (ref: ModelRefDto) => {
    if (!projectId) return;
    if (userId) clearDraftModelRef(userId, projectId);
    dispatchChatDefaultsChanged({ projectId, defaultModel: ref });
  };

  /** A first connection opens the settings with any new defaults already stored. */
  const offerDefault = (offer: DefaultModelOffer) => {
    if (offer.current === undefined) {
      if (providerInfo(offer.model.provider)?.connectTools) followDefault(offer.model);
      requestDefaultModels();
    } else setDefaultOffer(offer);
  };

  const signIn = (id: string) => {
    keyLanded.current = false;
    setOauthFor(id);
  };
  const landed = (_applied: number, offer: DefaultModelOffer | undefined) => {
    keyLanded.current = true;
    landedOffer.current = offer;
  };
  const close = () => {
    setOauthFor(null);
    if (keyLanded.current) reload();
    if (landedOffer.current !== undefined) offerDefault(landedOffer.current);
    keyLanded.current = false;
    landedOffer.current = undefined;
  };
  /** How many of its models use the provider's key: no key of their own, and one that reaches them. */
  const keyUsers = (id: string) =>
    rows?.filter(
      (r) =>
        r.provider === id &&
        !r.credential?.apiKeyMasked &&
        groupKeyReaches(r.originalBaseUrl, providers[id]?.baseUrl),
    ).length ?? 0;

  const flow = oauthFor === null ? undefined : providerInfo(oauthFor)?.bridgeAuth?.flow;
  const oauthKeyAuth = flow === undefined ? null : keyAuth()[flow];
  const dialogs = (
    <>
      {/* Not held back by `rows`: it outlives a reload of the table, and mounted anew it would open
          another authorization. */}
      {projectId &&
        oauthFor !== null &&
        (oauthKeyAuth !== null ? (
          <KeyAuthDialog
            projectId={projectId}
            providerLabel={
              MODEL_PROVIDERS.find((provider) => provider.id === oauthFor)?.label ?? oauthFor
            }
            count={keyUsers(oauthFor)}
            endpoints={oauthKeyAuth.endpoints}
            texts={oauthKeyAuth.texts}
            onClose={close}
            onApplied={landed}
          />
        ) : (
          <ModelOAuthDialog
            projectId={projectId}
            provider={MODEL_PROVIDERS.find((p) => p.id === oauthFor) ?? userProviderInfo(oauthFor)}
            count={keyUsers(oauthFor)}
            onClose={close}
            onApplied={landed}
          />
        ))}

      <DialogPresence
        when={projectId && rows && defaultOffer !== null ? { projectId, rows, defaultOffer } : null}
      >
        {({ projectId, rows, defaultOffer }, presence) => (
          <ConnectDefaultOfferConfirm
            {...presence}
            projectId={projectId}
            offer={defaultOffer}
            rows={rows}
            onClose={() => setDefaultOffer(null)}
            onAccepted={(ref) => {
              setDefaultModel(ref);
              followDefault(ref);
            }}
          />
        )}
      </DialogPresence>
    </>
  );
  return { signIn, offerDefault, dialogs };
}
