import "server-only"
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"

// Encrypts users' Anthropic API keys before they are stored in Postgres.
// The 32-byte key lives only in the server environment (APP_ENCRYPTION_KEY,
// base64), so a database leak alone does not expose anyone's API key.
//
// Format: "v1.<iv>.<auth tag>.<ciphertext>", each part base64url.

const VERSION = "v1"

function getKey(): Buffer {
  const raw = process.env.APP_ENCRYPTION_KEY
  if (!raw) {
    throw new Error("APP_ENCRYPTION_KEY is not set. Generate one with: openssl rand -base64 32")
  }
  const key = Buffer.from(raw, "base64")
  if (key.length !== 32) {
    throw new Error("APP_ENCRYPTION_KEY must be 32 bytes, base64 encoded (openssl rand -base64 32)")
  }
  return key
}

export function isEncryptionConfigured(): boolean {
  try {
    getKey()
    return true
  } catch {
    return false
  }
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, iv, tag, ciphertext].map((part) => (typeof part === "string" ? part : part.toString("base64url"))).join(".")
}

export function decryptSecret(payload: string): string {
  const [version, iv, tag, ciphertext] = payload.split(".")
  if (version !== VERSION || !iv || !tag || !ciphertext) throw new Error("Unrecognised secret format")
  const decipher = createDecipheriv("aes-256-gcm", getKey(), Buffer.from(iv, "base64url"))
  decipher.setAuthTag(Buffer.from(tag, "base64url"))
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8")
}
