/**
 * Ed25519 signing and verification for `VerificationProof` (`signature.ts` and Step 1/2 in `proof.ts`).
 *
 * - Given RFC 8032 §7.1 TV1 key material and PRFC-0028's official proof, `signVerificationProof`
 *   preserves `proof_sha256`, produces the deterministic golden Ed25519 signature, and verifies
 *   against raw `Uint8Array` (including non-zero `byteOffset` views), base64url, PEM, and `KeyObject`.
 * - Given a freshly generated keypair (`generateProofKeyPair`) or rotated `trusted_keys` map,
 *   signing with `KeyObject`, 32-byte base64url seed, or PKCS#8 PEM succeeds and verifies by `key_id`.
 * - Given a signed proof (with or without unknown extension fields), `computeProofSha256` ignores
 *   `signature` and reproduces the exact digest; resealing an edit without re-signing fails Step 2.
 * - Given malformed PEMs (private PEM passed as public key, multi-block PEM, trailing garbage),
 *   wrong key types (X25519, EC, RSA), wrong lengths, or non-canonical 32B/64B base64url strings,
 *   key parsers throw and `verifyProofSignature` cleanly returns `false` without throwing.
 * - Given arbitrary runtime non-string / `null` / `undefined` inputs, `verifyProofSignature` never
 *   throws and never coerces `null`/`undefined` into valid `key_id` or `value` strings, while
 *   `signProofDigest` / `proofSigningInput` throw explicit `TypeError` / `RangeError`.
 * - Given `require_signature: false` alongside `trusted_keys` (including `{}`), unsigned proofs pass
 *   for soft rollout while any attached signature is still verified against `trusted_keys`.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  computeProofSha256,
  generateProofKeyPair,
  proofSigningInput,
  signProofDigest,
  signVerificationProof,
  verifyProofSignature,
  verifyVerificationProof,
  type ProofSignature,
  type ProofVerificationContext,
} from "../src/index.js";
import { PRFC_CONTEXT, prfcProof, PRFC_VECTORS, resealed } from "./helpers.js";

// RFC 8032 §7.1 Test Vector 1 key material.
const RFC8032_TV1_SEED_HEX = "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60";
const RFC8032_TV1_PUB_HEX = "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a";
const RFC8032_TV1_PUB_B64U = "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo";
const TEST_KEY_ID = "l3-test-2026-01";
const EXPECTED_PRFC_SIG =
  "6ZR7R3tOGQYOWPvuovZzYcKvUmlny4Muh8L2X_BQjBGdJOCQnbJeFNls507Tj04fVOIpz7yyIsuvaZ35w-pTAQ";

const TV1_SEED = Buffer.from(RFC8032_TV1_SEED_HEX, "hex");
const TV1_SEED_B64U = TV1_SEED.toString("base64url");
const TV1_PRIV_KEY = createPrivateKey({
  key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), TV1_SEED]),
  format: "der",
  type: "pkcs8",
});
const TV1_PRIV_PEM = TV1_PRIV_KEY.export({ format: "pem", type: "pkcs8" }) as string;

const TV1_PUB_RAW = Buffer.from(RFC8032_TV1_PUB_HEX, "hex");
const TV1_PUB_KEY = createPublicKey({
  key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), TV1_PUB_RAW]),
  format: "der",
  type: "spki",
});
const TV1_PUB_PEM = TV1_PUB_KEY.export({ format: "pem", type: "spki" }) as string;

function withOffsetView(bytes: Uint8Array, prefixLen = 7): Uint8Array {
  const backing = new Uint8Array(prefixLen + bytes.byteLength + 5);
  backing.fill(0xaa);
  backing.set(bytes, prefixLen);
  return backing.subarray(prefixLen, prefixLen + bytes.byteLength);
}

function flipLastBase64UrlBit(value: string): string {
  const chars = value.split("");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const lastIdx = alphabet.indexOf(chars[chars.length - 1]!);
  chars[chars.length - 1] = alphabet[lastIdx ^ 1]!;
  return chars.join("");
}

function withKeys(
  trusted_keys?: ProofVerificationContext["trusted_keys"],
  require_signature?: boolean,
): ProofVerificationContext {
  return {
    ...PRFC_CONTEXT,
    ...(trusted_keys !== undefined ? { trusted_keys } : {}),
    ...(require_signature !== undefined ? { require_signature } : {}),
  };
}

describe("VerificationProof Ed25519 signature", () => {
  it("produces the exact deterministic RFC 8032 golden vector and verifies across key formats including non-zero byteOffset views", () => {
    const offsetSeed = withOffsetView(TV1_SEED, 9);
    const offsetPub = withOffsetView(TV1_PUB_RAW, 11);

    const signed = signVerificationProof(prfcProof(), {
      key_id: TEST_KEY_ID,
      privateKey: offsetSeed,
    });
    expect(signed.proof_sha256).toBe(PRFC_VECTORS.proof_sha256);
    expect(signed.signature).toEqual({
      alg: "ed25519",
      key_id: TEST_KEY_ID,
      value: EXPECTED_PRFC_SIG,
    });

    for (const priv of [TV1_SEED, TV1_SEED_B64U, TV1_PRIV_PEM, TV1_PRIV_KEY]) {
      const sig = signProofDigest(PRFC_VECTORS.proof_sha256, {
        key_id: TEST_KEY_ID,
        privateKey: priv,
      });
      expect(sig.value).toBe(EXPECTED_PRFC_SIG);
    }

    for (const pub of [TV1_PUB_RAW, offsetPub, RFC8032_TV1_PUB_B64U, TV1_PUB_PEM, TV1_PUB_KEY]) {
      expect(verifyProofSignature(signed.proof_sha256, signed.signature!, pub)).toBe(true);
      expect(verifyVerificationProof(signed, withKeys({ [TEST_KEY_ID]: pub }))).toEqual({
        ok: true,
      });
    }
  });

  it("supports generateProofKeyPair round-trip and key_id rotation", () => {
    const k1 = generateProofKeyPair();
    const k2 = generateProofKeyPair();
    const signed = signVerificationProof(prfcProof(), {
      key_id: "l3-2026-q4",
      privateKey: k2.privateKeyPem,
    });

    expect(
      verifyVerificationProof(
        signed,
        withKeys({ "l3-2026-q3": k1.publicKeyBase64Url, "l3-2026-q4": k2.publicKeyPem }),
      ),
    ).toEqual({ ok: true });
  });

  it("keeps computeProofSha256 compatible with signed proofs and unknown extension fields", () => {
    const signed = signVerificationProof(prfcProof(), {
      key_id: TEST_KEY_ID,
      privateKey: TV1_SEED,
    });
    const { proof_sha256: _h, ...withoutHash } = signed;
    expect(computeProofSha256(withoutHash)).toBe(PRFC_VECTORS.proof_sha256);

    const extended = signVerificationProof(
      { ...prfcProof(), note: "hi" } as unknown as ReturnType<typeof prfcProof>,
      { key_id: TEST_KEY_ID, privateKey: TV1_SEED },
    );
    expect(
      verifyVerificationProof(extended, withKeys({ [TEST_KEY_ID]: RFC8032_TV1_PUB_B64U })),
    ).toEqual({
      ok: true,
    });

    const tampered = { ...(extended as unknown as Record<string, unknown>), note: "bye" };
    expect(
      verifyVerificationProof(tampered, withKeys({ [TEST_KEY_ID]: RFC8032_TV1_PUB_B64U })),
    ).toMatchObject({ step: 2, reason: "proof_sha256_mismatch" });
  });

  it("remains backward-compatible when neither trusted_keys nor require_signature is set", () => {
    expect(verifyVerificationProof(prfcProof(), PRFC_CONTEXT)).toEqual({ ok: true });

    const signed = signVerificationProof(prfcProof(), {
      key_id: TEST_KEY_ID,
      privateKey: TV1_SEED,
    });
    expect(verifyVerificationProof(signed, PRFC_CONTEXT)).toEqual({ ok: true });
  });

  it("supports soft rollout when require_signature is false alongside trusted_keys", () => {
    const signed = signVerificationProof(prfcProof(), {
      key_id: TEST_KEY_ID,
      privateKey: TV1_SEED,
    });
    const untrustedSigned = signVerificationProof(prfcProof(), {
      key_id: "unknown-key",
      privateKey: TV1_SEED,
    });
    const forgedSig = {
      ...signed,
      signature: { ...signed.signature!, value: flipLastBase64UrlBit(signed.signature!.value) },
    };

    const softWithKey = withKeys({ [TEST_KEY_ID]: RFC8032_TV1_PUB_B64U }, false);
    expect(verifyVerificationProof(prfcProof(), softWithKey)).toEqual({ ok: true });
    expect(verifyVerificationProof(signed, softWithKey)).toEqual({ ok: true });
    expect(verifyVerificationProof(untrustedSigned, softWithKey)).toEqual({
      ok: false,
      step: 2,
      reason: "proof_key_untrusted",
      details: { key_id: "unknown-key" },
    });
    expect(verifyVerificationProof(forgedSig, softWithKey)).toEqual({
      ok: false,
      step: 2,
      reason: "proof_signature_invalid",
      details: { key_id: TEST_KEY_ID },
    });

    const softEmpty = withKeys({}, false);
    expect(verifyVerificationProof(prfcProof(), softEmpty)).toEqual({ ok: true });
    expect(verifyVerificationProof(signed, softEmpty)).toEqual({
      ok: false,
      step: 2,
      reason: "proof_key_untrusted",
      details: { key_id: TEST_KEY_ID },
    });

    const strictEmpty = withKeys({});
    expect(verifyVerificationProof(prfcProof(), strictEmpty)).toEqual({
      ok: false,
      step: 2,
      reason: "proof_signature_missing",
      details: {},
    });
    expect(verifyVerificationProof(signed, strictEmpty)).toEqual({
      ok: false,
      step: 2,
      reason: "proof_key_untrusted",
      details: { key_id: TEST_KEY_ID },
    });
  });

  it.each([
    ["null signature", null, "signature"],
    ["array signature", [], "signature"],
    [
      "unsupported alg",
      { alg: "hmac-sha256", key_id: TEST_KEY_ID, value: EXPECTED_PRFC_SIG },
      "signature.alg",
    ],
    ["empty key_id", { alg: "ed25519", key_id: "", value: EXPECTED_PRFC_SIG }, "signature.key_id"],
    [
      "invalid key_id",
      { alg: "ed25519", key_id: "bad/key", value: EXPECTED_PRFC_SIG },
      "signature.key_id",
    ],
    [
      "padded base64 value",
      { alg: "ed25519", key_id: TEST_KEY_ID, value: "abc==" },
      "signature.value",
    ],
  ])("step 1 rejects %s as proof_malformed", (_label, signature, path) => {
    const proof = { ...(prfcProof() as unknown as Record<string, unknown>), signature };
    expect(
      verifyVerificationProof(proof, withKeys({ [TEST_KEY_ID]: RFC8032_TV1_PUB_B64U })),
    ).toEqual({
      ok: false,
      step: 1,
      reason: "proof_malformed",
      details: { path },
    });
  });

  it("step 2 rejects unsigned proof when trusted_keys or require_signature is provided", () => {
    expect(
      verifyVerificationProof(prfcProof(), withKeys({ [TEST_KEY_ID]: RFC8032_TV1_PUB_B64U })),
    ).toEqual({
      ok: false,
      step: 2,
      reason: "proof_signature_missing",
      details: {},
    });

    expect(verifyVerificationProof(prfcProof(), withKeys(undefined, true))).toEqual({
      ok: false,
      step: 2,
      reason: "proof_signature_missing",
      details: {},
    });
  });

  it("step 2 rejects unknown key_id and prototype property names without leaking secrets", () => {
    const signed = signVerificationProof(prfcProof(), {
      key_id: "unknown-key",
      privateKey: TV1_SEED,
    });
    expect(
      verifyVerificationProof(signed, withKeys({ [TEST_KEY_ID]: RFC8032_TV1_PUB_B64U })),
    ).toEqual({
      ok: false,
      step: 2,
      reason: "proof_key_untrusted",
      details: { key_id: "unknown-key" },
    });

    for (const protoKey of ["toString", "constructor"]) {
      const protoSigned = signVerificationProof(prfcProof(), {
        key_id: protoKey,
        privateKey: TV1_SEED,
      });
      expect(
        verifyVerificationProof(protoSigned, withKeys({ [TEST_KEY_ID]: RFC8032_TV1_PUB_B64U })),
      ).toEqual({
        ok: false,
        step: 2,
        reason: "proof_key_untrusted",
        details: { key_id: protoKey },
      });
    }

    expect(
      verifyVerificationProof(
        {
          ...signed,
          signature: { ...signed.signature!, key_id: "__proto__" },
        },
        withKeys({ [TEST_KEY_ID]: RFC8032_TV1_PUB_B64U }),
      ),
    ).toEqual({
      ok: false,
      step: 1,
      reason: "proof_malformed",
      details: { path: "signature.key_id" },
    });

    expect(verifyVerificationProof(signed, withKeys(undefined, true))).toEqual({
      ok: false,
      step: 2,
      reason: "proof_key_untrusted",
      details: { key_id: "unknown-key" },
    });
  });

  it("step 2 rejects tampered, truncated, oversized, non-canonical, wrong-key, and domain-less signatures", () => {
    const signed = signVerificationProof(prfcProof(), {
      key_id: TEST_KEY_ID,
      privateKey: TV1_SEED,
    });
    const ctx = withKeys({ [TEST_KEY_ID]: RFC8032_TV1_PUB_B64U });

    // Flip first byte of raw signature
    const rawSig = Buffer.from(signed.signature!.value, "base64url");
    rawSig[0] = (rawSig[0] ?? 0) ^ 0x01;
    expect(
      verifyVerificationProof(
        { ...signed, signature: { ...signed.signature!, value: rawSig.toString("base64url") } },
        ctx,
      ),
    ).toEqual({
      ok: false,
      step: 2,
      reason: "proof_signature_invalid",
      details: { key_id: TEST_KEY_ID },
    });

    // Wrong length (short and oversized)
    for (const badValue of ["AAAA", "A".repeat(10_000)]) {
      expect(
        verifyVerificationProof(
          { ...signed, signature: { ...signed.signature!, value: badValue } },
          ctx,
        ),
      ).toEqual({
        ok: false,
        step: 2,
        reason: "proof_signature_invalid",
        details: { key_id: TEST_KEY_ID },
      });
    }

    // Non-canonical trailing bits (86 base64url chars for 64 bytes: last char has 2 unused bits)
    expect(
      verifyVerificationProof(
        {
          ...signed,
          signature: {
            ...signed.signature!,
            value: flipLastBase64UrlBit(signed.signature!.value),
          },
        },
        ctx,
      ),
    ).toEqual({
      ok: false,
      step: 2,
      reason: "proof_signature_invalid",
      details: { key_id: TEST_KEY_ID },
    });

    // Different private key
    const other = generateProofKeyPair();
    const otherSigned = signVerificationProof(prfcProof(), {
      key_id: TEST_KEY_ID,
      privateKey: other.privateKeyPem,
    });
    expect(verifyVerificationProof(otherSigned, ctx)).toEqual({
      ok: false,
      step: 2,
      reason: "proof_signature_invalid",
      details: { key_id: TEST_KEY_ID },
    });

    // Missing domain prefix (signed raw proof_sha256 directly)
    const noDomainSig = sign(null, Buffer.from(signed.proof_sha256, "utf8"), TV1_PRIV_KEY).toString(
      "base64url",
    );
    expect(
      verifyVerificationProof(
        { ...signed, signature: { ...signed.signature!, value: noDomainSig } },
        ctx,
      ),
    ).toEqual({
      ok: false,
      step: 2,
      reason: "proof_signature_invalid",
      details: { key_id: TEST_KEY_ID },
    });
  });

  it("rejects private PEMs, multi-block/dirty PEMs, wrong key types, wrong lengths, and non-canonical 32B base64url keys", () => {
    const signed = signVerificationProof(prfcProof(), {
      key_id: TEST_KEY_ID,
      privateKey: TV1_SEED,
    });
    const { publicKey: rsaPub, privateKey: rsaPriv } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    const { publicKey: xPub, privateKey: xPriv } = generateKeyPairSync("x25519");
    const { publicKey: ecPub, privateKey: ecPriv } = generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });

    const multiBlockPubPem = `${TV1_PUB_PEM}\n${TV1_PUB_PEM}`;
    const dirtyPubPem = `garbage\n${TV1_PUB_PEM}\nextra`;
    const nonCanonicalPubB64u = flipLastBase64UrlBit(RFC8032_TV1_PUB_B64U);

    for (const badPub of [
      TV1_PRIV_PEM,
      TV1_PRIV_KEY,
      multiBlockPubPem,
      dirtyPubPem,
      nonCanonicalPubB64u,
      new Uint8Array(31),
      new Uint8Array(33),
      "not-a-key",
      "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----",
      rsaPub,
      xPub,
      ecPub,
    ]) {
      expect(verifyProofSignature(signed.proof_sha256, signed.signature!, badPub)).toBe(false);
      expect(verifyVerificationProof(signed, withKeys({ [TEST_KEY_ID]: badPub }))).toEqual({
        ok: false,
        step: 2,
        reason: "proof_signature_invalid",
        details: { key_id: TEST_KEY_ID },
      });
    }

    const multiBlockPrivPem = `${TV1_PRIV_PEM}\n${TV1_PRIV_PEM}`;
    const dirtyPrivPem = `garbage\n${TV1_PRIV_PEM}`;
    const nonCanonicalSeedB64u = flipLastBase64UrlBit(TV1_SEED_B64U);

    for (const badPriv of [
      TV1_PUB_PEM,
      TV1_PUB_KEY,
      multiBlockPrivPem,
      dirtyPrivPem,
      nonCanonicalSeedB64u,
      new Uint8Array(31),
      new Uint8Array(33),
      rsaPriv,
      xPriv,
      ecPriv,
      123 as unknown as Uint8Array,
    ]) {
      expect(() =>
        signProofDigest(PRFC_VECTORS.proof_sha256, {
          key_id: TEST_KEY_ID,
          privateKey: badPriv,
        }),
      ).toThrow();
    }
  });

  it("never throws or coerces malformed runtime inputs in verifyProofSignature and validates signing inputs", () => {
    const signed = signVerificationProof(prfcProof(), {
      key_id: TEST_KEY_ID,
      privateKey: TV1_SEED,
    });

    expect(
      verifyProofSignature(null as unknown as string, signed.signature!, RFC8032_TV1_PUB_B64U),
    ).toBe(false);
    expect(
      verifyProofSignature(123 as unknown as string, signed.signature!, RFC8032_TV1_PUB_B64U),
    ).toBe(false);
    expect(
      verifyProofSignature(
        signed.proof_sha256,
        null as unknown as ProofSignature,
        RFC8032_TV1_PUB_B64U,
      ),
    ).toBe(false);
    expect(
      verifyProofSignature(
        signed.proof_sha256,
        "sig" as unknown as ProofSignature,
        RFC8032_TV1_PUB_B64U,
      ),
    ).toBe(false);
    expect(
      verifyProofSignature(
        signed.proof_sha256,
        { alg: "ed25519", key_id: null as unknown as string, value: signed.signature!.value },
        RFC8032_TV1_PUB_B64U,
      ),
    ).toBe(false);
    expect(
      verifyProofSignature(
        signed.proof_sha256,
        {
          alg: "ed25519",
          key_id: undefined as unknown as string,
          value: signed.signature!.value,
        },
        RFC8032_TV1_PUB_B64U,
      ),
    ).toBe(false);
    expect(
      verifyProofSignature(
        signed.proof_sha256,
        { alg: "ed25519", key_id: TEST_KEY_ID, value: null as unknown as string },
        RFC8032_TV1_PUB_B64U,
      ),
    ).toBe(false);
    expect(
      verifyProofSignature(
        signed.proof_sha256,
        { alg: "ed25519", key_id: TEST_KEY_ID, value: 123 as unknown as string },
        RFC8032_TV1_PUB_B64U,
      ),
    ).toBe(false);

    expect(() => proofSigningInput("not-hex")).toThrow(RangeError);
    expect(() => proofSigningInput(null as unknown as string)).toThrow(RangeError);
    expect(() =>
      signProofDigest(PRFC_VECTORS.proof_sha256, {
        key_id: null as unknown as string,
        privateKey: TV1_SEED,
      }),
    ).toThrow(RangeError);
    expect(() =>
      signProofDigest(PRFC_VECTORS.proof_sha256, {
        key_id: undefined as unknown as string,
        privateKey: TV1_SEED,
      }),
    ).toThrow(RangeError);
    expect(() =>
      signProofDigest(PRFC_VECTORS.proof_sha256, { key_id: "bad/id", privateKey: TV1_SEED }),
    ).toThrow(RangeError);
    expect(() =>
      signProofDigest(
        PRFC_VECTORS.proof_sha256,
        null as unknown as { key_id: string; privateKey: Uint8Array },
      ),
    ).toThrow(TypeError);
    expect(proofSigningInput(PRFC_VECTORS.proof_sha256).toString("utf8")).toBe(
      `rsi-proof-sig-v1\0${PRFC_VECTORS.proof_sha256}`,
    );

    // Resealing an edited proof without re-signing invalidates its old signature under trusted_keys.
    const edited = resealed((p) => {
      p.delta.score = 19;
      p.signature = signed.signature;
    });
    expect(
      verifyVerificationProof(edited, withKeys({ [TEST_KEY_ID]: RFC8032_TV1_PUB_B64U })),
    ).toEqual({
      ok: false,
      step: 2,
      reason: "proof_signature_invalid",
      details: { key_id: TEST_KEY_ID },
    });
  });
});
