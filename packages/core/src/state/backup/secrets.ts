/**
 * A backup's secrets (`secrets.enc`, PRFC-0049): every secret value the data root holds — model
 * API keys, Agent vaults, messaging bot credentials, SSH passwords — taken out of the copy under
 * `data/` and kept only here, encrypted. Without the passphrase the section cannot be opened; the
 * rest of the backup restores as usual and the secrets are typed in again.
 *
 * The content is one JSON document of {@link SecretRecord}s, each naming the place a value came
 * from. It is encrypted with AES-256-GCM under a random 32-byte content key, and that key is
 * wrapped one of two ways:
 *
 * - `passphrase`: by a key derived from the passphrase with scrypt (N=2^17, r=8, p=1, a random
 *   salt) — a backup the user starts and types the passphrase for.
 * - `x25519`: to a public key (ECIES: X25519, HKDF-SHA256, AES-256-GCM), so a scheduled backup
 *   needs no passphrase on disk. The private key travels in the same file, itself encrypted under
 *   the passphrase as above; the computer that makes the backups only holds the public key.
 *
 * Opening takes the passphrase either way. Node's own `crypto` only.
 */
import crypto from "node:crypto";

/** Where a secret value came from, and the value. Paths are relative to the data root, `/`-separated. */
export type SecretRecord =
  /** A whole file (an Agent's `.vault.toml`, an SSH password file), base64. */
  | { kind: "file"; path: string; value: string; mode?: number }
  /** One string in a TOML file, at `key` (table keys and array indexes). */
  | { kind: "toml"; path: string; key: Array<string | number>; value: string }
  /**
   * One value in web.db: the row whose primary key is `key`, its `column`, or with `field` the
   * named string inside the column's JSON document.
   */
  | {
      kind: "db";
      table: string;
      key: Record<string, string | number>;
      column: string;
      field?: string;
      value: string;
    };

export type DbSecretRecord = Extract<SecretRecord, { kind: "db" }>;

/** The decrypted content of `secrets.enc`. */
export interface SecretsDocument {
  records: SecretRecord[];
}

/** Why the secrets could not be opened. */
export class BackupSecretsError extends Error {
  override readonly name = "BackupSecretsError";
  constructor(
    readonly code: "wrong_passphrase" | "unreadable",
    message: string,
  ) {
    super(message);
  }
}

const SCRYPT = { N: 2 ** 17, r: 8, p: 1 } as const;
// scrypt needs 128 * N * r bytes; Node's default ceiling (32 MiB) is below that.
const SCRYPT_MAXMEM = 256 * 1024 * 1024;
const HKDF_INFO = "penguinharness-backup-secrets";

interface Sealed {
  iv: string;
  tag: string;
  data: string;
}

interface ScryptParams {
  name: "scrypt";
  N: number;
  r: number;
  p: number;
  salt: string;
}

/** A private key, or a content key, encrypted under a passphrase. */
interface PassphraseSealed extends Sealed {
  kdf: ScryptParams;
}

/** The public half a scheduled backup encrypts to, and its private half under the passphrase. */
export interface BackupRecipient {
  /** X25519 public key, SPKI DER in base64. */
  publicKey: string;
  /** X25519 private key, PKCS#8 DER, encrypted under the passphrase. */
  privateKey: PassphraseSealed;
}

type SecretsFile =
  | { v: 1; mode: "passphrase"; key: PassphraseSealed; content: Sealed }
  | {
      v: 1;
      mode: "x25519";
      recipient: BackupRecipient;
      /** The sender's one-time public key, SPKI DER in base64. */
      ephemeral: string;
      salt: string;
      key: Sealed;
      content: Sealed;
    };

const b64 = (b: Buffer) => b.toString("base64");
const unb64 = (s: string) => Buffer.from(s, "base64");

function seal(key: Buffer, plain: Buffer): Sealed {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { iv: b64(iv), tag: b64(cipher.getAuthTag()), data: b64(data) };
}

/** The plaintext, or null when the key is wrong (the tag does not verify). */
function unseal(key: Buffer, sealed: Sealed): Buffer | null {
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, unb64(sealed.iv));
    decipher.setAuthTag(unb64(sealed.tag));
    return Buffer.concat([decipher.update(unb64(sealed.data)), decipher.final()]);
  } catch {
    return null;
  }
}

function scrypt(passphrase: string, params: ScryptParams): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      passphrase.normalize("NFC"),
      unb64(params.salt),
      32,
      { N: params.N, r: params.r, p: params.p, maxmem: SCRYPT_MAXMEM },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
}

async function sealWithPassphrase(passphrase: string, plain: Buffer): Promise<PassphraseSealed> {
  const kdf: ScryptParams = { name: "scrypt", ...SCRYPT, salt: b64(crypto.randomBytes(16)) };
  return { kdf, ...seal(await scrypt(passphrase, kdf), plain) };
}

async function unsealWithPassphrase(passphrase: string, sealed: PassphraseSealed): Promise<Buffer> {
  const plain = unseal(await scrypt(passphrase, sealed.kdf), sealed);
  if (plain === null) {
    throw new BackupSecretsError("wrong_passphrase", "The passphrase does not open the secrets.");
  }
  return plain;
}

function wrapKey(shared: Buffer, salt: Buffer): Buffer {
  return Buffer.from(crypto.hkdfSync("sha256", shared, salt, HKDF_INFO, 32));
}

/** Encrypts `doc` under `passphrase`. */
export async function sealSecretsWithPassphrase(
  doc: SecretsDocument,
  passphrase: string,
): Promise<Buffer> {
  const contentKey = crypto.randomBytes(32);
  const file: SecretsFile = {
    v: 1,
    mode: "passphrase",
    key: await sealWithPassphrase(passphrase, contentKey),
    content: seal(contentKey, Buffer.from(JSON.stringify(doc), "utf8")),
  };
  return Buffer.from(JSON.stringify(file), "utf8");
}

/**
 * A new key pair for scheduled backups: the public half is kept by the server, the private half
 * only as it is sealed here under `passphrase`. A new passphrase makes a new pair.
 */
export async function createBackupRecipient(passphrase: string): Promise<BackupRecipient> {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("x25519");
  const pkcs8 = privateKey.export({ type: "pkcs8", format: "der" });
  return {
    publicKey: b64(publicKey.export({ type: "spki", format: "der" })),
    privateKey: await sealWithPassphrase(passphrase, pkcs8),
  };
}

/** Encrypts `doc` to `recipient`'s public key: no passphrase is needed to write it. */
export function sealSecretsToRecipient(doc: SecretsDocument, recipient: BackupRecipient): Buffer {
  const contentKey = crypto.randomBytes(32);
  const ephemeral = crypto.generateKeyPairSync("x25519");
  const recipientKey = crypto.createPublicKey({
    key: unb64(recipient.publicKey),
    format: "der",
    type: "spki",
  });
  const shared = crypto.diffieHellman({
    privateKey: ephemeral.privateKey,
    publicKey: recipientKey,
  });
  const salt = crypto.randomBytes(16);
  const file: SecretsFile = {
    v: 1,
    mode: "x25519",
    recipient,
    ephemeral: b64(ephemeral.publicKey.export({ type: "spki", format: "der" })),
    salt: b64(salt),
    key: seal(wrapKey(shared, salt), contentKey),
    content: seal(contentKey, Buffer.from(JSON.stringify(doc), "utf8")),
  };
  return Buffer.from(JSON.stringify(file), "utf8");
}

/** Whether `passphrase` opens `recipient`'s private half (a scheduled backup's settings check it). */
export async function recipientOpensWith(
  recipient: BackupRecipient,
  passphrase: string,
): Promise<boolean> {
  try {
    await unsealWithPassphrase(passphrase, recipient.privateKey);
    return true;
  } catch {
    return false;
  }
}

function isSealed(v: unknown): v is Sealed {
  const s = v as Sealed | null;
  return (
    s !== null &&
    typeof s === "object" &&
    typeof s.iv === "string" &&
    typeof s.tag === "string" &&
    typeof s.data === "string"
  );
}

function parseFile(bytes: Uint8Array): SecretsFile {
  let doc: unknown;
  try {
    doc = JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {
    throw new BackupSecretsError("unreadable", "secrets.enc is not readable.");
  }
  const f = doc as SecretsFile;
  if (f === null || typeof f !== "object" || f.v !== 1 || !isSealed(f.content)) {
    throw new BackupSecretsError("unreadable", "secrets.enc is not readable.");
  }
  return f;
}

/** Decrypts `secrets.enc` with `passphrase`; a wrong one throws `wrong_passphrase`. */
export async function openSecrets(bytes: Uint8Array, passphrase: string): Promise<SecretsDocument> {
  const file = parseFile(bytes);
  let contentKey: Buffer | null;
  if (file.mode === "passphrase") {
    contentKey = await unsealWithPassphrase(passphrase, file.key);
  } else if (file.mode === "x25519") {
    const pkcs8 = await unsealWithPassphrase(passphrase, file.recipient.privateKey);
    const privateKey = crypto.createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" });
    const publicKey = crypto.createPublicKey({
      key: unb64(file.ephemeral),
      format: "der",
      type: "spki",
    });
    const shared = crypto.diffieHellman({ privateKey, publicKey });
    contentKey = unseal(wrapKey(shared, unb64(file.salt)), file.key);
  } else {
    throw new BackupSecretsError("unreadable", "secrets.enc is not readable.");
  }
  const plain = contentKey === null ? null : unseal(contentKey, file.content);
  if (plain === null) throw new BackupSecretsError("unreadable", "secrets.enc is damaged.");
  const doc = JSON.parse(plain.toString("utf8")) as SecretsDocument;
  return { records: Array.isArray(doc.records) ? doc.records : [] };
}
