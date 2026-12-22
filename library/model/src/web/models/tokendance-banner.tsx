/**
 * The banner above every group on the models page: TokenDance's own connect flow, offered as the
 * way to skip setting model keys by hand. The page shows it to the owner while the TokenDance
 * group has models and no stored key; once dismissed it stays hidden in this browser.
 *
 * It is a kit `Alert` (Notifications pattern: in the page, until what it offers is done or put
 * down): a wallet icon, the sentence, and its actions — Connect and a dismiss. The sponsor's name
 * is the one emphasis it carries, set in the sentence's medium weight; nothing about it moves.
 */
import { useState } from "react";
import { WalletIcon, XIcon } from "lucide-react";
import { providerInfo } from "../../model-catalog/index";
import {
  Alert,
  AlertAction,
  AlertTitle,
  Button,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

/** The group the banner connects: it is TokenDance's by name, so it names the group too. */
export const TOKENDANCE_PROVIDER_ID = "tokendance";

/**
 * The banner's sentence split around the brand name, so the name can carry its emphasis alone;
 * null when a wording does not carry the name, which then shows plain.
 */
export function splitBrand(text: string, brand: string): [before: string, after: string] | null {
  const at = brand === "" ? -1 : text.indexOf(brand);
  return at === -1 ? null : [text.slice(0, at), text.slice(at + brand.length)];
}

/** The localStorage key remembering the dismissal: a display preference of this browser. */
export const TOKENDANCE_BANNER_DISMISSED_KEY = "penguin.tokenDanceBannerDismissed";

/** Minimal storage surface; tests inject an in-memory one. */
export interface BannerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Storage that is missing or refuses to answer reads as "not dismissed": the banner shows. */
export function bannerDismissed(storage?: BannerStorage): boolean {
  try {
    return (storage ?? localStorage).getItem(TOKENDANCE_BANNER_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberDismissal(): void {
  try {
    localStorage.setItem(TOKENDANCE_BANNER_DISMISSED_KEY, "1");
  } catch {
    // The banner still goes away for this page view; only the memory of it is lost.
  }
}

export function TokenDanceBanner({ onConnect }: { onConnect: () => void }) {
  const [dismissed, setDismissed] = useState(() => bannerDismissed());
  if (dismissed) return null;
  const brand = providerInfo(TOKENDANCE_PROVIDER_ID)?.label ?? "TokenDance";
  const parts = splitBrand(S.models.tokenDanceBanner, brand);
  const dismiss = () => {
    rememberDismissal();
    setDismissed(true);
  };
  return (
    <Alert data-banner="tokendance">
      <WalletIcon />
      {/* The sentence in the body weight, so the brand's name alone carries the emphasis. */}
      <AlertTitle className="font-normal">
        <p>
          {parts === null ? (
            S.models.tokenDanceBanner
          ) : (
            <>
              {parts[0]}
              <span className="font-medium">{brand}</span>
              {parts[1]}
            </>
          )}
        </p>
      </AlertTitle>
      <AlertAction className="flex items-center gap-1">
        <Button size="sm" variant="outline" onClick={onConnect}>
          {S.models.oauthKey}
        </Button>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={S.common.close}
                onClick={dismiss}
              />
            }
          >
            <XIcon />
          </TooltipTrigger>
          <TooltipContent>{S.common.close}</TooltipContent>
        </Tooltip>
      </AlertAction>
    </Alert>
  );
}
