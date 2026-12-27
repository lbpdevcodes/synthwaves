import { describe, expect, it } from "vitest";
import { decryptField, encryptField } from "../../src/crypto/field-encryption";

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
const OTHER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));

describe("field encryption", () => {
  it("decrypts what it encrypted", async () => {
    const stored = await encryptField("AIza-example-key", KEY);

    expect(await decryptField(stored, KEY)).toBe("AIza-example-key");
  });

  it("stores a versioned value that never contains the plaintext", async () => {
    const stored = await encryptField("AIza-example-key", KEY);

    expect(stored.startsWith("v1:")).toBe(true);
    expect(stored).not.toContain("AIza");
  });

  it("encrypts the same text differently each time", async () => {
    expect(await encryptField("same", KEY)).not.toBe(await encryptField("same", KEY));
  });

  it("refuses to decrypt with another key", async () => {
    const stored = await encryptField("secret", KEY);

    await expect(decryptField(stored, OTHER_KEY)).rejects.toThrow();
  });

  it("refuses a value in an unknown format, such as a Rails ciphertext", async () => {
    await expect(decryptField('{"p":"abc","h":{"iv":"x"}}', KEY)).rejects.toThrow("unknown format");
  });
});
