/**
 * The protocol control that lives INSIDE the right edge of the config dialog's base URL
 * field — it is the grey protocol-path suffix that field always had, promoted from a
 * passive label into the protocol picker itself.
 *
 * The suffix already displayed the very thing this control selects: the path the MMSP
 * client appends to the base URL (`/responses` / `/v1/messages` / `/chat/completions` /
 * `/v1beta/models` / `/stream`), which is one-to-one with the protocol clients it offers. So
 * protocol selection reuses that component rather than occupying a form row of their own: the
 * trigger keeps showing the live path, and clicking it opens a menu of the protocols
 * (PROTOCOL_CLIENT_TYPES; name as the row title, the appended path as its description) — the
 * manual override.
 *
 * Selection only. The detect ACTION lives at the base URL field's top-right, next to its
 * label (per maintainer: same placement idiom as the API key field's "get API key" link),
 * because detection is gated on the API key and a disabled menu row cannot carry that
 * reason where the user is looking. This menu still *reflects* a run in progress — the
 * trigger spins, and an inconclusive run tints it amber — since the value being determined
 * is the one it displays.
 *
 * Built on the shared Dropdown primitive in portal mode, which is what makes this safe
 * inside a Modal at phone widths: the panel is mounted on document.body at fixed viewport
 * coordinates (no ancestor overflow can clip it), clamped to stay on-screen, flipped up
 * when there is no room below, capped to the room it does have, and wired into the shared
 * Escape-layer stack plus arrow-key navigation.
 *
 * State is rendered without ever changing the trigger's width, so the in-field padding the
 * base URL input reserves for it never has to move: "detecting" swaps the chevron for a
 * spinner of the same box, and the warning state (nothing matched / detection failed) is
 * colour-only. The message itself goes in the base URL field's own text slot below — see
 * the call site — so no extra row appears in the happy path.
 */
import { useState } from "react";
import { ChevronDown } from "@prismshadow/penguin-ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Spinner,
} from "@prismshadow/penguin-ui/primitives";
// This menu is an OptionMenu by hand (its trigger lives inside the base URL field, which
// OptionMenu cannot do), so it takes its rows from the Menu family rather than re-spelling
// them — a change to the family reaches it.
import { S, toneInk } from "@prismshadow/penguin-web/internal";
import { protocolPathForModel } from "./protocol-path";
import { PROTOCOL_CLIENT_TYPES, type ProtocolClientType } from "./protocol-types";

/** Whether a value is one of the protocols the menu always lists. */
function isPickerProtocol(value: string): value is ProtocolClientType {
  return (PROTOCOL_CLIENT_TYPES as readonly string[]).includes(value);
}

/** Whether the last detection run left something to warn about (drives the amber trigger). */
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
  /** A detection run is in flight (started from the field's top-right button). */
  detecting: boolean;
  /** `warn` paints the trigger amber (nothing matched / detection failed); the wording lives below the field. */
  tone: ProtocolDetectTone;
  follow?: ProtocolFollowOption | undefined;
  /** Closed to picks: a request that speaks the current protocol is running (the add-group import's fetch or save). */
  disabled?: boolean;
  onPick: (clientType: ProtocolClientType) => void;
}) {
  const [open, setOpen] = useState(false);
  const stored = value !== null && !isPickerProtocol(value) ? value : null;
  // Unset reads as "not selected" everywhere it is announced, not as a default — unless there
  // is something to follow, which is then what null chose.
  const name =
    value === null
      ? (follow?.label ?? S.models.protocolUnset)
      : (S.models.protocolNames[value] ?? value);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} className="flex">
      <DropdownMenuTrigger>
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`${S.models.protocol}: ${name}`}
          data-tooltip={S.models.protocolTriggerTitle(name)}
          data-tooltip-extra
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
          className={
            "flex items-center gap-1 rounded px-1 py-0.5 font-mono text-xs transition-colors duration-150 " +
            "disabled:pointer-events-none disabled:opacity-60 " +
            "hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-gray-400/30 dark:hover:bg-gray-800 " +
            (tone === "warn"
              ? `${toneInk.attention} hover:text-amber-700 dark:hover:text-amber-300`
              : "text-gray-400 hover:text-gray-700 dark:hover:text-gray-200")
          }
        >
          <span className="truncate">{path}</span>
          {/* Same 10px box as the chevron it replaces: switching to the busy state must not
              resize the trigger, or the input's reserved padding would jump mid-detection. */}
          {detecting ? <Spinner size="xs" label={S.models.detecting} /> : <ChevronDown size={10} />}
        </button>
      </DropdownMenuTrigger>
      {/* Right-aligned under the field's right edge, where the trigger sits; DropdownMenu still
          clamps the panel into the viewport, so a phone-width dialog keeps every row on screen. */}
      <DropdownMenuContent
        density="sm"
        menuClass="w-72 max-w-[calc(100vw-2rem)] origin-top-right"
        portal={{ direction: "down", align: "right" }}
      >
        {follow !== undefined && (
          <DropdownMenuRadioItem
            checked={value === null}
            onSelect={() => {
              setOpen(false);
              follow.onPick();
            }}
            description={follow.description}
          >
            {follow.label}
          </DropdownMenuRadioItem>
        )}
        {stored !== null && (
          <DropdownMenuRadioItem
            checked
            onSelect={() => setOpen(false)}
            description={
              <span className="font-mono">{protocolPathForModel("custom", stored)}</span>
            }
          >
            {S.models.protocolNames[stored] ?? stored}
          </DropdownMenuRadioItem>
        )}
        {PROTOCOL_CLIENT_TYPES.map((t) => (
          <DropdownMenuRadioItem
            key={t}
            checked={t === value}
            onSelect={() => {
              setOpen(false);
              onPick(t);
            }}
            // The path this protocol appends: the same string the trigger shows, so the menu
            // explains what the suffix in the field means.
            description={<span className="font-mono">{protocolPathForModel("custom", t)}</span>}
          >
            {S.models.protocolNames[t] ?? t}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
