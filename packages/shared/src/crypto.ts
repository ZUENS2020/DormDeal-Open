import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function hmacSha256Hex(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value, "utf8").digest("hex");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function crockfordUlid(now = Date.now()): string {
  let time = now;
  const timeChars: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    timeChars.push(CROCKFORD[time % 32]);
    time = Math.floor(time / 32);
  }
  let entropy = 0n;
  for (const byte of randomBytes(10)) {
    entropy = (entropy << 8n) | BigInt(byte);
  }
  const randChars: string[] = [];
  for (let i = 0; i < 16; i += 1) {
    randChars.push(CROCKFORD[Number(entropy % 32n)]);
    entropy /= 32n;
  }
  return `${timeChars.reverse().join("")}${randChars.reverse().join("")}`;
}

export function newId(prefix: string): string {
  const id = `${prefix}${crockfordUlid()}`;
  if (id.length > 32) {
    throw new Error("id_prefix_too_long");
  }
  return id;
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

const AES_GCM_IV_BYTES = 12;

export function parseAes256GcmKey(value: string): Buffer {
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) {
    throw new Error("aes256_gcm_key_invalid");
  }
  return key;
}

export function encryptUtf8Aes256Gcm(key: Buffer, plaintext: string): string {
  if (key.length !== 32) throw new Error("aes256_gcm_key_invalid");
  const iv = randomBytes(AES_GCM_IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${Buffer.concat([iv, tag, encrypted]).toString("base64")}`;
}

export function decryptUtf8Aes256Gcm(key: Buffer, payload: string): string {
  if (key.length !== 32) throw new Error("aes256_gcm_key_invalid");
  if (!payload.startsWith("v1:")) throw new Error("legal_name_ciphertext_invalid");
  const raw = Buffer.from(payload.slice(3), "base64");
  if (raw.length <= AES_GCM_IV_BYTES + 16) throw new Error("legal_name_ciphertext_invalid");
  const iv = raw.subarray(0, AES_GCM_IV_BYTES);
  const tag = raw.subarray(AES_GCM_IV_BYTES, AES_GCM_IV_BYTES + 16);
  const encrypted = raw.subarray(AES_GCM_IV_BYTES + 16);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}
