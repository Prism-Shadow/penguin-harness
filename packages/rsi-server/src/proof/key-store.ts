import { createPrivateKey, createPublicKey, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { generateProofKeyPair, PROOF_KEY_ID_PATTERN } from "@prismshadow/rsi-protocol";

const SIGNING_KEYS_DIR = "signing-keys";
const ACTIVE_KEY_FILE = "active-key";
const ED25519_SPKI_PREFIX_BYTES = 12;

export interface ProofPublicKeyInfo {
  key_id: string;
  alg: "ed25519";
  public_key: string;
  public_key_pem: string;
  active: boolean;
}

export interface StoredSigningKey {
  keyId: string;
  privateKeyPem: string;
  publicKeyPem: string;
  publicKeyBase64Url: string;
}

function publicMaterialFromPrivatePem(privateKeyPem: string): {
  publicKeyPem: string;
  publicKeyBase64Url: string;
} {
  const priv = createPrivateKey(privateKeyPem);
  const pub = createPublicKey(priv);
  if (pub.asymmetricKeyType !== "ed25519") {
    throw new Error(`Expected an Ed25519 signing key, got ${pub.asymmetricKeyType ?? "unknown"}.`);
  }
  const spki = pub.export({ format: "der", type: "spki" });
  const raw = spki.subarray(ED25519_SPKI_PREFIX_BYTES);
  const publicKeyPem = String(pub.export({ format: "pem", type: "spki" })).trimEnd();
  return { publicKeyPem, publicKeyBase64Url: raw.toString("base64url") };
}

function writeRestrictedAtomic(file: string, content: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, { mode: 0o600, encoding: "utf8" });
  try {
    fs.chmodSync(tmp, 0o600);
  } catch {
    // Windows ignores POSIX chmod bits; owner ACL still applies.
  }
  fs.renameSync(tmp, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Best-effort on Windows.
  }
}

function makeKeyId(now: Date): string {
  const day = now.toISOString().slice(0, 10).replaceAll("-", "");
  return `l3-${day}-${randomBytes(4).toString("hex")}`;
}

export class ProofKeyStore {
  private constructor(
    private readonly dir: string | null,
    private readonly now: () => Date,
    private readonly keys: Map<string, StoredSigningKey>,
    private activeKeyId: string,
  ) {}

  static createEphemeral(now: () => Date = () => new Date()): ProofKeyStore {
    const keyId = makeKeyId(now());
    const pair = generateProofKeyPair();
    const keys = new Map<string, StoredSigningKey>([
      [
        keyId,
        {
          keyId,
          privateKeyPem: pair.privateKeyPem,
          publicKeyPem: pair.publicKeyPem,
          publicKeyBase64Url: pair.publicKeyBase64Url,
        },
      ],
    ]);
    return new ProofKeyStore(null, now, keys, keyId);
  }

  static loadOrCreate(dataDir: string, now: () => Date = () => new Date()): ProofKeyStore {
    const dir = path.join(dataDir, SIGNING_KEYS_DIR);
    fs.mkdirSync(dir, { recursive: true });
    const keys = new Map<string, StoredSigningKey>();

    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".pem")) continue;
      const keyId = entry.name.slice(0, -4);
      if (!PROOF_KEY_ID_PATTERN.test(keyId)) continue;
      const privateKeyPem = fs.readFileSync(path.join(dir, entry.name), "utf8").trim();
      const { publicKeyPem, publicKeyBase64Url } = publicMaterialFromPrivatePem(privateKeyPem);
      keys.set(keyId, { keyId, privateKeyPem, publicKeyPem, publicKeyBase64Url });
    }

    let activeKeyId = "";
    const activePath = path.join(dir, ACTIVE_KEY_FILE);
    if (fs.existsSync(activePath)) {
      const candidate = fs.readFileSync(activePath, "utf8").trim();
      if (keys.has(candidate)) activeKeyId = candidate;
    }

    if (keys.size === 0) {
      const store = new ProofKeyStore(dir, now, keys, "");
      store.rotateKey();
      return store;
    }

    if (activeKeyId === "") {
      activeKeyId = [...keys.keys()].sort().at(-1)!;
      writeRestrictedAtomic(activePath, `${activeKeyId}\n`);
    }
    return new ProofKeyStore(dir, now, keys, activeKeyId);
  }

  activeKey(): StoredSigningKey {
    return this.keys.get(this.activeKeyId)!;
  }

  listPublicKeys(): ProofPublicKeyInfo[] {
    return [...this.keys.values()]
      .sort((a, b) => (a.keyId < b.keyId ? -1 : a.keyId > b.keyId ? 1 : 0))
      .map((item) => ({
        key_id: item.keyId,
        alg: "ed25519" as const,
        public_key: item.publicKeyBase64Url,
        public_key_pem: item.publicKeyPem,
        active: item.keyId === this.activeKeyId,
      }));
  }

  publicKeyMap(): Record<string, string> {
    const out = Object.create(null) as Record<string, string>;
    for (const key of this.keys.values()) {
      Object.defineProperty(out, key.keyId, {
        value: key.publicKeyBase64Url,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }

  rotateKey(customKeyId?: string): StoredSigningKey {
    let keyId = customKeyId ?? makeKeyId(this.now());
    if (!PROOF_KEY_ID_PATTERN.test(keyId)) {
      throw new Error(`Invalid signing key_id ${JSON.stringify(keyId)}.`);
    }
    if (this.keys.has(keyId)) {
      if (customKeyId !== undefined) {
        throw new Error(`Signing key ${JSON.stringify(keyId)} already exists.`);
      }
      keyId = `${keyId}-${randomBytes(2).toString("hex")}`;
    }
    const pair = generateProofKeyPair();
    const stored: StoredSigningKey = {
      keyId,
      privateKeyPem: pair.privateKeyPem,
      publicKeyPem: pair.publicKeyPem,
      publicKeyBase64Url: pair.publicKeyBase64Url,
    };
    if (this.dir !== null) {
      writeRestrictedAtomic(path.join(this.dir, `${keyId}.pem`), `${pair.privateKeyPem}\n`);
      writeRestrictedAtomic(path.join(this.dir, ACTIVE_KEY_FILE), `${keyId}\n`);
    }
    this.keys.set(keyId, stored);
    this.activeKeyId = keyId;
    return stored;
  }
}
