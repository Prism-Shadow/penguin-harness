/**
 * Ed25519 signing and verification for `VerificationProof` using Node's built-in `node:crypto`
 * (zero third-party dependencies). L3 holds the private signing key; L2 adapters verify against
 * configured trusted L3 public keys.
 */
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  KeyObject,
  sign,
  verify,
} from "node:crypto";
import { computeProofSha256 } from "./hash.js";
import type { ProofSignature, VerificationProof } from "./types.js";

export const PROOF_SIGNATURE_DOMAIN = "rsi-proof-sig-v1\0";
export const PROOF_KEY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export const PROOF_SIGNATURE_VALUE_PATTERN = /^[A-Za-z0-9_-]+$/;

const SHA256_HEX = /^[0-9a-f]{64}$/;
const ED25519_RAW_BYTES = 32;
const ED25519_SIGNATURE_BYTES = 64;
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const PUBLIC_PEM_PATTERN =
  /^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----$/;
const PRIVATE_PEM_PATTERN =
  /^-----BEGIN PRIVATE KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PRIVATE KEY-----$/;

/** Accepted Ed25519 public key representations: `KeyObject`, single-block SPKI PEM, 32-byte raw `Uint8Array`, or canonical 43-char base64url raw string. */
export type ProofPublicKeyInput = KeyObject | string | Uint8Array;

/** Accepted Ed25519 private key representations: `KeyObject`, single-block PKCS#8 PEM, 32-byte raw seed `Uint8Array`, or canonical 43-char base64url raw seed string. */
export type ProofPrivateKeyInput = KeyObject | string | Uint8Array;

export interface ProofKeyPair {
  publicKeyPem: string;
  privateKeyPem: string;
  publicKeyBase64Url: string;
}

export interface SignProofOptions {
  key_id: string;
  privateKey: ProofPrivateKeyInput;
}

function decodeCanonicalBase64Url(value: unknown, expectedBytes: number): Buffer | null {
  if (typeof value !== "string") return null;
  const expectedLength = Math.ceil((expectedBytes * 4) / 3);
  if (value.length !== expectedLength || !PROOF_SIGNATURE_VALUE_PATTERN.test(value)) {
    return null;
  }
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length !== expectedBytes || bytes.toString("base64url") !== value) return null;
  return bytes;
}

function parseEd25519Key(
  input: ProofPublicKeyInput | ProofPrivateKeyInput,
  kind: "public" | "private",
): KeyObject {
  let key: KeyObject;
  if (input instanceof KeyObject) {
    key = input;
  } else if (typeof input === "string") {
    const trimmed = input.trim();
    if (trimmed.includes("-----BEGIN")) {
      const pemPattern = kind === "public" ? PUBLIC_PEM_PATTERN : PRIVATE_PEM_PATTERN;
      if (!pemPattern.test(trimmed)) {
        throw new TypeError(`Expected a single-block Ed25519 ${kind} PEM.`);
      }
      key = kind === "public" ? createPublicKey(trimmed) : createPrivateKey(trimmed);
    } else {
      const raw = decodeCanonicalBase64Url(input, ED25519_RAW_BYTES);
      if (raw === null) throw new TypeError(`Invalid Ed25519 ${kind} key encoding.`);
      key =
        kind === "public"
          ? createPublicKey({
              key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
              format: "der",
              type: "spki",
            })
          : createPrivateKey({
              key: Buffer.concat([ED25519_PKCS8_PREFIX, raw]),
              format: "der",
              type: "pkcs8",
            });
    }
  } else if (input instanceof Uint8Array) {
    if (input.byteLength !== ED25519_RAW_BYTES) {
      throw new RangeError(`Ed25519 raw ${kind} key must be ${ED25519_RAW_BYTES} bytes.`);
    }
    key =
      kind === "public"
        ? createPublicKey({
            key: Buffer.concat([ED25519_SPKI_PREFIX, input]),
            format: "der",
            type: "spki",
          })
        : createPrivateKey({
            key: Buffer.concat([ED25519_PKCS8_PREFIX, input]),
            format: "der",
            type: "pkcs8",
          });
  } else {
    throw new TypeError(`Unsupported Ed25519 ${kind} key input.`);
  }

  if (key.type !== kind || key.asymmetricKeyType !== "ed25519") {
    throw new TypeError(`Expected an Ed25519 ${kind} key.`);
  }
  return key;
}

/** Generate a fresh Ed25519 signing keypair for L3 `VerificationProof` issuance and L2 verification. */
export function generateProofKeyPair(): ProofKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ format: "pem", type: "spki" }) as string;
  const privateKeyPem = privateKey.export({ format: "pem", type: "pkcs8" }) as string;
  const spkiDer = publicKey.export({ format: "der", type: "spki" });
  const publicKeyBase64Url = spkiDer.subarray(ED25519_SPKI_PREFIX.length).toString("base64url");
  return { publicKeyPem, privateKeyPem, publicKeyBase64Url };
}

/** Domain-separated UTF-8 payload signed by Ed25519: `"rsi-proof-sig-v1\0" || proof_sha256`. */
export function proofSigningInput(proofSha256: string): Buffer {
  if (typeof proofSha256 !== "string" || !SHA256_HEX.test(proofSha256)) {
    throw new RangeError("proof_sha256 must be a 64-character lowercase hex digest.");
  }
  return Buffer.from(PROOF_SIGNATURE_DOMAIN + proofSha256, "utf8");
}

/** Sign an already-computed `proof_sha256` with an L3 Ed25519 private key. */
export function signProofDigest(proofSha256: string, options: SignProofOptions): ProofSignature {
  if (typeof options !== "object" || options === null) {
    throw new TypeError("options must be an object.");
  }
  if (typeof options.key_id !== "string" || !PROOF_KEY_ID_PATTERN.test(options.key_id)) {
    throw new RangeError("key_id does not match PROOF_KEY_ID_PATTERN.");
  }
  const payload = proofSigningInput(proofSha256);
  const key = parseEd25519Key(options.privateKey, "private");
  const rawSig = sign(null, payload, key);
  return {
    alg: "ed25519",
    key_id: options.key_id,
    value: rawSig.toString("base64url"),
  };
}

/** Recompute `proof_sha256` and attach an Ed25519 `signature` to a `VerificationProof`. */
export function signVerificationProof(
  proof: Omit<VerificationProof, "proof_sha256" | "signature"> | VerificationProof,
  options: SignProofOptions,
): VerificationProof {
  if (typeof proof !== "object" || proof === null || Array.isArray(proof)) {
    throw new TypeError("proof must be a plain object.");
  }
  const { proof_sha256: _hash, signature: _sig, ...body } = proof as Record<string, unknown>;
  const unsigned = body as Omit<VerificationProof, "proof_sha256" | "signature">;
  const proof_sha256 = computeProofSha256(unsigned);
  const signature = signProofDigest(proof_sha256, options);
  return { ...unsigned, proof_sha256, signature };
}

/** Verify an Ed25519 `ProofSignature` over `proof_sha256` against a trusted public key; never throws. */
export function verifyProofSignature(
  proofSha256: string,
  signature: ProofSignature,
  publicKey: ProofPublicKeyInput,
): boolean {
  try {
    if (typeof proofSha256 !== "string" || !SHA256_HEX.test(proofSha256)) return false;
    if (typeof signature !== "object" || signature === null) return false;
    if (signature.alg !== "ed25519") return false;
    if (typeof signature.key_id !== "string" || !PROOF_KEY_ID_PATTERN.test(signature.key_id)) {
      return false;
    }
    const sigBytes = decodeCanonicalBase64Url(signature.value, ED25519_SIGNATURE_BYTES);
    if (sigBytes === null) return false;
    const key = parseEd25519Key(publicKey, "public");
    return verify(null, proofSigningInput(proofSha256), key, sigBytes);
  } catch {
    return false;
  }
}
