import { randomBytes } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { decryptSecret, encryptSecret, isEncryptionConfigured } from "./crypto"

describe("secret encryption", () => {
  const original = process.env.APP_ENCRYPTION_KEY
  beforeEach(() => {
    process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64")
  })
  afterEach(() => {
    process.env.APP_ENCRYPTION_KEY = original
  })

  it("round-trips a secret", () => {
    const sealed = encryptSecret("sk-ant-api03-example")
    expect(sealed).not.toContain("sk-ant")
    expect(decryptSecret(sealed)).toBe("sk-ant-api03-example")
  })

  it("uses a fresh IV every time", () => {
    expect(encryptSecret("same")).not.toBe(encryptSecret("same"))
  })

  it("rejects tampered ciphertext", () => {
    const sealed = encryptSecret("secret")
    const parts = sealed.split(".")
    parts[3] = Buffer.from("tampered").toString("base64url")
    expect(() => decryptSecret(parts.join("."))).toThrow()
  })

  it("can't decrypt with a different key", () => {
    const sealed = encryptSecret("secret")
    process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64")
    expect(() => decryptSecret(sealed)).toThrow()
  })

  it("reports a missing or malformed key", () => {
    process.env.APP_ENCRYPTION_KEY = "too-short"
    expect(isEncryptionConfigured()).toBe(false)
    expect(() => encryptSecret("x")).toThrow(/32 bytes/)
  })
})
