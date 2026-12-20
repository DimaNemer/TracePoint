import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

function getEncryptionKey(): Buffer {
  const value = process.env.MONITOR_ENCRYPTION_KEY;

  if (!value) {
    throw new Error("MONITOR_ENCRYPTION_KEY is missing");
  }

  const key = Buffer.from(value, "base64");

  if (key.length !== 32) {
    throw new Error("Invalid encryption key length");
  }

  return key;
}

export function encrypt(value: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH);

  const cipher = createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  return [
    "v1",
    iv.toString("base64"),
    authTag.toString("base64"),
    encrypted.toString("base64"),
  ].join(":");
}

export function decrypt(payload: string): string {
  const parts = payload.split(":");

  if (parts.length !== 4) {
    throw new Error("Invalid encrypted payload");
  }

  const [version, ivValue, tagValue, encryptedValue] = parts;

  if (version !== "v1") {
    throw new Error("Unsupported encryption version");
  }

  const key = getEncryptionKey();

  const iv = Buffer.from(ivValue, "base64");
  const authTag = Buffer.from(tagValue, "base64");
  const encrypted = Buffer.from(encryptedValue, "base64");

  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error("Invalid encrypted payload");
  }

  const decipher = createDecipheriv(
    ALGORITHM,
    key,
    iv,
    { authTagLength: 16 }
  );

  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);

  return decrypted.toString("utf8");
}