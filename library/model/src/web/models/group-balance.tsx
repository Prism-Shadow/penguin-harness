/**
 * A group's balance where it is shown: in its header on the models page — one control, the
 * amount with a small chevron, opening a menu — and beside the user name in the sidebar's user
 * row. Both read the one store in balance.ts, and both show the amount in the display currency
 * the cost center and the model prices use.
 *
 * The header's menu (a kit `DropdownMenu`) is three short lines: pin the balance at the sidebar's
 * bottom-left (beside the user name), refresh it, and — not a row to choose — when it was read, or
 * why the last read failed or was not made. A balance that cannot be read is a muted dash, never red
 * text: it is information about an account, not an error the user made on this page. A group on an
 * address of its own keeps the dash and the menu too: a balance pinned before it moved is unpinned
 * there.
 */
import { useEffect, useRef } from "react";
import { ChevronDownIcon } from "lucide-react";
import { type ModelProviderInfo, providerInfo } from "../../model-catalog/index";
import type { ProviderConnectionDto } from "@prismshadow/penguin-server/api";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconText,
  Spinner,
} from "@prismshadow/penguin-kit";
import { toastInfo } from "@prismshadow/penguin-ui";
import {
  S,
  formatDateTime,
  useLocalShown,
  useProject,
  useTheme,
  Currency,
  MENU_KEY,
} from "@prismshadow/penguin-web/internal";
import {
  displayBalance,
  formatBalance,
  isPinned,
  readBalance,
  requestBalance,
  setPinnedBalance,
  useBalance,
  usePinnedBalance,
  type BalanceState,
} from "./balance";

import { ProviderMark } from "../brand-mark";

/** How often the pinned balance is read again while the app is open (plus once per page load). */
export const PINNED_BALANCE_REFRESH_MS = 5 * 60 * 1000;

/**
 * What a balance reads as: the text shown — the amount in the display currency — the sentence
 * spoken behind it (the vendor's own figures and the read time, or why there is no balance),
 * and the balance menu's last line: when it was read, or why there is none.
 */
export function balanceView(
  state: BalanceState | undefined,
  label: string,
  currency: Currency,
): { text: string; title: string; updated: string } {
  const answer = state?.answer;
  if (answer === undefined) {
    if (state?.requestError !== undefined) {
      const failed = S.models.balanceFailed(state.requestError);
      return { text: "—", title: failed, updated: failed };
    }
    // Nothing read yet: a quiet placeholder, not a dash, which would claim a failure.
    return {
      text: "…",
      title: S.models.balanceTitle(label, "…", "…"),
      updated: S.models.balanceUpdatedAt("…"),
    };
  }
  if (answer.ok) {
    const time = formatDateTime(answer.fetchedAt);
    const title = S.models.balanceTitle(label, formatBalance(answer), time);
    return {
      text: displayBalance(answer, currency),
      title: answer.available === false ? `${title} · ${S.models.balanceUnavailable}` : title,
      updated: S.models.balanceUpdatedAt(time),
    };
  }
  if (answer.error === "custom_base_url") {
    const reason = S.models.balanceOwnAddress(label);
    return { text: "—", title: reason, updated: reason };
  }
  const reason = S.models.balanceErrors[answer.error] ?? answer.message;
  const failed = S.models.balanceFailed(
    answer.status !== undefined ? `${reason}${S.models.balanceStatus(answer.status)}` : reason,
  );
  return { text: "—", title: failed, updated: failed };
}

/**
 * The balance menu's body, three lines: pin (or unpin) at the sidebar's bottom-left, refresh,
 * and when the balance was read (or why the read failed). The pin is per account, so a
 * member's menu holds it too. The last line is no item: it is information, not a row to choose.
 */
export function BalanceMenu({
  pinned,
  updated,
  onPin,
  onRefresh,
}: {
  pinned: boolean;
  /** When the balance was read, or why the read failed (balanceView's `updated`). */
  updated: string;
  onPin: () => void;
  onRefresh: () => void;
}) {
  return (
    <DropdownMenuContent align="end" className="w-56">
      <DropdownMenuGroup>
        <DropdownMenuItem hotkey={MENU_KEY.pin} onClick={onPin}>
          {pinned ? S.models.unpinBalance : S.models.pinBalance}
        </DropdownMenuItem>
        <DropdownMenuItem hotkey={MENU_KEY.reload} onClick={onRefresh}>
          {S.models.balanceRefresh}
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <p data-slot="balance-updated" className="text-muted-foreground px-2 py-1.5 text-xs">
        {updated}
      </p>
    </DropdownMenuContent>
  );
}

/**
 * A group's balance in its header: the amount and a chevron, opening the balance menu. Read once
 * when the header mounts, and again, past the server's cache, from the menu's refresh and when the
 * group's connection changes: the reading on screen is then another account's, or no longer one
 * this group may ask for. While a re-read runs, a spinner stands where the chevron was.
 */
export function GroupBalance({
  projectId,
  provider,
  connection,
}: {
  projectId: string;
  provider: ModelProviderInfo;
  /** The group's stored connection. */
  connection: ProviderConnectionDto | undefined;
}) {
  const state = useBalance(projectId, provider.id);
  const pinned = isPinned(usePinnedBalance(), projectId, provider.id);
  const { currency } = useTheme();
  const connected = JSON.stringify([
    connection?.baseUrl,
    connection?.clientType,
    connection?.apiKeyMasked,
    connection?.createdAt,
  ]);
  const asked = useRef<{ projectId: string; connected: string } | null>(null);
  useEffect(() => {
    const before = asked.current;
    asked.current = { projectId, connected };
    const changed = before?.projectId === projectId && before.connected !== connected;
    void requestBalance(projectId, provider.id, changed);
  }, [projectId, provider.id, connected]);
  const { text, title, updated } = balanceView(state, provider.label, currency);
  const refreshing = state?.loading === true && state.answer !== undefined;
  // Without a figure there is nothing to show: the "…" menu asks again and says why. A pinned one
  // stays, so that it can be unpinned here.
  if (state?.answer?.ok !== true && !pinned) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-busy={refreshing || undefined}
            className="text-muted-foreground tabular-nums"
          />
        }
      >
        {text}
        <span className="sr-only"> · {title}</span>
        {refreshing ? <Spinner /> : <ChevronDownIcon data-icon="inline-end" />}
      </DropdownMenuTrigger>
      <BalanceMenu
        pinned={pinned}
        updated={updated}
        onPin={() => setPinnedBalance(pinned ? null : { projectId, provider: provider.id })}
        onRefresh={() => void requestBalance(projectId, provider.id, true)}
      />
    </DropdownMenu>
  );
}

/** Asks for a balance that isn't on screen, and says why when there is still none. */
export async function askBalance(
  projectId: string,
  provider: ModelProviderInfo,
  currency: Currency,
): Promise<void> {
  await requestBalance(projectId, provider.id, true);
  const state = readBalance(projectId, provider.id);
  if (state?.answer?.ok !== true) toastInfo(balanceView(state, provider.label, currency).updated);
}

/**
 * The pinned balance as the sidebar shows it, or null when nothing is pinned or the pinned
 * Project is no longer one this user can open. Reads it when mounted — once per page load —
 * and every five minutes after that; never faster.
 */
export function usePinnedBalanceView(): { provider: string; text: string; title: string } | null {
  const pin = usePinnedBalance();
  const { projects } = useProject();
  const { currency } = useTheme();
  const reachable = pin !== null && projects.some((p) => p.projectId === pin.projectId);
  const projectId = reachable ? pin.projectId : null;
  const provider = pin?.provider ?? "";
  const state = useBalance(projectId, provider);
  // Asked once this window's own content is on screen: the vendor's answer never holds it.
  const shown = useLocalShown();
  useEffect(() => {
    if (projectId === null || !shown) return;
    void requestBalance(projectId, provider);
    const timer = window.setInterval(
      () => void requestBalance(projectId, provider),
      PINNED_BALANCE_REFRESH_MS,
    );
    return () => window.clearInterval(timer);
  }, [projectId, provider, shown]);
  if (projectId === null) return null;
  return { provider, ...balanceView(state, providerInfo(provider)?.label ?? provider, currency) };
}

/**
 * The pinned balance beside the user name: the group's logo and the amount, muted. It sits
 * inside the account menu's trigger, so it carries no hint of its own; the sentence behind it
 * is spoken with the trigger's name.
 */
export function PinnedBalanceBadge() {
  const view = usePinnedBalanceView();
  if (view === null) return null;
  return (
    <IconText
      className="shrink-0 text-xs text-muted-foreground tabular-nums"
      icon={
        <ProviderMark
          id={view.provider}
          label={providerInfo(view.provider)?.label ?? view.provider}
          className="size-3.5"
        />
      }
    >
      {view.text}
      <span className="sr-only"> · {view.title}</span>
    </IconText>
  );
}
