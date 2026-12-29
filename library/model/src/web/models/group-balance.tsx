/**
 * A provider's balance: in its header, with a menu to pin and refresh it, and beside the user name.
 * One that can't be read is a muted dash, not an error: nobody here made a mistake.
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
  toast,
} from "@prismshadow/penguin-kit";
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

/** The amount, the sentence spoken behind it, and when it was read or why it wasn't. */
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

/** Pin, refresh, and when it was read. The pin is per account, so members have it too. */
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

/** Read again when the connection changes: the old reading is then another account's. */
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
  if (state?.answer?.ok !== true) toast.info(balanceView(state, provider.label, currency).updated);
}

/** Null when none is pinned or its Project is out of reach. Read again every five minutes. */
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

/** Part of the account menu's trigger, so it has no hint of its own. */
export function PinnedBalanceBadge() {
  const view = usePinnedBalanceView();
  if (view === null) return null;
  return (
    <IconText
      className="style-penguin shrink-0 text-xs text-muted-foreground tabular-nums"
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
