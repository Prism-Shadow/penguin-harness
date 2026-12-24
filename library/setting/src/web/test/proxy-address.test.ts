/**
 * A proxy's address on screen (proxy-address.ts): its password is never in it.
 *
 * - The box shows a mask in place of a password, whatever its length or its characters, and what it
 *   stands for comes back when the box is read.
 * - An address without a password is shown as it is.
 * - A mask that was cut into is no password any more; one typed over it is the new password.
 * - The caret stays where the person was: behind the mask after a password's character.
 * - The drawing's text has the host, the port and any scheme but http, and nothing of a user.
 */
import { describe, expect, it } from "vitest";
import {
  PASSWORD_MASK as M,
  maskedAddress,
  proxyAddressShape,
  proxyPlace,
  unmaskedAddress,
} from "../proxy-address";
import { caretIn } from "../proxy-address-input";

describe("a proxy address with a password", () => {
  for (const [address, shown] of [
    ["http://me:secret@10.0.0.2:3128", `http://me:${M}@10.0.0.2:3128`],
    ["me:s@10.0.0.2", `me:${M}@10.0.0.2`],
    ["socks5://me:p%40ss:w/rd@host:1080", `socks5://me:${M}@host:1080`],
    ["http://me:p@ss@host", `http://me:${M}@host`],
    ["http://:token@host:80", `http://:${M}@host:80`],
  ] as const) {
    it(`shows ${shown}`, () => {
      expect(maskedAddress(address)).toBe(shown);
      expect(unmaskedAddress(shown, address)).toBe(address);
      expect(maskedAddress(shown)).toBe(shown);
    });
  }

  it("keeps the password while something else is edited", () => {
    expect(unmaskedAddress(`http://you:${M}@other:1`, "http://me:secret@host:1")).toBe(
      "http://you:secret@other:1",
    );
    expect(unmaskedAddress(`http://me:${M}x@h`, "http://me:secret@h")).toBe("http://me:secretx@h");
  });

  it("drops a password whose mask was cut into, and takes one typed over it", () => {
    expect(unmaskedAddress(`http://me:${M.slice(1)}@h`, "http://me:secret@h")).toBe("http://me:@h");
    expect(unmaskedAddress("http://me:new@h", "http://me:secret@h")).toBe("http://me:new@h");
    // A mask pasted into an address that has no password stands for nothing.
    expect(unmaskedAddress(`http://me:${M}@h`, "")).toBe("http://me:@h");
  });

  it("puts the caret behind the mask after a character of the password", () => {
    const typed = "http://me:n@h";
    expect(caretIn(`http://me:${M}@h`, typed, "http://me:n".length)).toBe(`http://me:${M}`.length);
    // In the middle of a password there is no middle to stand in.
    expect(caretIn(`http://me:${M}@h`, "http://me:abc@h", "http://me:ab".length)).toBe(
      `http://me:${M}`.length,
    );
    expect(caretIn(`http://me:${M}@host`, "http://me:n@host", "http://me:n@ho".length)).toBe(
      `http://me:${M}@ho`.length,
    );
  });
});

it("shows an address without a password as it is", () => {
  for (const address of [
    "",
    "10.0.0.2:3128",
    "http://host:8080",
    "http://me@host",
    "http://[::1]:80",
  ]) {
    expect(maskedAddress(address)).toBe(address);
  }
});

it("names where the proxy is, without the user", () => {
  expect(proxyPlace("http://me:secret@10.0.0.2:3128")).toBe("10.0.0.2:3128");
  expect(proxyPlace("socks5://me:secret@host:1080/x?y=secret")).toBe("socks5://host:1080");
  expect(proxyPlace("https://host:8443")).toBe("https://host:8443");
  expect(proxyPlace("")).toBeNull();
});

it("tells what can be an address at all", () => {
  expect(["", "host", "host:80", "http://me:x@host"].map(proxyAddressShape)).toEqual([
    true,
    true,
    true,
    true,
  ]);
  expect(["a b", "http://"].map(proxyAddressShape)).toEqual([false, false]);
});
