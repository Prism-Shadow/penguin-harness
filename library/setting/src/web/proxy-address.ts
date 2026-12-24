/**
 * A proxy's address as a person reads and types it. It may hold a user name and a password
 * (`http://me:secret@10.0.0.2:3128`); the password is never on screen: the box shows a mask in its
 * place, a drawing or a sentence only where the proxy is (`proxyPlace`).
 */

/** What stands in the box for a password, whatever its length. */
export const PASSWORD_MASK = "••••••";

/**
 * An address with a password: what is before it, the password, and "@" with what follows. The ":"
 * of a scheme ("http://me@host") is none that a password stands after.
 */
const WITH_PASSWORD = /^(\s*(?:[a-z][a-z0-9+.-]*:\/\/)?[^:@/\s]*:)(?!\/\/)(.+)(@[^@]*)$/i;

/** The address with the mask in place of its password. */
export function maskedAddress(address: string): string {
  return address.replace(WITH_PASSWORD, (_, before: string, _password, after: string) =>
    [before, PASSWORD_MASK, after].join(""),
  );
}

/**
 * What the box's `text` stands for: its mask is the password `address` had. A mask the person has
 * cut into is no password any more, so what is left of it goes.
 */
export function unmaskedAddress(text: string, address: string): string {
  const password = WITH_PASSWORD.exec(address)?.[2];
  return text.replace(/•+/g, (dots) =>
    dots === PASSWORD_MASK && password !== undefined ? password : "",
  );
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

/**
 * Where a stored address leads, in a few words: the host and the port, after the scheme when it is
 * not plain http. No user name, no password, no path. Null when it is no address.
 */
export function proxyPlace(address: string): string | null {
  const url = parsed(address);
  if (url === null) return null;
  return url.protocol === "http:" ? url.host : `${url.protocol}//${url.host}`;
}
