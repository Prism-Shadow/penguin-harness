/**
 * The protocol control at the end of a base URL field: the grey protocol path that field always
 * showed, as the protocol picker itself.
 *
 * The path is the one the MMSP client appends to the base URL (`/responses` / `/v1/messages` /
 * `/chat/completions` / `/v1beta/models` / `/stream`), one to one with the protocols it offers.
 * So the trigger keeps showing the live path, and pressing it opens a kit `DropdownMenu` of the
 * protocols (PROTOCOL_CLIENT_TYPES), each a radio row with its name over the path it appends:
 * the manual override.
 *
 * Selection only. The Detect action sits beside the field's label, where the reason it cannot
 * run yet can be said; this menu reflects a run in progress (the chevron turns into a spinner)
 * and one that found nothing (the warning mark before the path), since the value being
 * determined is the one it shows. The words for either outcome go in a toast.
 *
 * It is drawn as an `InputGroupButton`, so it goes inside an `InputGroupAddon` at the field's
 * end; the menu is the kit's, portalled, so a dialog at phone width never clips it. On a phone the
 * path stands under the address (`useSuffixAlign`): beside it, it left room for one letter.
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

/**
 * The menu's optional first row, which sets no protocol of its own: "Not set" in the group
 * settings (each model then decides, by its own protocol or its id), "Follow group" in a model
 * dialog whose group decides a protocol. It is the checked row while the value is null.
 */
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
   * Protocol the selector currently represents, or null when none is set. With no `follow` row
   * that means none has been chosen yet (a fresh custom model): null renders the placeholder
   * label and leaves every menu row unchecked — nothing may look selected that the user did not
   * select. With one, null is that row's choice, and it is the row shown checked.
   *
   * A stored protocol outside the menu's (a group's `client_type` set from the CLI, say) gets a
   * row of its own, checked, under the follow row: the menu shows what is stored rather than
   * misstating it, and picking that row changes nothing.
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
