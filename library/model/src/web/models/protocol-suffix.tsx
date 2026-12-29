/**
 * The path at the end of a base URL field, which opens the menu of protocols, each with the path it
 * adds. It only picks: Detect stands at the field's label. A run in progress spins here and a
 * failed one is marked. On a phone the path stands under the address (`useSuffixAlign`).
 */
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  InputGroupButton,
  Spinner,
  cn,
  useIsMobile,
} from "@prismshadow/penguin-kit";
import { ChevronDownIcon, TriangleAlertIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import { protocolPathForModel } from "./protocol-path";
import { PROTOCOL_CLIENT_TYPES, type ProtocolClientType } from "./protocol-types";

/** Whether a value is one of the protocols the menu always lists. */
function isPickerProtocol(value: string): value is ProtocolClientType {
  return (PROTOCOL_CLIENT_TYPES as readonly string[]).includes(value);
}

/** Whether the last detection run left something to warn about (drives the warning ink). */
export type ProtocolDetectTone = "ok" | "warn" | null;

/** The first row, which sets no protocol: "Not set" for a provider, "Follow group" for a model. */
export interface ProtocolFollowOption {
  label: string;
  /** What following resolves to, as the row's second line (a protocol's name, say). */
  description?: string;
  onPick: () => void;
}

/** The radio value of the follow row: no protocol id can take this form. */
const FOLLOW = "\u0000follow";

/** Where the path stands in the address field: at its end, or on a phone under the address. */
export function useSuffixAlign(): "inline-end" | "block-end" {
  return useIsMobile() ? "block-end" : "inline-end";
}

export function ProtocolSuffixMenu({
  value,
  path,
  detecting,
  tone,
  follow,
  disabled = false,
  onPick,
}: {
  /**
   * Null is the follow row, or nothing chosen yet, where nothing may look chosen. A stored one
   * outside the menu gets a row of its own.
   */
  value: ProtocolClientType | string | null;
  /** Trigger text: the live protocol path, or the "pick one" placeholder while unset. */
  path: string;
  /** A detection run is in flight (started from the field's Detect). */
  detecting: boolean;
  /** `warn` puts the warning mark before the path (nothing matched / detection failed). */
  tone: ProtocolDetectTone;
  follow?: ProtocolFollowOption | undefined;
  /** Closed to picks: a request that speaks the current protocol is running (the add-group import's fetch or save). */
  disabled?: boolean;
  onPick: (clientType: ProtocolClientType) => void;
}) {
  const stored = value !== null && !isPickerProtocol(value) ? value : null;
  // Unset reads as "not selected" everywhere it is announced, not as a default — unless there
  // is something to follow, which is then what null chose.
  const name =
    value === null
      ? path === S.models.protocolUnset
        ? path
        : (follow?.label ?? S.models.protocolUnset)
      : (S.models.protocolNames[value] ?? value);
  // With nothing chosen and nothing to follow, no row is checked.
  const checked = value === null ? (follow !== undefined ? FOLLOW : "") : value;

  const pick = (next: string) => {
    if (next === FOLLOW) follow?.onPick();
    else if (isPickerProtocol(next)) onPick(next);
    // The stored row is what is already set: picking it changes nothing.
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <InputGroupButton
            aria-label={`${S.models.protocol}: ${name}`}
            className="font-mono text-muted-foreground"
          />
        }
      >
        {tone === "warn" && <TriangleAlertIcon aria-hidden className="text-warning-mark" />}
        <span className="truncate">{path}</span>
        {detecting ? <Spinner aria-label={S.models.detecting} /> : <ChevronDownIcon />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuRadioGroup value={checked} onValueChange={(next) => pick(String(next))}>
          {follow !== undefined && (
            <ProtocolRow value={FOLLOW} label={follow.label} description={follow.description} />
          )}
          {stored !== null && (
            <ProtocolRow
              value={stored}
              label={S.models.protocolNames[stored] ?? stored}
              path={protocolPathForModel("custom", stored)}
            />
          )}
          {PROTOCOL_CLIENT_TYPES.map((t) => (
            <ProtocolRow
              key={t}
              value={t}
              label={S.models.protocolNames[t] ?? t}
              // The path this protocol appends: the string the trigger shows, so the menu
              // explains what the end of the field means.
              path={protocolPathForModel("custom", t)}
            />
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One row of the menu: the protocol's name over the path it appends, or a plain description. */
function ProtocolRow({
  value,
  label,
  path,
  description,
}: {
  value: string;
  label: string;
  path?: string;
  description?: string | undefined;
}) {
  const second = path ?? description;
  return (
    <DropdownMenuRadioItem value={value} closeOnClick className="items-start">
      <span className="flex min-w-0 flex-1 flex-col">
        <span>{label}</span>
        {second !== undefined && (
          <span className={cn("text-xs text-muted-foreground", path !== undefined && "font-mono")}>
            {second}
          </span>
        )}
      </span>
    </DropdownMenuRadioItem>
  );
}
