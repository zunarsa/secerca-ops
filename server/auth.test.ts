import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword, hashSessionToken } from "./_core/password";

describe("local credential security", () => {
  it("uses salted hashes and rejects an incorrect password", () => {
    const first = hashPassword("correct-horse-battery");
    expect(hashPassword("correct-horse-battery")).not.toBe(first);
    expect(verifyPassword("correct-horse-battery", first)).toBe(true);
    expect(verifyPassword("wrong-password", first)).toBe(false);
    expect(verifyPassword("anything", "$scrypt$999999999$8$1$salt$abcd")).toBe(false);
  });
  it("does not store bearer session tokens directly", () => {
    expect(hashSessionToken("bearer")).toMatch(/^[a-f0-9]{64}$/);
    expect(hashSessionToken("bearer")).not.toBe("bearer");
  });
});
