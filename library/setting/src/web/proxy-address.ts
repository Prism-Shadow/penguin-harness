/**
 * A proxy's address as a person reads and types it. It may hold a user name and a password
 * (`http://me:secret@10.0.0.2:3128`); a saved password is never on screen. The box holds a mask in
 * its place and nothing else does: the password is kept beside the text and joined with it again
 * only to be saved, so no edit, however it breaks the address, can bring it out.
 */

/** What stands in the box for a password, whatever its length. */
export const PASSWORD_MASK = "••••••";

/** What the box holds: its text, and the password its mask stands for (none without a mask). */
export interface TypedAddress {
  text: string;
  password: string;
}

/**
 * An address with a password: what is before it, the password, and "@" with what follows. The ":"
 * of a scheme is none that a password stands after, whole ("http://me@host") or half deleted
 * ("http:/me", "://me").
 */
const WITH_PASSWORD = /^(\s*(?:[a-z][a-z0-9+.-]*:\/\/[^:/\s]*:|[^:/\s]*:(?!\/)))(.+)(@[^@]*)$/i;

/**
 * What the box holds once `text` stands in it: a password in it goes behind the mask. A mask in
 * `text` is the password held before (`password`); one the person has cut into is no password any
 * more, so what is left of it goes.
 */
export function typedAddress(text: string, password = ""): TypedAddress {
  const whole = (dots: string) => dots === PASSWORD_MASK && password !== "";
  const [, before, typed, after] = WITH_PASSWORD.exec(text) ?? [];
  // A ":" before the mask is the one it stands after ("http:me:••••••@host"): nothing joins it.
  if (before !== undefined && typed !== undefined && !/:.*•/.test(typed)) {
    const next = typed.replace(/•+/g, (dots) => (whole(dots) ? password : ""));
    return { text: [before, next && PASSWORD_MASK, after].join(""), password: next };
  }
  // No address with a password as it stands: the mask waits in it for the rest to be put right.
  const shown = text.replace(/•+/g, (dots) => (whole(dots) ? dots : ""));
  return { text: shown, password: shown.includes(PASSWORD_MASK) ? password : "" };
}

/** What ends the part of an address a name and a password stand in, where it is not written "%23". */
const ENDS_LOGIN = /[/?#\\]/;

/**
 * The address to save, with its password. Null, so that nothing is sent, when the password would
 * end up as something else: the mask stands where no password can, or the name or the password has
 * a character that ends their part of an address (a "#" makes the rest a fragment, which the
 * server would show in clear).
 */
export function wholeAddress({ text, password }: TypedAddress): string | null {
  const [, before, masked, after] = WITH_PASSWORD.exec(text) ?? [];
  if (before === undefined || after === undefined) return text.includes("•") ? null : text;
  const name = before.replace(/^\s*[a-z][a-z0-9+.-]*:\/\//i, "");
  const misplaced = masked !== PASSWORD_MASK || [name, after].some((part) => part.includes("•"));
  return misplaced || ENDS_LOGIN.test(name + password) ? null : [before, password, after].join("");
}

function parsed(address: string): URL | null {
  const typed = address.trim();
  if (typed === "" || /\s/.test(typed)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`);
    return url.hostname === "" ? null : url;
  } catch {
    return null;
  }
}

/**
 * Whether typed text could be a proxy address at all: one token, and a host once a scheme is
 * assumed for a bare "host:port". Which schemes are supported stays the server's call.
 */
export function proxyAddressShape(text: string): boolean {
  // Blank clears the address: follow the system proxy.
  return text.trim() === "" || parsed(text) !== null;
}
