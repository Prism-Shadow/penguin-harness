/**
 * A proxy's address on screen (proxy-address.ts): its password is never in it.
 *
 * - The box shows a mask in place of a password, whatever its length or its characters, and Save
 *   joins the two to the address as it was.
 * - Whatever one deletes from a saved address, in one stroke or in two, its password is not in the
 *   box; and what is put back is the address with its password.
 * - A mask that stands where no password can is not saved.
 * - An address without a password is shown as it is.
 * - A mask that was cut into is no password any more; one typed over it is the new password.
 * - The caret stays where the person was: behind the mask after a password's character.
 */
import { describe, expect, it } from "vitest";
import {
  PASSWORD_MASK as M,
  proxyAddressShape,
  typedAddress,
  wholeAddress,
} from "../proxy-address";
import { caretIn } from "../proxy-address-input";

/** What the box shows after each text typed into it in turn, the first a saved address. */
const typing = (...texts: string[]) =>
  texts.reduce((held, text) => typedAddress(text, held.password), typedAddress(""));

describe("a proxy address with a password", () => {
  for (const [address, shown] of [
    ["http://me:secret@10.0.0.2:3128", `http://me:${M}@10.0.0.2:3128`],
    ["me:s@10.0.0.2", `me:${M}@10.0.0.2`],
    ["socks5://me:p%40ss:w%2Frd@host:1080", `socks5://me:${M}@host:1080`],
    ["http://me:p@ss@host", `http://me:${M}@host`],
    ["http://:token@host:80", `http://:${M}@host:80`],
    ["me@corp:$&secret@host", `me@corp:${M}@host`],
  ] as const) {
    it(`shows ${shown}`, () => {
      const held = typedAddress(address);
      expect(held.text).toBe(shown);
      expect(wholeAddress(held)).toBe(address);
      expect(typedAddress(shown, held.password)).toEqual(held);
    });
  }

  it("keeps the password while something else is edited", () => {
    const saved = "http://me:secret@host:1";
    expect(wholeAddress(typing(saved, `http://you:${M}@other:1`))).toBe(
      "http://you:secret@other:1",
    );
    expect(wholeAddress(typing(saved, `http://me:${M}x@h`))).toBe("http://me:secretx@h");
  });

  it("never comes out, whatever is deleted, and is there again when that is put back", () => {
    for (const saved of ["http://me:secret@10.0.0.2:3128", "me:secret@host"]) {
      const { text } = typedAddress(saved);
      for (let from = 0; from < text.length; from++)
        for (let to = from + 1; to <= text.length; to++) {
          const cut = text.slice(0, from) + text.slice(to);
          const first = typing(saved, cut);
          expect(first.text, cut).not.toContain("secret");
          const mask = text.indexOf(M);
          if (from < mask + M.length && to > mask) continue;
          expect(first.text).toBe(cut);
          expect(wholeAddress(typedAddress(text, first.password)), cut).toBe(saved);
          // A second stroke somewhere else.
          for (let at = 0; at < cut.length; at++) {
            const twice = typedAddress(cut.slice(0, at) + cut.slice(at + 1), first.password);
            expect(twice.text, cut).not.toContain("secret");
          }
        }
    }
  });

  it("is not saved from where no password can stand", () => {
    const saved = "http://me:secret@host";
    for (const text of [
      `http://me${M}:n@host`,
      `http://me:${M}@ho••••••st`,
      `http://me${M}@host`,
      `http://me:${M}`,
      `://me:${M}@host`,
      `m e:${M}@host`,
    ])
      expect(wholeAddress(typing(saved, text)), text).toBeNull();
  });

  it("is not saved with a character that ends its part of the address", () => {
    for (const end of ["#", "/", "?", "\\"]) {
      for (const scheme of ["socks5://", "http://", ""]) {
        const typed = typing(`${scheme}me:20${end}secret@host:1080`);
        expect(wholeAddress(typed), typed.text).toBeNull();
        for (const name of [`me${end}`, `${end}me`, `me${end}x`]) {
          const named = typing(`${scheme}${name}:secret@host:1080`);
          expect(named.text, name).not.toContain("secret");
          expect(wholeAddress(named), named.text).toBeNull();
        }
        const saved = `${scheme}me:secret@host:1080`;
        expect(wholeAddress(typing(saved, `${scheme}me:${end}${M}@host:1080`)), end).toBeNull();
        expect(wholeAddress(typing(saved, `${scheme}me${end}:${M}@host:1080`)), end).toBeNull();
      }
    }
  });

  it("drops a password whose mask was cut into, and takes one typed over it", () => {
    const saved = "http://me:secret@h";
    expect(typing(saved, `http://me:${M.slice(1)}@h`)).toEqual({
      text: "http://me:@h",
      password: "",
    });
    expect(wholeAddress(typing(saved, "http://me:new@h"))).toBe("http://me:new@h");
    // A mask pasted into an address that has no password stands for nothing.
    expect(typing(`http://me:${M}@h`)).toEqual({ text: "http://me:@h", password: "" });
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
    expect(typedAddress(address)).toEqual({ text: address, password: "" });
  }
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
