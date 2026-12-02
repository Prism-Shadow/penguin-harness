import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const MASTER_KEY_NAME = "master.key";
const ENVELOPE_PREFIX = "v1:";
const AAD_PREFIX = "rsi-control-token-v1\0";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const HEX_32 = /^[0-9a-fA-F]{64}$/;
const B64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const B64_32 = /^[A-Za-z0-9+/]{43}=$/;

export type ControlTokenCryptoErrorCode = "malformed" | "decrypt_failed";

export class ControlTokenCryptoError extends Error {
  readonly name = "ControlTokenCryptoError";

  constructor(
    readonly code: ControlTokenCryptoErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export function masterKeyPath(dataDir: string): string {
  return path.join(dataDir, MASTER_KEY_NAME);
}

export function parseMasterKey(raw: string, label = "master_key"): Buffer {
  const trimmed = raw.trim();
  if (HEX_32.test(trimmed)) {
    const key = Buffer.from(trimmed, "hex");
    if (key.length === KEY_BYTES) return key;
  }
  if (trimmed.length === 43 && B64URL_PATTERN.test(trimmed)) {
    const key = Buffer.from(trimmed, "base64url");
    if (key.length === KEY_BYTES && key.toString("base64url") === trimmed) return key;
  }
  if (B64_32.test(trimmed)) {
    const key = Buffer.from(trimmed, "base64");
    if (key.length === KEY_BYTES && key.toString("base64") === trimmed) return key;
  }
  throw new Error(`${label} must be a 32-byte key encoded as 64 hex chars or base64/base64url.`);
}

/**
 * `RSI_MASTER_KEY` wins and is not written to disk.
 * Otherwise loads `<dataDir>/master.key` or creates a 32-byte key atomically at mode 0o600.
 */
export function loadOrCreateMasterKey(dataDir: string, envMasterKey?: string): Buffer {
  if (envMasterKey !== undefined && envMasterKey !== "") {
    return parseMasterKey(envMasterKey, "RSI_MASTER_KEY");
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const file = masterKeyPath(dataDir);
  const existing = readKeyFile(file);
  if (existing !== null) return parseMasterKey(existing, file);

  const key = randomBytes(KEY_BYTES);
  const encoded = key.toString("base64url");
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${encoded}\n`, { mode: 0o600 });
  try {
    fs.chmodSync(tmp, 0o600);
  } catch {
    // Windows may ignore POSIX mode bits; file remains owner-written.
  }
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    const raced = readKeyFile(file);
    if (raced !== null) return parseMasterKey(raced, file);
    throw err;
  }
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Best-effort on Windows.
  }
  return key;
}

export function encryptControlToken(
  masterKey: Buffer,
  sourceId: string,
  plaintext: string,
): string {
  assertMasterKey(masterKey);
  if (plaintext === "") {
    throw new ControlTokenCryptoError("malformed", "control_token plaintext cannot be empty.");
  }
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", masterKey, iv);
  cipher.setAAD(Buffer.from(`${AAD_PREFIX}${sourceId}`, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENVELOPE_PREFIX}${iv.toString("base64url")}.${ciphertext.toString("base64url")}.${tag.toString("base64url")}`;
}

export function decryptControlToken(masterKey: Buffer, sourceId: string, envelope: string): string {
  assertMasterKey(masterKey);
  if (typeof envelope !== "string" || !envelope.startsWith(ENVELOPE_PREFIX)) {
    throw new ControlTokenCryptoError("malformed", "Encrypted control_token envelope is invalid.");
  }
  const parts = envelope.slice(ENVELOPE_PREFIX.length).split(".");
  if (parts.length !== 3) {
    throw new ControlTokenCryptoError("malformed", "Encrypted control_token envelope is invalid.");
  }
  const [ivB64u, ctB64u, tagB64u] = parts as [string, string, string];
  const iv = decodeCanonicalBase64Url(ivB64u, IV_BYTES);
  const tag = decodeCanonicalBase64Url(tagB64u, TAG_BYTES);
  const ciphertext = decodeCanonicalBase64Url(ctB64u);
  if (iv === null || tag === null || ciphertext === null || ciphertext.length === 0) {
    throw new ControlTokenCryptoError("malformed", "Encrypted control_token payload is invalid.");
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", masterKey, iv);
    decipher.setAuthTag(tag);
    decipher.setAAD(Buffer.from(`${AAD_PREFIX}${sourceId}`, "utf8"));
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    throw new ControlTokenCryptoError(
      "decrypt_failed",
      "Encrypted control_token failed integrity verification.",
    );
  }
}

function assertMasterKey(masterKey: Buffer): void {
  if (!Buffer.isBuffer(masterKey) || masterKey.length !== KEY_BYTES) {
    throw new ControlTokenCryptoError("malformed", "Master key must be exactly 32 bytes.");
  }
}

function decodeCanonicalBase64Url(value: string, exactBytes?: number): Buffer | null {
  if (value === "" || !B64URL_PATTERN.test(value)) return null;
  if (exactBytes !== undefined && value.length !== Math.ceil((exactBytes * 4) / 3)) return null;
  const decoded = Buffer.from(value, "base64url");
  if (exactBytes !== undefined && decoded.length !== exactBytes) return null;
  return decoded.toString("base64url") === value ? decoded : null;
}

function readKeyFile(file: string): string | null {
  try {
    const text = fs.readFileSync(file, "utf8").trim();
    return text === "" ? null : text;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
