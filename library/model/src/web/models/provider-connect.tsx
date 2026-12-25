/**
 * What stands over the models of a provider that is not connected yet: the way to connect it, as one
 * quiet row. One that signs a person in offers that first, and a key typed by hand in a second row;
 * every other one takes the key at once. A provider on the person's own address (Custom, vLLM, one
 * they added) needs that address too, so it leads to its settings.
 *
 * The key is written as the provider's own (`PUT …/models/providers/:id { apiKey }`), for all its
 * models. Connect stays pressable: with nothing typed it says so under the field.
 */
import { useId, useRef, useState } from "react";
import type { ProviderConnectionResponse } from "@prismshadow/penguin-server/api";
import {
  Button,
  FieldError,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Link,
  PasswordInput,
  Spinner,
} from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import { S, toastApiError } from "@prismshadow/penguin-web/internal";
import type { ModelProviderInfo } from "../../model-catalog/index";
import { hasConnectFlow } from "./group-header";
import { isCustomLikeGroup } from "./protocol-types";
import { TOKENDANCE_PROVIDER_ID } from "./tokendance";

export function ProviderConnect({
  projectId,
  provider,
  draft,
  onDraft,
  busy,
  onSignIn,
  onSettings,
  onConnected,
}: {
  projectId: string;
  provider: ModelProviderInfo;
  /** The key as typed: the page holds it, so that another provider can be looked at meanwhile. */
  draft: string;
  onDraft: (key: string) => void;
  busy: boolean;
  /** Starts the provider's own sign-in. */
  onSignIn: () => void;
  onSettings: () => void;
  onConnected: (res: ProviderConnectionResponse) => void;
}) {
  const problem = useId();
  const field = useRef<HTMLInputElement>(null);
  const [asked, setAsked] = useState(false);
  const [saving, setSaving] = useState(false);
  const flow = hasConnectFlow(provider);
  const missing = asked && draft.trim() === "";

  const connect = async () => {
    if (draft.trim() === "") {
      setAsked(true);
      field.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const res = await api.putProviderConnection(projectId, provider.id, { apiKey: draft.trim() });
      onDraft("");
      onConnected(res);
    } catch (e) {
      toastApiError(e);
    } finally {
      setSaving(false);
    }
  };

  if (isCustomLikeGroup(provider.id)) {
    return (
      <Item variant="muted">
        <ItemContent>
          <ItemTitle>{S.models.ownAddress}</ItemTitle>
          <ItemDescription>{S.models.ownAddressHint}</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button disabled={busy} onClick={onSettings}>
            {S.models.ownAddressAction}
          </Button>
        </ItemActions>
      </Item>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {flow && (
        <Item variant="muted">
          <ItemContent>
            <ItemTitle>{S.models.connectBySignIn(provider.label)}</ItemTitle>
            <ItemDescription>
              {provider.id === TOKENDANCE_PROVIDER_ID
                ? S.defaultModels.tokendance
                : S.models.signInHint}
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button disabled={busy} onClick={onSignIn}>
              {S.models.signInAction}
            </Button>
          </ItemActions>
        </Item>
      )}
      <Item
        variant="muted"
        render={
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void connect();
            }}
          />
        }
      >
        {/* Its words, then the way to a key: at the two ends of a line of their own on a phone. */}
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1 @max-lg/list-detail:basis-full @max-lg/list-detail:justify-between">
          <ItemTitle>{flow ? S.models.connectOrKey : S.models.connectByKey}</ItemTitle>
          {provider.apiKeyUrl !== undefined && (
            <Link href={provider.apiKeyUrl} external variant="standalone">
              {S.models.getKey}
            </Link>
          )}
        </div>
        <ItemActions className="min-w-0 items-start @max-lg/list-detail:basis-full">
          <div className="flex w-56 min-w-0 flex-col gap-2 @max-lg/list-detail:flex-1">
            <PasswordInput
              ref={field}
              autoComplete="off"
              value={draft}
              onChange={(e) => onDraft(e.target.value)}
              aria-label={S.models.apiKey}
              placeholder={S.models.pasteKey}
              aria-invalid={missing || undefined}
              aria-describedby={missing ? problem : undefined}
            />
            {missing && <FieldError id={problem}>{S.models.apiKeyRequired}</FieldError>}
          </div>
          <Button type="submit" variant={flow ? "outline" : "default"} disabled={busy || saving}>
            {saving && <Spinner />}
            {S.models.oauthKey}
          </Button>
        </ItemActions>
      </Item>
    </div>
  );
}
