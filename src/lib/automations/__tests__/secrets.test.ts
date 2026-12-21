import { describe, it, expect } from "vitest";
import {
  SECRET_NAME_REGEX,
  encryptSecretValue,
  decryptSecretValue,
} from "../secrets.server";

describe("secrets.server (V22A)", () => {
  it("encrypts and decrypts a secret roundtrip with distinct IVs", async () => {
    const key = "test-master-key-for-v22a-unit-tests";
    const first = await encryptSecretValue("my-super-secret-token", key);
    const second = await encryptSecretValue("my-super-secret-token", key);

    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);

    const dec1 = await decryptSecretValue(first.ciphertext, first.iv, key);
    const dec2 = await decryptSecretValue(second.ciphertext, second.iv, key);
    expect(dec1).toBe("my-super-secret-token");
    expect(dec2).toBe("my-super-secret-token");
  });

  it("fails to decrypt with a different key", async () => {
    const enc = await encryptSecretValue("top-secret", "key-alpha");
    await expect(
      decryptSecretValue(enc.ciphertext, enc.iv, "key-beta")
    ).rejects.toThrow();
  });

  it("validates SECRET_NAME_REGEX strictly", () => {
    expect(SECRET_NAME_REGEX.test("STRIPE_API_KEY")).toBe(true);
    expect(SECRET_NAME_REGEX.test("WEBHOOK_TOKEN_2")).toBe(true);
    expect(SECRET_NAME_REGEX.test("a")).toBe(false);
    expect(SECRET_NAME_REGEX.test("lowercase_key")).toBe(false);
    expect(SECRET_NAME_REGEX.test("INVALID-DASH")).toBe(false);
    expect(SECRET_NAME_REGEX.test("HAS SPACE")).toBe(false);
  });
});
